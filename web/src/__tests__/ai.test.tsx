import { beforeEach, describe, expect, it, vi } from 'vitest';
import { resetChatForTests } from '../features/assistant/chatStore';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { classifyAiError } from '../lib/ai/gemini';
import { farmContextText, systemPrompt } from '../lib/ai/prompt';

// The assistant in Firebase mode, with Gemini replaced by a stub: what matters is what the app sends and shows.
const g = vi.hoisted(() => ({ ask: vi.fn(), start: vi.fn(), status: vi.fn(), hget: vi.fn(), hadd: vi.fn(), hclear: vi.fn() }));
vi.mock('../lib/firebase', async (orig) => ({ ...(await orig<typeof import('../lib/firebase')>()), firebaseEnabled: true }));
vi.mock('../lib/ai/gemini', async (orig) => ({ ...(await orig<typeof import('../lib/ai/gemini')>()), askGemini: g.ask, photoForAi: vi.fn(async () => ({ mimeType: 'image/jpeg', base64: 'AAAA' })) }));
vi.mock('../lib/api', async (orig) => {
  const real = await orig<typeof import('../lib/api')>();
  return { ...real, api: { ...real.api, aiStart: g.start, aiStatus: g.status, aiHistory: { get: g.hget, add: g.hadd, clear: g.hclear } } };
});

import { I18nProvider } from '../i18n/I18nProvider';
import { AuthProvider } from '../lib/auth';
import { AppStateProvider } from '../lib/AppState';
import { AssistantPage } from '../features/assistant/AssistantPage';
import type { Me } from '../lib/api';

const me: Me = {
  user: { id: 'u1', phone: null, email: 'a@gmail.com', displayName: 'Sokha', lang: 'en', role: 'farmer', isDemo: false, createdAt: '' },
  profile: null, consents: { terms_privacy: null, ai_personalization: null, location: null }, permissions: ['self:read', 'self:write'],
};
const renderPage = () => render(
  <I18nProvider initialLang="en"><AuthProvider initial={{ status: 'signedIn', me }}><AppStateProvider>
    <MemoryRouter><AssistantPage /></MemoryRouter>
  </AppStateProvider></AuthProvider></I18nProvider>,
);
const askQ = (q: string) => {
  fireEvent.change(screen.getByLabelText('Ask here!'), { target: { value: q } });
  fireEvent.click(screen.getByRole('button', { name: 'Send' }));
};

beforeEach(() => {
  localStorage.clear(); resetChatForTests();
  g.ask.mockReset(); g.start.mockReset(); g.status.mockReset(); g.hget.mockReset(); g.hadd.mockReset(); g.hclear.mockReset();
  g.hget.mockResolvedValue({ messages: [] }); g.hadd.mockResolvedValue({ ok: true }); g.hclear.mockResolvedValue({ ok: true });
  g.status.mockResolvedValue({ dailyLimit: 20, used: 0, remaining: 20 });
  g.start.mockResolvedValue({ models: ['gemini-3.5-flash', 'gemini-2.5-flash'], context: null, remaining: 19 });
});

describe('AI consultant (Gemini through Firebase)', () => {
  it('answers with Gemini, with the safety note, and keeps the conversation for follow-ups', async () => {
    g.ask.mockResolvedValueOnce('• Check for nitrogen shortage\n• Look at the water level').mockResolvedValueOnce('• Use the label rate only');
    renderPage();
    expect(await screen.findByText('20 questions left today')).toBeInTheDocument();
    askQ('Rice leaves are yellow');
    expect(await screen.findByText(/Check for nitrogen shortage/)).toBeInTheDocument();
    expect(screen.getByText(/AI can make mistakes/)).toBeInTheDocument();
    expect(screen.getByText('19 questions left today')).toBeInTheDocument();
    const [models, system, turns, image] = g.ask.mock.calls[0];
    expect(models).toEqual(['gemini-3.5-flash', 'gemini-2.5-flash']);
    expect(system).toContain('Answer in English');
    expect(system).toContain('Never give pesticide');
    expect(turns).toEqual([{ role: 'user', text: 'Rice leaves are yellow' }]);
    expect(image).toBeNull();
    askQ('How much urea?');
    await screen.findByText(/Use the label rate only/);
    expect(g.ask.mock.calls[1][2]).toEqual([
      { role: 'user', text: 'Rice leaves are yellow' },
      { role: 'model', text: '• Check for nitrogen shortage\n• Look at the water level' },
      { role: 'user', text: 'How much urea?' },
    ]);
    expect(screen.queryByText('AI service not connected yet')).toBeNull();
  });

  it('brings back the earlier conversation after login and saves new answers to the account', async () => {
    g.hget.mockResolvedValue({ messages: [
      { id: 'h1', role: 'user', text: 'Earlier question about pigs', hadPhoto: false, createdAt: '' },
      { id: 'h2', role: 'assistant', text: 'Earlier answer about pigs', hadPhoto: false, createdAt: '' },
    ] });
    g.ask.mockResolvedValue('• New answer');
    renderPage();
    expect(await screen.findByText('Earlier answer about pigs')).toBeInTheDocument();
    askQ('And for ducks?');
    expect(await screen.findByText('• New answer')).toBeInTheDocument();
    // The earlier turns go to the AI as context, and the new pair is saved.
    expect(g.ask.mock.calls[0][2]).toEqual([
      { role: 'user', text: 'Earlier question about pigs' }, { role: 'model', text: 'Earlier answer about pigs' }, { role: 'user', text: 'And for ducks?' },
    ]);
    expect(g.hadd).toHaveBeenCalledWith([{ role: 'user', text: 'And for ducks?', hadPhoto: false }, { role: 'assistant', text: '• New answer' }]);
    expect(g.start).toHaveBeenCalledWith({ question: 'And for ducks?' });
  });

  it('explains the daily limit instead of answering', async () => {
    g.start.mockRejectedValue(Object.assign(new Error('limit'), { code: 'ai_daily_limit' }));
    renderPage();
    askQ('Another question');
    expect(await screen.findByRole('alert')).toHaveTextContent("You have used all of today's questions");
    expect(g.ask).not.toHaveBeenCalled();
  });

  it('offers a retry when the AI is busy', async () => {
    const { AiError } = await import('../lib/ai/gemini');
    g.ask.mockRejectedValueOnce(new AiError('ai_busy')).mockResolvedValueOnce('• OK now');
    renderPage();
    askQ('Pond water is green');
    expect(await screen.findByRole('alert')).toHaveTextContent('busy');
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('• OK now')).toBeInTheDocument();
    expect(g.ask.mock.calls[1][2]).toEqual([{ role: 'user', text: 'Pond water is green' }]);
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
  });
});

describe('AI prompt and errors', () => {
  it('asks for Khmer, the photo task, and the farm profile only when given', () => {
    const p = systemPrompt('km', 'animal', null, '2026-12-08');
    expect(p).toContain('Khmer (ភាសាខ្មែរ)');
    expect(p).toContain('sick animal');
    expect(p).toContain('URGENT');
    expect(p).not.toContain('farm profile');
    const ctx = farmContextText({ provinceCode: 'KCH', landAreaHa: 1.5, soilType: null, farmingTypes: ['rice'], waterSources: [], crops: [{ crop: 'rice', variety: null, status: 'growing', plantedOn: '2026-11-01', areaHa: 1 }], animals: [{ species: 'chicken', name: 'Hens', headCount: 30 }] });
    expect(ctx).toContain('Province: Kampong Chhnang');
    expect(ctx).toContain('Crop: rice, growing, planted 2026-11-01, 1 ha');
    expect(ctx).toContain('Animals: 30 chicken');
  });

  it.each([
    [{ message: 'Firebase AI Logic API has not been used in project 768385249362 before or it is disabled' }, 'ai_not_enabled'],
    [{ message: '[429 Too Many Requests] Resource has been exhausted' }, 'ai_busy'],
    [{ message: 'The model is overloaded. Please try again later. 503' }, 'ai_busy'],
    [{ message: 'Response was blocked due to SAFETY' }, 'ai_blocked'],
    [{ message: 'Failed to fetch' }, 'network_error'],
    [{ message: 'Error fetching from https://firebasevertexai.googleapis.com/v1beta/x: [403 ] API_KEY_SERVICE_BLOCKED Requests to this API firebasevertexai.googleapis.com method x are blocked.' }, 'ai_key_blocked'],
    [{ message: '[401] Firebase App Check token is invalid.' }, 'app_check'],
  ])('classifies %o as %s', (e, code) => expect(classifyAiError(e)).toBe(code));
});

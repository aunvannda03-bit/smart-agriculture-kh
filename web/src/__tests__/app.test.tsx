import { describe, expect, it, beforeEach } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { I18nProvider } from '../i18n/I18nProvider';
import { AppStateProvider } from '../lib/AppState';
import { AppRoutes } from '../App';

function renderAt(path: string, lang: 'km' | 'en' = 'en') {
  return render(
    <I18nProvider initialLang={lang}>
      <AppStateProvider>
        <MemoryRouter initialEntries={[path]}><AppRoutes /></MemoryRouter>
      </AppStateProvider>
    </I18nProvider>,
  );
}

beforeEach(() => localStorage.clear());

describe('core journeys', () => {
  it('renders the Khmer home dashboard with five navigation tabs', () => {
    renderAt('/', 'km');
    const navs = screen.getAllByRole('navigation', { name: 'ម៉ឺនុយមេ' });
    expect(navs).toHaveLength(2); // side nav (tablet/desktop) + bottom nav (phone)
    const nav = navs[1];
    for (const label of ['ទំព័រដើម', 'សួរ AI', 'ស្កេន', 'កសិដ្ឋាន', 'ផ្សេងៗ']) {
      expect(within(nav).getByText(label)).toBeInTheDocument();
    }
    expect(screen.getAllByText('ទិន្នន័យសាកល្បង').length).toBeGreaterThan(0);
  });

  it('switches language from Khmer to English', () => {
    renderAt('/', 'km');
    fireEvent.click(screen.getAllByRole('radio', { name: 'EN' })[0]);
    expect(screen.getByRole('heading', { name: 'Ask anything about your farm' })).toBeInTheDocument();
  });

  it('toggles a task and updates the progress count', () => {
    renderAt('/');
    expect(screen.getByText('2/4 done')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('checkbox', { name: /Mark as done: Scout rice/ }));
    expect(screen.getByText('3/4 done')).toBeInTheDocument();
  });

  it('never fabricates an AI answer: sending shows the not-connected notice', () => {
    renderAt('/assistant');
    fireEvent.change(screen.getByLabelText('Type your question...'), { target: { value: 'Why are my rice leaves yellow?' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(screen.getByText('Why are my rice leaves yellow?')).toBeInTheDocument();
    expect(screen.getByText('AI service not connected yet')).toBeInTheDocument();
  });

  it('scanner requires a photo before analysis', () => {
    renderAt('/scan?mode=animal');
    fireEvent.click(screen.getByRole('button', { name: 'Analyze' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Please take or choose a photo first');
  });

  it('officer directory shows no unverified officers', () => {
    renderAt('/officers');
    fireEvent.click(screen.getByRole('button', { name: /Takeo/ }));
    expect(screen.getByText('No verified officers yet')).toBeInTheDocument();
  });

  it('planned modules explain their phase instead of being dead buttons', () => {
    renderAt('/planned/soil');
    expect(screen.getByText('This feature is being prepared')).toBeInTheDocument();
  });
});

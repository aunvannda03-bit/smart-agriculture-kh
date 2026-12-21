// The conversation lives here, outside the page: a question keeps going when the farmer leaves the
// AI page, and the answer is waiting when they come back (as in other AI apps).
import { useSyncExternalStore } from 'react';
import { readStore, writeStore } from '../../lib/storage';
import { api } from '../../lib/api';
import { errorMessage } from '../../lib/auth';
import { AiError, askGemini, fileForAi, type AiTurn } from '../../lib/ai/gemini';
import { systemPrompt } from '../../lib/ai/prompt';

// user: the farmer · assistant: Gemini's answer · error: why there is no answer · system: AI not available here
export interface ChatMessage { id: string; role: 'user' | 'system' | 'assistant' | 'error'; text?: string; hadPhoto?: boolean; photoUrl?: string; fileName?: string; retry?: string }
interface ChatState { owner: string | null; messages: ChatMessage[]; historyReady: boolean; thinking: boolean; reading: string | null; remaining: number | null; usesFarm: boolean; unread: boolean }
/** Earlier turns sent with each question, so follow-ups make sense (kept short for slow connections). */
const HISTORY_TURNS = 10;

let state: ChatState = { owner: null, messages: [], historyReady: false, thinking: false, reading: null, remaining: null, usesFarm: false, unread: false };
const listeners = new Set<() => void>();
let onPage = false;
function set(patch: Partial<ChatState> | ((s: ChatState) => Partial<ChatState>)) {
  state = { ...state, ...(typeof patch === 'function' ? patch(state) : patch) };
  if (!state.owner?.startsWith('cloud:')) writeStore('chat', state.messages.map(({ photoUrl: _p, ...m }) => m));
  listeners.forEach((l) => l());
}
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
export function useChat(): ChatState { return useSyncExternalStore(subscribe, () => state); }

/** The AI page tells the store when it is open (an answer that arrives elsewhere marks "unread"). */
export function setChatOnPage(v: boolean) { onPage = v; if (v && state.unread) set({ unread: false }); }

/** Loads the conversation for this person once per session (Firestore when signed in, else this device). */
export function openChat(owner: string, cloud: boolean) {
  if (state.owner === owner) return;
  state = { owner, messages: cloud ? [] : readStore<ChatMessage[]>('chat', []), historyReady: !cloud, thinking: false, reading: null, remaining: null, usesFarm: false, unread: false };
  listeners.forEach((l) => l());
  if (!cloud) return;
  api.aiStatus().then((s) => { if (state.owner === owner) set({ remaining: s.remaining }); }).catch(() => undefined);
  api.aiHistory.get()
    .then((r) => { if (state.owner === owner) set((s) => ({ messages: [...r.messages.map((m) => ({ id: m.id, role: m.role, text: m.text, hadPhoto: m.hadPhoto })), ...s.messages] })); })
    .catch(() => undefined)
    .finally(() => { if (state.owner === owner) set({ historyReady: true }); });
}

export function addMessages(...m: ChatMessage[]) { set((s) => ({ messages: [...s.messages, ...m] })); }
export function removeMessage(id: string) { set((s) => ({ messages: s.messages.filter((x) => x.id !== id) })); }
export function clearChat(cloud: boolean) {
  set({ messages: [] });
  if (cloud) void api.aiHistory.clear().catch(() => undefined);
}

/** Asks Gemini with the app's references; the answer is added even if the page was left meanwhile. */
export async function askAi(o: { question: string; image: Blob | null; earlier: ChatMessage[]; lang: 'km' | 'en'; topic: { sector?: string; item?: string; topic?: string }; attachedLabel: string }) {
  const owner = state.owner;
  set({ thinking: true });
  try {
    const start = await api.aiStart({ question: o.question, ...o.topic });
    if (state.owner !== owner) return;
    set({ remaining: start.remaining, usesFarm: !!start.context });
    const history: AiTurn[] = o.earlier
      .filter((m) => (m.role === 'user' || m.role === 'assistant') && m.text)
      .slice(-HISTORY_TURNS)
      .map((m) => ({ role: m.role === 'user' ? 'user' : 'model', text: m.text! }));
    const today = new Date().toISOString().slice(0, 10);
    // A PDF of the app that fits the question but has not been read for the AI yet: it goes along
    // whole (downloaded once to the phone), so the answer still comes from the farmer's own documents.
    let file = o.image ? await fileForAi(o.image) : null;
    let question = o.question || o.attachedLabel;
    if (!file && start.pdf) {
      set({ reading: start.pdf.title });
      try {
        const { fetchPdfBytes } = await import('../../lib/pdf');
        const { MAX_AI_PDF_BYTES } = await import('../../lib/ai/gemini');
        const bytes = await Promise.race([fetchPdfBytes(start.pdf.url), new Promise<never>((_, r) => setTimeout(() => r(new Error('slow')), 60_000))]);
        if (bytes.length <= MAX_AI_PDF_BYTES) {
          file = await fileForAi(new Blob([bytes.slice().buffer as ArrayBuffer], { type: 'application/pdf' }));
          question = `${question}\n\n(Attached: the app's document "${start.pdf.title}". Answer from it first and say that you used it; add general advice only where it says nothing.)`;
        }
      } catch { /* answer without it */ } finally { set({ reading: null }); }
    }
    const text = await askGemini(start.models, systemPrompt(o.lang, 'chat', start.context, today, start.references),
      [...history, { role: 'user', text: question }], file);
    if (state.owner !== owner) return;
    set((s) => ({ messages: [...s.messages, { id: `a${Date.now()}`, role: 'assistant', text }], unread: !onPage }));
    // Saved with the account so the conversation is still there next time (best effort).
    void api.aiHistory.add([{ role: 'user', text: o.question, hadPhoto: !!o.image }, { role: 'assistant', text }]).catch(() => undefined);
  } catch (err) {
    if (state.owner !== owner) return;
    const code = err instanceof AiError ? err.code : (err as { code?: string })?.code;
    const detail = (err as { detail?: string })?.detail;
    set((s) => ({ messages: [...s.messages, { id: `e${Date.now()}`, role: 'error', text: errorMessage(o.lang, { code: code ?? 'ai_failed' }) + (detail ? `\n(${detail})` : ''), retry: o.image ? undefined : o.question }], unread: !onPage }));
  } finally {
    if (state.owner === owner) set({ thinking: false });
  }
}

/** Tests: start every case with no conversation. */
export function resetChatForTests() { state = { owner: null, messages: [], historyReady: false, thinking: false, reading: null, remaining: null, usesFarm: false, unread: false }; listeners.forEach((l) => l()); }

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { demoTasks, type FarmTask } from '../data/demo';
import { readStore, writeStore } from './storage';

// Device-local state for Phase 1. Phase 2 moves farm data to the authenticated API with offline sync.
interface AppState {
  tasks: FarmTask[];
  toggleTask: (id: string) => void;
  addTask: (label: string) => void;
  removeTask: (id: string) => void;
  aiConsent: boolean;
  setAiConsent: (v: boolean) => void;
  demoStripHidden: boolean;
  hideDemoStrip: () => void;
  largeText: boolean;
  setLargeText: (v: boolean) => void;
  resetDemo: () => void;
}

const Ctx = createContext<AppState | null>(null);

function usePersisted<T>(key: string, initial: T) {
  const [value, setValue] = useState<T>(() => readStore(key, initial));
  useEffect(() => { writeStore(key, value); }, [key, value]);
  return [value, setValue] as const;
}

export function AppStateProvider({ children }: { children: ReactNode }) {
  const [tasks, setTasks] = usePersisted<FarmTask[]>('tasks', demoTasks);
  const [aiConsent, setAiConsent] = usePersisted('aiConsent', true);
  const [demoStripHidden, setDemoStripHidden] = usePersisted('demoStripHidden', false);
  const [largeText, setLargeText] = usePersisted('largeText', false);

  useEffect(() => {
    document.documentElement.classList.toggle('text-large', largeText);
  }, [largeText]);

  const toggleTask = useCallback((id: string) => setTasks((ts) => ts.map((t) => (t.id === id ? { ...t, done: !t.done } : t))), [setTasks]);
  const addTask = useCallback((label: string) => {
    const clean = label.trim().slice(0, 120);
    if (!clean) return;
    setTasks((ts) => [...ts, { id: `u${Date.now()}`, label: clean, done: false, category: 'custom' }]);
  }, [setTasks]);
  const removeTask = useCallback((id: string) => setTasks((ts) => ts.filter((t) => t.id !== id)), [setTasks]);
  const resetDemo = useCallback(() => {
    setTasks(demoTasks);
    setAiConsent(true);
    setDemoStripHidden(false);
    setLargeText(false);
  }, [setTasks, setAiConsent, setDemoStripHidden, setLargeText]);

  const value = useMemo<AppState>(
    () => ({ tasks, toggleTask, addTask, removeTask, aiConsent, setAiConsent, demoStripHidden, hideDemoStrip: () => setDemoStripHidden(true), largeText, setLargeText, resetDemo }),
    [tasks, toggleTask, addTask, removeTask, aiConsent, setAiConsent, demoStripHidden, setDemoStripHidden, largeText, setLargeText, resetDemo],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAppState(): AppState {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useAppState must be used inside AppStateProvider');
  return ctx;
}

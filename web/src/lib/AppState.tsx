import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { demoTasks, type FarmTask } from '../data/demo';
import { readStore, writeStore } from './storage';
import { api, type ApiTask } from './api';
import { useAuth } from './auth';

// Farm state. Demo mode keeps everything on the device; a signed-in farmer reads and writes through the API.
interface AppState {
  tasks: FarmTask[];
  tasksLoading: boolean;
  tasksError: boolean;
  reloadTasks: () => void;
  toggleTask: (id: string) => Promise<void>;
  addTask: (label: string, extra?: Partial<ApiTask>) => void;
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

export const fromApi = (t: ApiTask): FarmTask => ({ id: t.id, label: t.title, time: t.dueTime ?? undefined, date: t.dueDate ?? undefined, recurrence: t.recurrence, done: t.done, category: t.category });

export function AppStateProvider({ children }: { children: ReactNode }) {
  const auth = useAuth();
  const live = auth.status === 'signedIn';

  const [localTasks, setLocalTasks] = usePersisted<FarmTask[]>('tasks', demoTasks);
  const [localConsent, setLocalConsent] = usePersisted('aiConsent', true);
  const [demoStripHidden, setDemoStripHidden] = usePersisted('demoStripHidden', false);
  const [largeText, setLargeText] = usePersisted('largeText', false);

  const [remoteTasks, setRemoteTasks] = useState<FarmTask[]>([]);
  const [tasksLoading, setTasksLoading] = useState(false);
  const [tasksError, setTasksError] = useState(false);

  useEffect(() => { document.documentElement.classList.toggle('text-large', largeText); }, [largeText]);

  const reloadTasks = useCallback(() => {
    if (!live) return;
    setTasksLoading(true);
    setTasksError(false);
    api.tasks()
      .then((r) => setRemoteTasks(r.tasks.map(fromApi)))
      .catch(() => setTasksError(true))
      .finally(() => setTasksLoading(false));
  }, [live]);
  useEffect(() => { if (live) reloadTasks(); else setRemoteTasks([]); }, [live, reloadTasks]);

  const toggleTask = useCallback(async (id: string) => {
    if (!live) { setLocalTasks((ts) => ts.map((t) => (t.id === id ? { ...t, done: !t.done } : t))); return; }
    const current = remoteTasks.find((t) => t.id === id);
    if (!current) { reloadTasks(); return; }
    setRemoteTasks((ts) => ts.map((t) => (t.id === id ? { ...t, done: !t.done } : t))); // optimistic
    await api.updateTask(id, { done: !current.done })
      .then((r) => { if (r.next) setRemoteTasks((ts) => [...ts, fromApi(r.next!)]); }) // a repeating task scheduled its next copy
      .catch(reloadTasks);
  }, [live, remoteTasks, setLocalTasks, reloadTasks]);

  const addTask = useCallback((label: string, extra: Partial<ApiTask> = {}) => {
    const clean = label.trim().slice(0, 120);
    if (!clean) return;
    if (!live) { setLocalTasks((ts) => [...ts, { id: `u${Date.now()}`, label: clean, done: false, category: 'custom' }]); return; }
    api.addTask({ title: clean, category: 'custom', ...extra }).then((r) => setRemoteTasks((ts) => [...ts, fromApi(r.task)])).catch(reloadTasks);
  }, [live, setLocalTasks, reloadTasks]);

  const removeTask = useCallback((id: string) => {
    if (!live) { setLocalTasks((ts) => ts.filter((t) => t.id !== id)); return; }
    setRemoteTasks((ts) => ts.filter((t) => t.id !== id));
    api.deleteTask(id).catch(reloadTasks);
  }, [live, setLocalTasks, reloadTasks]);

  const { me, setMe, reloadMe } = auth;
  const aiConsent = live ? !!me?.consents.ai_personalization?.granted : localConsent;
  const setAiConsent = useCallback((v: boolean) => {
    if (!live) { setLocalConsent(v); return; }
    if (me) setMe({ ...me, consents: { ...me.consents, ai_personalization: { granted: v, version: '', at: new Date().toISOString() } } });
    api.setConsent('ai_personalization', v).then((r) => { if (me) setMe({ ...me, consents: r.consents }); }).catch(() => { void reloadMe(); });
  }, [live, me, setMe, setLocalConsent, reloadMe]);

  const resetDemo = useCallback(() => {
    setLocalTasks(demoTasks);
    setLocalConsent(true);
    setDemoStripHidden(false);
    setLargeText(false);
  }, [setLocalTasks, setLocalConsent, setDemoStripHidden, setLargeText]);

  const value = useMemo<AppState>(() => ({
    tasks: live ? remoteTasks : localTasks,
    tasksLoading: live && tasksLoading,
    tasksError: live && tasksError,
    reloadTasks, toggleTask, addTask, removeTask, aiConsent, setAiConsent,
    demoStripHidden, hideDemoStrip: () => setDemoStripHidden(true), largeText, setLargeText, resetDemo,
  }), [live, remoteTasks, localTasks, tasksLoading, tasksError, reloadTasks, toggleTask, addTask, removeTask, aiConsent, setAiConsent, demoStripHidden, setDemoStripHidden, largeText, setLargeText, resetDemo]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAppState(): AppState {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useAppState must be used inside AppStateProvider');
  return ctx;
}

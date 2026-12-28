import { beforeEach, describe } from 'vitest';
import { memoryStore } from '../lib/cloud/store';
import { scenarios } from './cloudScenarios';

// The Firebase-mode backend against an in-memory store: same behaviour as the server's API.
let store = memoryStore();
let clock = new Date('2026-12-08T03:00:00Z');
beforeEach(() => { store = memoryStore(); clock = new Date('2026-12-08T03:00:00Z'); });

describe('Firebase mode (in-memory store)', () => {
  scenarios({
    storeFor: () => store,
    read: (p) => store.get(p),
    update: (p, d) => store.commit([{ type: 'update', path: p, data: d }]),
    paths: async () => Object.keys(store.dump()),
    now: () => clock,
    advance: (ms) => { clock = new Date(clock.getTime() + ms); },
  });
});

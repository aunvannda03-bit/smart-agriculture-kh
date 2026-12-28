import '@testing-library/jest-dom/vitest';
// jsdom lacks these browser APIs. (Rules tests run in plain Node, without a DOM.)
if (typeof Element !== 'undefined') {
  Element.prototype.scrollIntoView = function () {};
  window.scrollTo = (() => {}) as typeof window.scrollTo;
}

// Session-wide page state (scanner, chat) starts empty in every test.
import { afterEach as afterEachTest } from 'vitest';
import { resetSessionState } from './lib/sessionState';
afterEachTest(() => resetSessionState());

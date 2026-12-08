import '@testing-library/jest-dom/vitest';
// jsdom lacks these browser APIs. (Rules tests run in plain Node, without a DOM.)
if (typeof Element !== 'undefined') {
  Element.prototype.scrollIntoView = function () {};
  window.scrollTo = (() => {}) as typeof window.scrollTo;
}

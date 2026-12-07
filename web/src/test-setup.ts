import '@testing-library/jest-dom/vitest';
// jsdom lacks these browser APIs.
Element.prototype.scrollIntoView = function () {};
window.scrollTo = (() => {}) as typeof window.scrollTo;

import '@testing-library/jest-dom/vitest';

// jsdom has no IntersectionObserver; motion's whileInView needs one to mount.
// This stub reports every observed element as immediately intersecting, so
// whileInView content reaches its visible state in tests too (matching how
// it behaves in a real, small viewport) instead of staying stuck at `initial`.
class IntersectionObserverStub {
  constructor(callback) {
    this.callback = callback;
  }
  observe(target) {
    queueMicrotask(() => this.callback([{ target, isIntersecting: true }], this));
  }
  unobserve() {}
  disconnect() {}
}

globalThis.IntersectionObserver = IntersectionObserverStub;

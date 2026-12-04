import "@testing-library/jest-dom/vitest";

// Node 25+ defines globalThis.localStorage/sessionStorage getters that return
// undefined without --localstorage-file, which causes Vitest 2's jsdom
// environment to skip copying jsdom's Storage objects onto globalThis.
if (typeof globalThis.jsdom !== "undefined" && globalThis.jsdom.window) {
  for (const key of ["localStorage", "sessionStorage"]) {
    if (globalThis.jsdom.window[key]) {
      Object.defineProperty(globalThis, key, {
        value: globalThis.jsdom.window[key],
        configurable: true,
        writable: true,
      });
    }
  }
}

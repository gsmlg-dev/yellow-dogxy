// jsondiffpatch 0.1 reads `window` once, at load, and otherwise require()s
// its package.json. Module service workers have no window.
if (typeof globalThis.window === 'undefined') {
  globalThis.window = globalThis;
}

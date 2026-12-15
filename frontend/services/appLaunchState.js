// Tracks when the launch splash GIF is gone, so startup prompts wait for the open app.
let appReady = false;
let resolveReady;
const readyPromise = new Promise((resolve) => { resolveReady = resolve; });

export function markAppReady() {
  if (appReady) return;
  appReady = true;
  resolveReady?.();
}

export function isAppReady() {
  return appReady;
}

export function waitForAppReady() {
  return appReady ? Promise.resolve() : readyPromise;
}

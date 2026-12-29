const minute = 60_000;

// Use elapsed time so a delayed timer (sleep or a suspended WebView) runs once on wake.
export function watchSync({ day, connected, busy, run, failure }) {
  let lastInput = Date.now(), lastSync = lastInput, lastDay = day();
  let reconnect = false, running = false;
  function started() {
    lastSync = Date.now();
    lastDay = day();
    reconnect = false;
  }
  async function check() {
    if (running || busy() || !connected() || !navigator.onLine || document.querySelector('dialog[open]')) return;
    const now = Date.now();
    const idle = document.hidden || !document.hasFocus() || now - lastInput >= 5 * minute;
    const hourly = idle && now - lastSync >= 60 * minute;
    if (!hourly && !reconnect && lastDay === day()) return;
    // The login guard also runs here in case the normal expiry timer slept.
    if (!window.dispatchEvent(new Event('mqx-before-sync', { cancelable: true }))) return;
    running = true;
    try {
      await run(hourly);
    } catch (error) {
      failure(error);
    } finally {
      running = false;
    }
  }
  for (const event of ['keydown', 'pointerdown', 'pointermove', 'wheel', 'input'])
    window.addEventListener(event, e => { if (e.isTrusted) lastInput = Date.now(); }, { capture: true, passive: true });
  window.addEventListener('online', () => {
    reconnect = true;
    check();
  });
  for (const event of ['focus', 'blur', 'pageshow', 'mqx-sync-tick']) window.addEventListener(event, check);
  document.addEventListener('visibilitychange', check);
  document.addEventListener('close', e => { if (e.target instanceof HTMLDialogElement) check(); }, true);
  setInterval(check, minute);
  return started;
}

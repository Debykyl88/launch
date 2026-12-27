// Opens a cut in Chrome without the HyperFrames runtime, for quick looks and measurements.
import { openBrowser, serve } from './util.mjs';

export async function mount(cut) {
  const [width, height] = cut.size;
  const server = await serve(cut.dir);
  const browser = await openBrowser({ width, height, offline: true });
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`${server.url}/index.html`, { waitUntil: 'load' });
  await page.evaluate(async () => {
    for (const host of document.querySelectorAll('[data-composition-src]')) {
      const doc = new DOMParser().parseFromString(await (await fetch(host.dataset.compositionSrc)).text(), 'text/html');
      host.append(doc.querySelector('template').content.cloneNode(true));
      for (const old of host.querySelectorAll('script')) { const s = document.createElement('script'); s.textContent = old.textContent; old.replaceWith(s); }
      for (const v of host.querySelectorAll('video')) { v.dataset.at = host.dataset.start; v.preload = 'auto'; }
    }
    await document.fonts.ready;
    window.seekTo = async (t) => {
      for (const host of document.querySelectorAll('[data-composition-src]')) {
        const s = +host.dataset.start;
        host.style.visibility = t >= s - 1e-6 && t < s + +host.dataset.duration - 1e-6 ? 'visible' : 'hidden';
      }
      window.dispatchEvent(new CustomEvent('hf-seek', { detail: { time: t } }));
      await Promise.all([...document.querySelectorAll('video')].map(async (v) => {
        const local = t - v.dataset.at - v.dataset.start, on = local >= 0 && local < +v.dataset.duration;
        v.style.visibility = on ? 'inherit' : 'hidden';
        if (!on) return;
        const goal = +v.dataset.mediaStart + local * +(v.dataset.playbackRate ?? 1) + 0.004;
        if (Math.abs(v.currentTime - goal) < 0.002) return;
        await new Promise((ok) => { v.addEventListener('seeked', ok, { once: true }); v.addEventListener('error', ok, { once: true }); v.currentTime = goal; setTimeout(ok, 3000); });
      }));
    };
    window.dispatchEvent(new Event('launch-ready'));
  });
  return { page, errors, close: async () => { await browser.close(); server.close(); } };
}

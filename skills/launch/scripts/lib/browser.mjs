// Films a real page: real Chrome, real input events, the frames Chrome drew with the times it drew them.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ffmpeg, openBrowser, probe, round, writeJson, Stop } from './util.mjs';

const sleep = (s) => new Promise((r) => setTimeout(r, s * 1000));
const ease = (u) => (u < 0.5 ? 4 * u ** 3 : 1 - (-2 * u + 2) ** 3 / 2);

export async function filmBrowser({ url, dir, viewport = [1280, 720], scale = 2, steps, regions = {}, offline, ready }) {
  const [width, height] = viewport;
  const browser = await openBrowser({ width, height, scale, offline, film: true });
  const tmp = mkdtempSync(join(tmpdir(), 'launch-frames-'));
  try {
    const [page] = await browser.pages();
    const problems = [];
    page.on('pageerror', (e) => problems.push(`page error: ${e.message}`));
    page.on('requestfailed', (r) => problems.push(`request failed: ${r.url().slice(0, 200)} (${r.failure()?.errorText})`));
    page.on('response', (r) => { if (r.status() >= 400 && !r.url().endsWith('/favicon.ico')) problems.push(`HTTP ${r.status()}: ${r.url().slice(0, 200)}`); });
    // Hold the page's own clock at the start line: warm the browser on a blank page first.
    await page.goto('about:blank');
    const cdp = await page.createCDPSession();
    const frames = [];
    let writing = Promise.resolve();
    cdp.on('Page.screencastFrame', (f) => {
      const n = frames.length;
      frames.push(f.metadata.timestamp);
      writing = writing.then(() => writeFileSync(join(tmp, `${String(n).padStart(6, '0')}.jpg`), Buffer.from(f.data, 'base64')));
      cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => {});
    });
    await page.goto(url, { waitUntil: 'load', timeout: 30000 }).catch((e) => { throw new Stop(`could not open the page: ${e.message}`, null, 2); });
    if (ready) await page.waitForSelector(ready, { timeout: 30000 }).catch(() => { throw new Stop(`the page never showed ${ready}`, null, 2); });
    await page.evaluate(() => document.fonts.ready.then(() => {}));

    // Rewind what the page animates on load, so the take has its beginning.
    await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 96, maxWidth: width * scale, maxHeight: height * scale, everyNthFrame: 1 });
    await page.evaluate(() => document.getAnimations({ subtree: true }).forEach((a) => { a.cancel(); a.play(); }));
    const t0 = Date.now() / 1000;
    const now = () => Date.now() / 1000 - t0;
    const pointer = [], boxes = {}, texts = [], marks = {}, regionTimes = [];
    let at = [width * 0.5, height * 1.08];

    const measure = async () => {
      const found = await page.evaluate((sel) => {
        const vis = [];
        const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        while (walker.nextNode()) {
          const p = walker.currentNode.parentElement;
          const s = walker.currentNode.textContent.trim();
          if (s && !['SCRIPT', 'STYLE'].includes(p.tagName) && p.checkVisibility({ opacityProperty: true, visibilityProperty: true })) vis.push(s);
        }
        const box = {};
        for (const [k, q] of Object.entries(sel)) {
          const r = document.querySelector(q)?.getBoundingClientRect();
          if (r && r.width && r.height) box[k] = [r.x, r.y, r.width, r.height].map((v) => Math.round(v * 10) / 10);
        }
        return { vis, box };
      }, regions);
      const t = round(now());
      regionTimes.push(t);
      texts.push({ t, text: found.vis });
      for (const [k, b] of Object.entries(found.box)) (boxes[k] ??= []).push({ t, box: b });
    };
    const target = async (to) => {
      if (Array.isArray(to)) return to;
      const q = regions[to] ?? to;
      const h = await page.waitForSelector(q, { visible: true, timeout: 10000 }).catch(() => null);
      if (!h) throw new Stop(`the page has no visible ${q}`, 'Fix the selector in demo.json.', 2);
      await h.evaluate((e) => e.scrollIntoViewIfNeeded?.());
      const r = await h.evaluate((e) => { const b = e.getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2]; });
      return r;
    };
    const travel = async (to, seconds = 0.7) => {
      const [x0, y0] = at, begun = now();
      for (;;) {
        const u = Math.min(1, (now() - begun) / seconds), e = ease(u);
        at = [x0 + (to[0] - x0) * e, y0 + (to[1] - y0) * e];
        await page.mouse.move(...at);
        pointer.push([round(now()), round(at[0], 1), round(at[1], 1)]);
        if (u >= 1) return;
        await sleep(0.012);
      }
    };

    await measure();
    for (const step of steps) {
      if (step.mark) marks[step.mark] = round(now());
      if (step.wait) await sleep(step.wait);
      if (step.waitFor) await page.waitForSelector(regions[step.waitFor] ?? step.waitFor, { visible: true, timeout: (step.timeout ?? 30) * 1000 }).catch(() => { throw new Stop(`the page never showed ${step.waitFor}`, null, 2); });
      if (step.move ?? step.hover) await travel(await target(step.move ?? step.hover), step.over);
      if (step.click) {
        await travel(await target(step.click), step.over);
        await page.mouse.down(); pointer.push([round(now()), ...at.map((v) => round(v, 1)), 1]);
        await sleep(0.09);
        await page.mouse.up(); pointer.push([round(now()), ...at.map((v) => round(v, 1)), 0]);
      }
      if (step.type) for (const ch of step.type) { await page.keyboard.type(ch); await sleep(0.07); }
      if (step.press) await page.keyboard.press(step.press);
      if (step.scroll) {
        const total = step.scroll, over = step.over ?? 1.2, begun = now();
        let done = 0;
        while (done < Math.abs(total)) {
          const goal = ease(Math.min(1, (now() - begun) / over)) * Math.abs(total);
          await page.mouse.wheel({ deltaY: Math.sign(total) * (goal - done) });
          done = goal; await sleep(0.012);
        }
      }
      if (step.upload) await (await page.$(regions[step.upload[0]] ?? step.upload[0])).uploadFile(step.upload[1]);
      await measure();
    }
    await sleep(0.1);
    const duration = round(now());
    const still = await page.screenshot({ type: 'png' });
    await cdp.send('Page.stopScreencast');
    await writing;
    if (!frames.length) throw new Stop('Chrome drew no frames', null, 2);

    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'end.png'), still);
    // Real frame times in, constant 60 per second out. A frame stays up until Chrome drew the next one.
    const first = frames.findLastIndex((t) => t <= t0 + 0.02);
    const from = Math.max(0, first);
    const list = ['ffconcat version 1.0'];
    for (let i = from; i < frames.length; i++) {
      const start = i === from ? t0 : frames[i], end = i + 1 < frames.length ? frames[i + 1] : t0 + duration;
      list.push(`file ${String(i).padStart(6, '0')}.jpg`, `duration ${Math.max(0.001, end - start).toFixed(6)}`);
    }
    list.push(`file ${String(frames.length - 1).padStart(6, '0')}.jpg`);
    writeFileSync(join(tmp, 'list.txt'), list.join('\n'));
    ffmpeg(['-f', 'concat', '-i', join(tmp, 'list.txt'), '-vf', 'fps=60,scale=trunc(iw/2)*2:trunc(ih/2)*2:out_color_matrix=bt709:out_range=tv,format=yuv420p', '-t', String(duration), '-c:v', 'libx264', '-preset', 'medium', '-crf', '12', '-g', '30', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-movflags', '+faststart', join(dir, 'footage.mp4')]);
    const got = probe(join(dir, 'footage.mp4'));
    if (Math.abs(got.width - width * scale) > 2) throw new Stop(`Chrome filmed ${got.width} pixels across instead of ${width * scale}`, 'Set "scale": 1 for this take, or use another Chrome.');
    writeJson(join(dir, 'page.json'), { size: [width, height], scale, duration, marks, regions: boxes, pointer, texts, drawnFrames: frames.length - from });
    return { duration, problems, drawnFrames: frames.length - from };
  } finally {
    await browser.close();
    rmSync(tmp, { recursive: true, force: true });
  }
}

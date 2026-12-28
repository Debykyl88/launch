/* Launch stage. Every picture is a pure function of time: seek anywhere, in any order, and get the same frame.
   HyperFrames sends `hf-seek`; nothing here runs on a clock of its own. */
(() => {
  const E = {
    linear: (u) => u,
    in: (u) => u * u * u,
    out: (u) => 1 - (1 - u) ** 4,
    inOut: (u) => (u < 0.5 ? 8 * u ** 4 : 1 - (-2 * u + 2) ** 4 / 2),
    snap: (u) => (u === 1 ? 1 : 1 - 2 ** (-11 * u)),
  };
  const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
  const at = (t, start, over, ease = 'out') => (over <= 0 ? +(t >= start) : (E[ease] ?? E.out)(clamp((t - start) / over)));
  const mix = (a, b, u) => a + (b - a) * u;
  const scenes = [], takes = {}, custom = {};

  /* Camera: scale changes geometrically and the framing stays anchored, so a push never swerves. */
  function camera(keys, t) {
    let v = keys[0];
    for (let i = 1; i < keys.length; i++) {
      const k = keys[i];
      if (t < k.at) break;
      const u = at(t, k.at, k.over, k.ease);
      const s = v.s * (k.s / v.s) ** u;
      const w = Math.abs(k.s - v.s) < 1e-4 * v.s ? u : (1 / v.s - 1 / s) / (1 / v.s - 1 / k.s);
      v = { s, x: mix(v.x, k.x, w), y: mix(v.y, k.y, w) };
    }
    return v;
  }

  const takeTime = (p, t) => clamp(p.from + (t - p.delay) * p.speed, p.from, p.to);

  function buildTerminal(p, el) {
    const data = takes[p.take], C = data.cell, rows = [];
    const world = el.querySelector('.lw'), above = world.firstChild; // marks stay on top of the text
    for (let y = 0; y < data.rows; y++) {
      const r = document.createElement('div');
      r.className = 'lr';
      r.style.cssText = `position:absolute;left:${C.pad}px;top:${C.pad + y * C.h}px;height:${C.h}px;width:${data.cols * C.w}px`;
      world.insertBefore(r, above); rows.push(r);
    }
    const caret = document.createElement('div');
    caret.style.cssText = `position:absolute;width:${C.w}px;height:${C.h - 4}px;background:${p.term.cursor}`;
    world.insertBefore(caret, above);
    const color = (v) => (v == null ? null : typeof v === 'string' ? v : v < 16 ? p.term.ansi[v] : v > 231 ? `rgb(${Array(3).fill(8 + (v - 232) * 10)})` : `rgb(${[36, 6, 1].map((d) => { const c = Math.floor((v - 16) / d) % 6; return c ? 55 + c * 40 : 0; })})`);
    const paint = (r, runs) => {
      r.textContent = '';
      for (const [x, text, s = {}] of runs) {
        const span = document.createElement('span');
        let f = color(s.f), b = color(s.b);
        if (s.i) [f, b] = [b ?? p.term.bg, f ?? p.term.fg];
        span.textContent = text;
        span.style.cssText = `position:absolute;white-space:pre;left:${x * C.w}px;top:0;height:${C.h}px;line-height:${C.h}px;${f ? `color:${f};` : ''}${b ? `background:${b};` : ''}${s.w ? 'font-weight:700;' : ''}${s.d ? 'opacity:.6;' : ''}${s.u ? 'text-decoration:underline;' : ''}`;
        r.append(span);
      }
    };
    let shown = -1;
    return (time) => {
      let n = -1;
      while (n + 1 < data.frames.length && data.frames[n + 1].t <= time + 1e-6) n++;
      if (n === shown) return;
      if (n < shown) { rows.forEach((r) => (r.textContent = '')); shown = -1; }
      const next = {};
      for (let i = shown + 1; i <= n; i++) Object.assign(next, data.frames[i].rows);
      for (const y in next) paint(rows[y], next[y]);
      const c = data.frames[Math.max(0, n)].cursor;
      caret.style.left = C.pad + c[0] * C.w + 'px'; caret.style.top = C.pad + c[1] * C.h + 2 + 'px';
      shown = n;
    };
  }

  function pointerAt(list, time) {
    if (!list.length || time < list[0][0]) return null;
    let lo = 0, hi = list.length - 1;
    while (lo < hi) { const m = (lo + hi + 1) >> 1; if (list[m][0] <= time) lo = m; else hi = m - 1; }
    const a = list[lo], b = list[lo + 1] ?? a;
    const u = b[0] - a[0] > 0 && b[0] - a[0] < 0.1 ? (time - a[0]) / (b[0] - a[0]) : 0;
    let press = null;
    for (let i = lo; i >= 0 && press === null; i--) if (list[i].length > 3 && list[i][3] === 1) press = time - list[i][0];
    return { x: mix(a[1], b[1], u), y: mix(a[2], b[2], u), press };
  }

  const pick = (from, selector, key, value) => [...from.querySelectorAll(selector)].find((e) => e.dataset[key] === String(value));

  function scene(id, spec) {
    const root = pick(document, '[data-launch-scene]', 'launchScene', id);
    const plates = spec.plates.map((p, i) => {
      const el = pick(root, '[data-plate]', 'plate', i);
      return { ...p, el, world: el.querySelector('.lw'), pointer: el.querySelector('.lp'), ring: el.querySelector('.lq'), marks: [...el.querySelectorAll('.lm')], stills: [...el.querySelectorAll('.ls')], draw: p.kind === 'terminal' ? buildTerminal(p, el) : null };
    });
    const texts = spec.texts.map((x) => ({ ...x, el: pick(root, '[data-text]', 'text', x.id) }));
    const s = { id, spec, root, plates, texts, start: () => {
      const host = pick(document, '[data-composition-id][data-start]', 'compositionId', id);
      return host ? Number(host.dataset.start) : spec.start; // Studio may have moved it
    } };
    s.render = (t) => {
      let shift = [0, 0], clip = 'none', opacity = 1;
      const move = (kind, from, u, incoming) => {
        const d = { right: [1, 0], left: [-1, 0], bottom: [0, 1], top: [0, -1] }[from] ?? [1, 0];
        if (kind === 'push') shift = incoming ? d.map((v) => v * (1 - u)) : d.map((v) => -v * u);
        if (!incoming) return;
        if (kind === 'wipe') clip = `inset(${(d[1] > 0 ? 1 - u : 0) * 100}% ${(d[0] < 0 ? 1 - u : 0) * 100}% ${(d[1] < 0 ? 1 - u : 0) * 100}% ${(d[0] > 0 ? 1 - u : 0) * 100}%)`;
        if (kind === 'iris') { const [x, y] = spec.enter.at ?? [0.5, 0.5]; clip = `circle(${u * 120}% at ${x * 100}% ${y * 100}%)`; }
        if (kind === 'fade') opacity = u;
      };
      if (spec.enter && t < spec.enter.over) move(spec.enter.type, spec.enter.from, at(t, 0, spec.enter.over, spec.enter.ease ?? 'inOut'), true);
      if (spec.exit && t > spec.duration) move(spec.exit.type, spec.exit.from, at(t, spec.duration, spec.exit.over, spec.exit.ease ?? 'inOut'), false);
      root.style.transform = shift[0] || shift[1] ? `translate(${shift[0] * 100}%, ${shift[1] * 100}%)` : 'none';
      root.style.clipPath = clip; root.style.opacity = opacity;

      for (const p of plates) {
        const out = t < (p.show ?? 0) || t >= (p.gone ?? Infinity);
        p.el.style.opacity = out ? 0 : 1;
        if (out) { p.view ??= p.camera[0]; continue; }
        const time = takeTime(p, t), c = camera(p.camera, t), [, , w, h] = p.box;
        p.view = c;
        p.world.style.transform = `translate(${w / 2 - c.x * c.s}px, ${h / 2 - c.y * c.s}px) scale(${c.s})`;
        p.draw?.(time);
        if (p.stills.length === 2) p.stills[1].style.opacity = t >= p.delay + (p.to - p.from) / p.speed - 1 / 120 ? 1 : 0;
        if (p.pointer) {
          const q = pointerAt(p.track, time);
          p.pointer.style.opacity = q ? 1 : 0; p.ring.style.opacity = 0;
          if (q) {
            p.pointer.style.transform = `translate(${q.x}px, ${q.y}px) scale(${(p.cursor / 24 / c.s) * (q.press !== null && q.press < 0.16 ? 0.86 : 1)})`;
            const r = q.press === null ? 1 : clamp(q.press / 0.5);
            p.ring.style.opacity = 1 - r;
            p.ring.style.transform = `translate(${q.x}px, ${q.y}px) scale(${(p.cursor / 24 / c.s) * (0.4 + 1.6 * E.out(r))})`;
          }
        }
        p.marks.forEach((m, i) => {
          const k = p.markSpecs[i], u = at(t, k.at, k.over, 'inOut');
          const on = t >= k.at && t < k.until;
          if (k.type === 'spot') { m.style.opacity = on ? u * k.strength : 0; return; }
          m.style.opacity = on ? 1 : 0;
          m.querySelector('path').style.strokeDashoffset = 1 - u;
        });
      }
      for (const x of texts) {
        const on = t >= x.at && t < x.until;
        x.el.style.visibility = on ? 'inherit' : 'hidden'; // 'visible' would show through a scene that is not on screen
        [...x.el.querySelectorAll('.li')].forEach((l, i) => {
          const u = at(t, x.at + i * 0.07, x.over, 'snap');
          if (x.motion === 'rise') l.style.transform = `translateY(${(1 - u) * 105}%)`;
          if (x.motion === 'fade') l.style.opacity = u;
          if (x.motion === 'wipe') l.style.clipPath = `inset(-20% ${(1 - at(t, x.at + i * 0.12, x.over, 'inOut')) * 104}% -20% -4%)`;
        });
      }
      custom[id]?.(t, root, { at, mix, clamp, ease: E, duration: spec.duration });
    };
    scenes.push(s);
    s.render(0);
  }

  function seek(time) {
    for (const s of scenes) {
      const t = time - s.start();
      if (t >= -1e-6 && t < s.spec.slot + 1e-6) s.render(Math.max(0, t));
    }
  }
  window.addEventListener('hf-seek', (e) => seek(e.detail.time));

  /* What `launch check` asks: is the action in frame, is it covered, does the text fit, can a phone read it. */
  function measure(time) {
    const W = window.innerWidth, H = window.innerHeight, out = [];
    for (const s of scenes) {
      const t = time - s.start();
      if (t < 0 || t >= s.spec.duration) continue;
      const settling = s.spec.enter && t < s.spec.enter.over;
      const texts = s.texts.filter((x) => t >= x.at + x.over && t < x.until).map((x) => {
        const b = x.el.getBoundingClientRect(), range = document.createRange(), r = { x: Infinity, y: Infinity, right: 0, bottom: 0 };
        for (const line of x.el.querySelectorAll('.li')) { // the letters themselves, not the block around them
          range.selectNodeContents(line);
          for (const q of range.getClientRects()) { r.x = Math.min(r.x, q.x); r.y = Math.min(r.y, q.y); r.right = Math.max(r.right, q.right); r.bottom = Math.max(r.bottom, q.bottom); }
        }
        r.width = r.right - r.x; r.height = r.bottom - r.y;
        return { id: x.id, box: [r.x, r.y, r.width, r.height], px: parseFloat(getComputedStyle(x.el).fontSize), spills: r.right > b.right + 2 || r.x < b.x - 2, outside: r.x < W * 0.03 || r.y < H * 0.03 || r.right > W * 0.97 || r.bottom > H * 0.97 };
      });
      const keeps = [];
      for (const p of s.plates) {
        const c = p.view, [bx, by, bw, bh] = p.box;
        for (const k of p.keep) {
          if (t < k.from || t > k.until) continue;
          const [x, y, w, h] = k.box;
          const f = [bx + bw / 2 + (x - c.x) * c.s, by + bh / 2 + (y - c.y) * c.s, w * c.s, h * c.s];
          const cover = (r) => Math.max(0, Math.min(f[0] + f[2], r[0] + r[2]) - Math.max(f[0], r[0])) * Math.max(0, Math.min(f[1] + f[3], r[1] + r[3]) - Math.max(f[1], r[1])) / (f[2] * f[3]);
          keeps.push({ on: k.on, box: f, visible: cover([Math.max(0, bx), Math.max(0, by), Math.min(W, bx + bw) - Math.max(0, bx), Math.min(H, by + bh) - Math.max(0, by)]), covered: Math.max(0, ...texts.map((x) => cover(x.box))), typePx: p.kind === 'terminal' ? takes[p.take].cell.font * c.s : null });
        }
      }
      out.push({ scene: s.id, t, settling, texts, keeps });
    }
    return out;
  }

  window.Launch = { scene, seek, measure, takes, custom, scenes };
})();

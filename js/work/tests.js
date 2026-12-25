/* Three small drawings for the materials study: a specimen pulled until it necks and breaks, a cylinder
   squeezed until it barrels, and a ball pressed in to leave a dent. Illustrations, not data. */
(() => {
  const LG = window.LG, { h, clamp, smooth } = LG, NS = 'http://www.w3.org/2000/svg';
  const mk = (p, t, a) => { const e = document.createElementNS(NS, t); for (const k in a) e.setAttribute(k, a[k]); p.append(e); return e; };
  const poly = (pts) => 'M' + pts.map(([x, y]) => x.toFixed(1) + ' ' + y.toFixed(1)).join('L') + 'Z';
  const arrow = (x, y, d) => `M${x} ${y}v${d * 15}m-4.5 ${-d * 6}l4.5 ${d * 6}l4.5 ${-d * 6}`;

  /* each drawing takes k: 0 untouched, 1 finished */
  const DRAW = {
    Tensile(s) {
      const a = mk(s, 'path', { class: 'bit' }), b = mk(s, 'path', { class: 'bit' }), g1 = mk(s, 'rect', { class: 'tool', x: 54, width: 52, height: 20, rx: 2 }), g2 = mk(s, 'rect', { class: 'tool', x: 54, width: 52, height: 20, rx: 2 }), f = mk(s, 'path', { class: 'force' });
      return (k) => {
        const e = k * 9, neck = smooth((k - 0.35) / 0.5), gap = k > 0.9 ? smooth((k - 0.9) / 0.1) * 7 : 0;
        const half = (sg) => {
          const r = [], l = [], end = 48 + e + gap;
          for (let i = 0; i <= 40; i++) {
            const d = gap + ((end - gap) * i) / 40 - (i || gap ? 0 : 0.6), y = Math.max(0, d - gap);            // y: distance from the break
            const w = 9 + 6 * smooth((y - 27 - e) / 9) - 6.2 * neck * Math.exp(-((y / 9) ** 2)) + (gap ? (i ? 0 : -1) : 0);
            r.push([80 + w, 80 + sg * d]); l.push([80 - w, 80 + sg * d]);
          }
          return poly([...r, ...l.reverse()]);
        };
        a.setAttribute('d', half(-1)); b.setAttribute('d', half(1));
        g1.setAttribute('y', 80 - 62 - e - gap); g2.setAttribute('y', 80 + 42 + e + gap);
        f.setAttribute('d', arrow(124, 44 - e, -1) + arrow(124, 116 + e, 1));
      };
    },
    Compression(s) {
      const a = mk(s, 'path', { class: 'bit' }), t = mk(s, 'rect', { class: 'tool', x: 34, width: 92, height: 14, rx: 2 }), f = mk(s, 'path', { class: 'force' });
      mk(s, 'rect', { class: 'tool', x: 34, y: 124, width: 92, height: 14, rx: 2 });
      return (k) => {
        const H = 74 - 27 * k, r = [], l = [];
        for (let i = 0; i <= 24; i++) { const v = i / 24, w = 19 + 3 * k + 9 * k * (1 - (2 * v - 1) ** 2); r.push([80 + w, 124 - H * v]); l.push([80 - w, 124 - H * v]); }
        a.setAttribute('d', poly([...r, ...l.reverse()])); t.setAttribute('y', 110 - H);
        f.setAttribute('d', arrow(80, 85 - H, 1));
      };
    },
    Hardness(s) {
      const a = mk(s, 'path', { class: 'bit' }), t = mk(s, 'path', { class: 'tool' }), b = mk(s, 'circle', { class: 'tool', cx: 80, r: 15 }), f = mk(s, 'path', { class: 'force' });
      return (k) => {
        const down = smooth(k / 0.6), up = smooth((k - 0.7) / 0.3), d = 9 * smooth((k - 0.25) / 0.35), top = 92, cy = top - 15 - 9 + 18 * down - 22 * up;
        const w = Math.sqrt(Math.max(0, 15 * 15 - (15 - d) ** 2));
        a.setAttribute('d', d > 0.05 ? `M34 ${top}H${80 - w}A15 15 0 0 0 ${80 + w} ${top}H126V138H34Z` : `M34 ${top}H126V138H34Z`);
        b.setAttribute('cy', cy); t.setAttribute('d', `M72 ${cy - 34}h16v24h-16z`);
        f.setAttribute('d', arrow(108, cy - 32, up > 0.02 ? -1 : 1));
      };
    },
  };

  LG.tests = (root) => {
    const put = Object.entries(DRAW).map(([name, make]) => {
      const s = document.createElementNS(NS, 'svg'); s.setAttribute('viewBox', '0 0 160 160');
      root.append(h('figure', {}, s, h('figcaption', {}, name)));
      return make(s);
    });
    put[0](0.8); put[1](1); put[2](0.62);
    if (LG.reduced) return;
    let near = false, t = 0;
    new IntersectionObserver(([e]) => { near = e.isIntersecting; }).observe(root);
    LG.tickers.push((dt) => {
      if (!near) return;
      t = (t + dt / 5.5) % 1;
      root.style.setProperty('--in', Math.min(1, clamp(t / 0.05), clamp((1 - t) / 0.05)));   // fades between repeats
      const k = smooth(clamp((t - 0.06) / 0.62)); put.forEach((f) => f(k));
    });
  };
})();

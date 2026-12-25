/* The results of my controlled study, drawn from the 15 trials in js/cad/trials.js: depth against time,
   then a table of where every run finished. Both share the design filter and the unit switch. */
(() => {
  const LG = window.LG, { h, clamp } = LG;
  const NS = 'http://www.w3.org/2000/svg';
  const sv = (t, a = {}, ...kids) => { const e = document.createElementNS(NS, t); for (const k in a) e.setAttribute(k, a[k]); e.append(...kids); return e; };
  const SET = [['short', 'Short fin', '26.8 cm²'], ['regular', 'Regular fin', '36.1 cm²'], ['long', 'Long fin', '45.5 cm²']];
  const BOTTOM = 6.25;                              // body-lengths at the foot of the plot
  const UNIT = {
    bl: { k: 1, digits: 2, ticks: [0, 1, 2, 3, 4, 5, 6], axis: 'Depth, body-lengths', short: 'body-lengths' },
    mm: { k: 27, digits: 0, ticks: [0, 25, 50, 75, 100, 125, 150], axis: 'Depth, mm', short: 'mm' },
  };

  LG.results = async (root) => {
    await LG.need('js/cad/trials.js');
    const D = LG.trials, N = D.mean.short.length, T1 = (N - 1) * D.dt;
    const sd = {};
    for (const [k] of SET) sd[k] = D.mean[k].map((m, i) => Math.sqrt(D.runs[k].reduce((s, r) => s + (r[i] - m) ** 2, 0) / (D.runs[k].length - 1)));
    let only = null, unit = 'bl', at = null;
    const num = (bl) => (bl * UNIT[unit].k).toFixed(UNIT[unit].digits);
    const lab = (name, k, i) => (unit === 'mm' ? D[name + 'Mm'][k][i].toFixed(1) : D[name][k][i].toFixed(2));      // the lab table's own numbers

    /* ---------- one row of controls for both parts ---------- */
    const group = (label, opts, on) => {
      const bs = opts.map(([v, ...kids]) => h('button', { type: 'button', 'aria-pressed': false, onclick: () => pick(v) }, ...kids));
      const pick = (v) => { bs.forEach((b, i) => b.setAttribute('aria-pressed', opts[i][0] === v)); on(v); };
      return { el: h('div', { class: 'chips', role: 'group', 'aria-label': label }, ...bs), pick };
    };
    const which = group('Design shown', [[null, 'All three'], ...SET.map(([k, n]) => [k, h('i', { class: 'key ' + k }), n])], (v) => { only = v; draw(); table(); });
    const units = group('Units', [['bl', 'Body-lengths'], ['mm', 'Millimeters']], (v) => { unit = v; draw(); table(); });

    const svg = sv('svg', { tabindex: 0, role: 'img', 'aria-label': 'Depth against time for 15 trials over 300 seconds. Mean final depth: short fin 4.87, regular fin 4.28, long fin 2.30 body-lengths. Arrow keys read values along the curves.' });
    const tip = h('div', { class: 'tip', hidden: true }), plot = h('div', { class: 'plot' }, svg, tip), grid = h('div', { class: 'runs' });
    root.append(h('div', { class: 'filters' }, which.el, units.el), plot, grid);

    /* ---------- depth against time ---------- */
    let W = 0, H = 0, M, x, y, cross, dots, shown = LG.reduced;
    const line = (a) => a.map((v, i) => (i ? 'L' : 'M') + x(i * D.dt).toFixed(1) + ' ' + y(v).toFixed(1)).join('');
    function draw() {
      W = plot.clientWidth; if (!W) return;
      const small = W < 640;
      H = small ? 400 : Math.round(clamp(W * 0.44, 420, 560));
      M = { l: small ? 34 : 46, r: small ? 14 : 168, t: 30, b: 46 };
      x = (t) => M.l + (t / T1) * (W - M.l - M.r); y = (d) => M.t + (d / BOTTOM) * (H - M.t - M.b);
      svg.setAttribute('viewBox', `0 0 ${W} ${H}`); svg.style.height = H + 'px'; svg.replaceChildren();
      const x1 = W - M.r, u = UNIT[unit];

      /* the ground: the plot gets darker with depth, like the soil it stands for */
      const wipe = sv('rect', { x: 0, y: 0, width: shown ? W : 0, height: H });
      svg.append(sv('defs', {}, sv('linearGradient', { id: 'soil', x1: 0, y1: 0, x2: 0, y2: 1 }, sv('stop', { offset: 0, class: 'soil0' }), sv('stop', { offset: 1, class: 'soil1' })), sv('clipPath', { id: 'wipe' }, wipe)),
        sv('rect', { x: M.l, y: y(0), width: x1 - M.l, height: y(BOTTOM) - y(0), fill: 'url(#soil)' }));
      for (const t of u.ticks) {
        const yy = y(t / u.k);
        svg.append(sv('line', { x1: M.l, x2: x1, y1: yy, y2: yy, class: t ? 'grid' : 'ground' }), sv('text', { x: M.l - 9, y: yy + 4.5, 'text-anchor': 'end' }, String(t)));
      }
      for (let t = 0; t <= T1; t += small ? 100 : 50) svg.append(sv('text', { x: x(t), y: y(BOTTOM) + 20, 'text-anchor': t === T1 ? 'end' : t ? 'middle' : 'start' }, String(t)));
      svg.append(sv('text', { x: 0, y: 14 }, u.axis), sv('text', { x: x1, y: H - 4, 'text-anchor': 'end' }, 'Time, s'));

      const body = sv('g', { 'clip-path': 'url(#wipe)' }), ends = sv('g', { class: 'ends' });
      svg.append(body, ends);
      const on = SET.filter(([k]) => !only || k === only);
      if (only) {                                    // one design at a time leaves room for its spread
        const hi = D.mean[only].map((m, i) => Math.max(0, m - sd[only][i])), lo = D.mean[only].map((m, i) => m + sd[only][i]);
        body.append(sv('path', { class: 'band ' + only, d: line(hi) + lo.map((v, i) => [i, v]).reverse().map(([i, v]) => `L${x(i * D.dt).toFixed(1)} ${y(v).toFixed(1)}`).join('') + 'Z' }));
      }
      for (const [k] of on) for (const r of D.runs[k]) body.append(sv('path', { class: 'run ' + k, d: line(r) }));
      if (only) for (const [k] of SET) if (k !== only) body.append(sv('path', { class: 'mean rest', d: line(D.mean[k]) }));
      for (const [k] of on) body.append(sv('path', { class: 'mean ' + k, d: line(D.mean[k]) }));

      /* end labels, kept from crowding each other */
      const lift = {}; let above = Infinity;
      for (const [k] of [...SET].sort((a, b) => D.avg[b[0]][0] - D.avg[a[0]][0])) { const yy = y(D.avg[k][0]); above = lift[k] = Math.min(yy, above - (small ? 0 : 56)); }
      for (const [k, name] of SET) {
        const yy = y(D.avg[k][0]), off = only && only !== k;
        ends.append(sv('circle', { cx: x1, cy: yy, r: 5.5, class: 'dot ' + (off ? 'rest' : k) }));
        if (small) ends.append(sv('text', { x: x1 - 12, y: yy - 11, 'text-anchor': 'end', class: 'halo' + (off ? '' : ' strong') }, `${name} ${lab('avg', k, 0)}`));
        else ends.append(sv('text', { x: x1 + 17, y: lift[k] - 1, class: off ? '' : 'strong big' }, lab('avg', k, 0)), sv('text', { x: x1 + 17, y: lift[k] + 17 }, name + ' mean'));
      }
      cross = sv('line', { y1: y(0), y2: y(BOTTOM), class: 'cross', visibility: 'hidden' });
      dots = SET.map(([k]) => sv('circle', { r: 4.5, class: 'dot ' + (only && only !== k ? 'rest' : k), visibility: 'hidden' }));
      svg.append(cross, ...dots);
      svg.wipe = wipe;
      if (!shown) ends.style.opacity = 0;
      read(at);
    }

    /* ---------- reading values off the curves ---------- */
    function read(i) {
      at = i == null ? null : clamp(Math.round(i), 0, N - 1);
      const vis = at == null ? 'hidden' : 'visible';
      tip.hidden = at == null; cross.setAttribute('visibility', vis); dots.forEach((d) => d.setAttribute('visibility', vis));
      if (at == null) return;
      const X = x(at * D.dt); cross.setAttribute('x1', X); cross.setAttribute('x2', X);
      SET.forEach(([k], j) => { dots[j].setAttribute('cx', X); dots[j].setAttribute('cy', y(D.mean[k][at])); });
      tip.replaceChildren(h('p', {}, `${at * D.dt} s, mean ± SD in ${UNIT[unit].short}`), ...SET.map(([k, n]) => h('div', { class: only && only !== k ? 'off' : '' }, h('i', { class: 'key ' + k }), h('b', {}, num(D.mean[k][at])), h('span', {}, '± ' + num(sd[k][at])), h('em', {}, n))));
      const w = tip.offsetWidth; tip.style.transform = `translate(${X + 16 + w > W ? X - w - 16 : X + 16}px, ${M.t + 14}px)`;
    }
    const point = (e) => { const b = svg.getBoundingClientRect(), t = ((e.clientX - b.left - M.l) / (W - M.l - M.r)) * T1; read(t < -8 || t > T1 + 8 ? null : t / D.dt); };
    svg.addEventListener('pointermove', point); svg.addEventListener('pointerdown', point);
    svg.addEventListener('pointerleave', () => read(null)); svg.addEventListener('blur', () => read(null));
    svg.addEventListener('keydown', (e) => { const d = { ArrowLeft: -5, ArrowRight: 5 }[e.key]; if (d) { e.preventDefault(); read((at ?? (d > 0 ? -5 : N + 4)) + d); } });

    /* ---------- where every run finished ---------- */
    function table() {
      const deepest = Math.max(...SET.flatMap(([k]) => D.final[k])), cell = (k, v, text, big) => [h('b', {}, text), big, h('i', { class: 'bar ' + k, style: `width:${(v / BOTTOM) * 100}%` })];
      grid.replaceChildren(h('table', {},
        h('caption', {}, `Final depth at 300 s, in ${UNIT[unit].short}`),
        h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'Design'), ...[1, 2, 3, 4, 5].map((n) => h('th', { scope: 'col' }, 'Trial ' + n)), h('th', { scope: 'col', class: 'm' }, 'Mean ± SD'))),
        h('tbody', {}, ...SET.map(([k, n, a]) => h('tr', { class: only && only !== k ? 'off' : '' },
          h('th', { scope: 'row' }, h('div', {}, h('i', { class: 'key ' + k }), h('span', {}, n, h('small', {}, a)))),
          ...D.final[k].map((v, i) => h('td', {}, ...cell(k, v, lab('final', k, i), v === deepest ? h('small', {}, 'deepest') : null))),
          h('td', { class: 'm' }, ...cell(k, D.avg[k][0], lab('avg', k, 0), h('small', {}, '± ' + lab('avg', k, 1)))))))));
    }

    which.pick(null); units.pick('bl');
    new ResizeObserver(() => { if (Math.abs(plot.clientWidth - W) > 1) draw(); }).observe(plot);

    /* the curves are drawn in once, left to right, the way the runs happened */
    if (!shown) new IntersectionObserver((es, io) => {
      if (!es.some((e) => e.isIntersecting)) return;
      io.disconnect();
      const t0 = performance.now(), step = (t) => {
        const k = clamp((t - t0) / 1500), e = 1 - (1 - k) ** 2;
        svg.wipe.setAttribute('width', M.l + e * (W - M.l));
        if (k < 1) return requestAnimationFrame(step);
        shown = true; draw();
      };
      requestAnimationFrame(step);
    }, { threshold: 0.25 }).observe(plot);
  };
})();

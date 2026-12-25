/* 3-axis milling simulation.
   1. PROGRAM is the G-code text. A few loops write out the repeated passes, the way a CAM post does,
      but what the viewer reads is exactly the text that the interpreter below runs.
   2. compile() parses that text into timed moves (and checks every arc).
   3. makeStock() is a heightfield: each move removes the swept volume of the cutter from it.
   4. build() draws the machine, plays the moves and fills the panel.
   Everything is modeled in millimeters in the work frame G54 (Z up) and scaled once at the end. */
(() => {
  const STOCK = { x: 60, y: 50, top: 1, bottom: -31, cell: 1 / 3 };
  const TOOLS = {
    1: { r: 6, flutes: 3, ball: false, flute: 24, stick: 32, name: '12 mm flat end mill' },
    2: { r: 3, flutes: 3, ball: false, flute: 16, stick: 28, name: '6 mm flat end mill' },
    3: { r: 3, flutes: 2, ball: true, flute: 12, stick: 28, name: '6 mm ball end mill' },
  };
  const HOLDER = 37;                      // gauge line to nut face
  for (const t of Object.values(TOOLS)) t.len = HOLDER + t.stick;
  const HOME = 116;                       // spindle gauge line above G54 zero when Z is home
  const RAPID = 15000;                    // mm/min, typical for a small machining center
  const RACK = { x: -106, z: 22, y: { 1: -56, 2: 0, 3: 56 }, clear: 27 };

  /* ---------- the part program ---------- */
  const PROGRAM = (() => {
    const L = [], g = (...s) => L.push(...s);
    const n = (v) => { v = +v.toFixed(3) || 0; return Number.isInteger(v) ? v + '.' : String(v); };
    const w = (o) => Object.entries(o).map(([k, v]) => k + n(v)).join(' ');
    const rapid = (o) => g('G0 ' + w(o)), feed = (o, f) => g('G1 ' + w(o) + (f ? ' F' + f : ''));
    const cw = (o, f) => g('G2 ' + w(o) + (f ? ' F' + f : '')), ccw = (o, f) => g('G3 ' + w(o) + (f ? ' F' + f : ''));
    const tool = (t, s, note) => g('', `T${t} M6 (${note})`, `S${s} M3`);
    const away = () => g('M5', 'G53 G0 Z0.');

    g('%', 'O0017 (bearing flange, op 1 of 2)', '(stock 6061-T6, 120 x 100 x 32)', '(work zero: bore center, finished top)',
      'G21 G17 G90 G94 G40 G49 G80', 'G54', 'G53 G0 Z0.');

    /* T1: about 360 m/min and 0.06 mm per tooth */
    tool(1, 9500, '12 mm flat, 3 flute carbide');
    g('', '(Face the top)');
    g('G0 X-68. Y-45.', 'G43 H1 Z15.', 'G0 Z0.');
    for (let i = 0; i < 11; i++) {
      const y = -45 + 9 * i, x = i % 2 ? -68 : 68;
      if (i) feed({ Y: y });
      feed({ X: x }, i ? 0 : 1700);
    }
    rapid({ Z: 15 });

    g('', '(Step down around the boss)');
    rapid({ X: -54.2, Y: -60 }); rapid({ Z: -5 });
    feed({ Y: 58 }, 1700); feed({ X: -68 }); feed({ Y: 45.8 });       // first loop runs off each corner
    feed({ X: 68 }); feed({ Y: 58 }); feed({ X: 54.2 });
    feed({ Y: -58 }); feed({ X: 68 }); feed({ Y: -45.8 }); feed({ X: -54.2 });
    for (const [x, y] of [[43.2, 37], [32, 29]]) { feed({ X: -x, Y: -y }); feed({ Y: y }); feed({ X: x }); feed({ Y: -y }); feed({ X: -x }); }
    feed({ X: -29, Y: 0 }); cw({ X: -29, Y: 0, I: 29, J: 0 });
    rapid({ Z: 15 });

    g('', '(Bearing seat 35 mm, bore 25 mm)');
    rapid({ X: 4.5, Y: 0 }); rapid({ Z: 2 }); feed({ Z: 0.2 }, 800);
    let z = 0.2;
    const helix = (to, turns) => { const dz = (to - z) / turns; for (let i = 1; i <= turns; i++) ccw({ X: 4.5, Y: 0, Z: z + dz * i, I: -4.5, J: 0 }, i > 1 ? 0 : 800); z = to; };
    for (const to of [-3.4, -6.7, -10]) {
      helix(to, 2);
      feed({ X: 11.3 }, 1500); ccw({ X: 11.3, Y: 0, I: -11.3, J: 0 });
      if (to === -10) { feed({ X: 11.5 }, 900); ccw({ X: 11.5, Y: 0, I: -11.5, J: 0 }); }
      feed({ X: 4.5 }, 1500);
    }
    for (const to of [-14.5, -19]) { helix(to, 3); feed({ X: 6.3 }, 1200); ccw({ X: 6.3, Y: 0, I: -6.3, J: 0 }); if (to > -19) feed({ X: 4.5 }); }
    feed({ X: 6.5 }, 900); ccw({ X: 6.5, Y: 0, I: -6.5, J: 0 }); feed({ X: 4 });
    rapid({ Z: 15 });

    /* Open pockets between the ribs. The ribs run from the bore to the bolts at 40, 30 (a 3-4-5 triangle);
       D = tool center to rib centerline, A = tool center radius round a bolt pad, R = radius round the boss. */
    const SECT = [
      { p1: [40, 30], n1: [0, -1], p2: [40, -30], n2: [0, 1], out: [28, 0] },
      { p1: [40, -30], n1: [-1, 0], p2: [-40, -30], n2: [1, 0], out: [0, -28] },
      { p1: [-40, -30], n1: [0, 1], p2: [-40, 30], n2: [0, -1], out: [-28, 0] },
      { p1: [-40, 30], n1: [1, 0], p2: [40, 30], n2: [-1, 0], out: [0, 28] },
    ];
    const rib = (s, D, a) => { // points at distance a along each rib, offset D into the pocket
      const [ux, uy] = s.p1.map((v) => v / 50), [vx, vy] = s.p2.map((v) => v / 50);
      return [[ux * a + uy * D, uy * a - ux * D], [vx * a - vy * D, vy * a + vx * D]];
    };
    const XY = ([x, y]) => ({ X: x, Y: y });
    const arcTo = (f, to, from, c, extra) => f({ ...XY(to), ...extra, I: c[0] - from[0], J: c[1] - from[1] });
    const pocketWall = (s, zz, D, A, R, f) => {
      const a = [s.p1[0] + s.n1[0] * A, s.p1[1] + s.n1[1] * A], b = [s.p2[0] + s.n2[0] * A, s.p2[1] + s.n2[1] * A];
      let [b1, b2] = rib(s, D, 50 - Math.sqrt(A * A - D * D)); const [c1, c2] = rib(s, D, Math.sqrt(R * R - D * D));
      rapid(XY([a[0] + s.out[0], a[1] + s.out[1]])); rapid({ Z: zz });
      /* where the offset rib reaches the straight side before it reaches the pad radius there is no pad arc */
      const straight = (b1[0] - a[0]) * s.out[0] + (b1[1] - a[1]) * s.out[1] > 0;
      if (straight) {
        const u = s.p1.map((v) => v / 50), dot = (p, q) => p[0] * q[0] + p[1] * q[1];
        [b1, b2] = rib(s, D, (A + dot(s.p1, s.n1) - D * dot([u[1], -u[0]], s.n1)) / dot(u, s.n1));
        feed(XY(b1), f); feed(XY(c1)); arcTo(cw, c2, c1, [0, 0]); feed(XY(b2));
      } else { feed(XY(a), f); arcTo(cw, b1, a, s.p1); feed(XY(c1)); arcTo(cw, c2, c1, [0, 0]); feed(XY(b2)); arcTo(cw, b, b2, s.p2); }
      feed(XY([b[0] + s.out[0], b[1] + s.out[1]]));
    };
    g('', '(Rough the pockets between the ribs)');
    SECT.forEach((s, k) => {
      const sg = k < 2 ? 1 : -1;
      const mid = k % 2 === 0 ? [[68, 4], [40, 4], [40, -4], [68, -4]] : [[17, -58], [17, -42], [-17, -42], [-17, -58]];
      for (const zz of [-7.5, -10]) {
        rapid(XY(mid[0].map((v) => v * sg))); rapid({ Z: zz });
        mid.slice(1).forEach((p, i) => feed(XY(p.map((v) => v * sg)), i ? 0 : 1700));
        pocketWall(s, zz, 10.3, 16.3, 34.3);
      }
      rapid({ Z: 15 });
    });

    g('', '(Outside profile, 108 x 88, R14)');
    const profile = (zz, o, f) => {
      const x = 54 + o, y = 44 + o, r = 14 + o;
      rapid({ X: x + 8, Y: 8 }); rapid({ Z: zz });
      ccw({ X: x, Y: 0, I: 0, J: -8 }, f);
      feed({ Y: -30 }); cw({ X: 40, Y: -y, I: -r, J: 0 });
      feed({ X: -40 }); cw({ X: -x, Y: -30, I: 0, J: r });
      feed({ Y: 30 }); cw({ X: -40, Y: y, I: r, J: 0 });
      feed({ X: 40 }); cw({ X: x, Y: 30, I: 0, J: -r });
      feed({ Y: 0 }); ccw({ X: x + 8, Y: -8, I: 8, J: 0 });
    };
    const nip = (zz) => [[1, 1], [1, -1], [-1, -1], [-1, 1]].forEach(([a, b]) => { // stock corners the profile pass cannot reach
      const p = [[a * 74, b * 34.9], [a * 44.9, b * 64]]; if (a * b < 0) p.reverse();
      rapid(XY(p[0])); rapid({ Z: zz }); feed(XY(p[1]), 1700); rapid({ Z: 15 });
    });
    for (const zz of [-9.5, -14, -18]) { nip(zz); profile(zz, 6.3, 1700); }
    g('(finish pass)');
    profile(-18, 6, 1200);
    rapid({ Z: 15 });
    away();

    /* T2: about 225 m/min and 0.04 mm per tooth */
    tool(2, 12000, '6 mm flat, 3 flute carbide');
    g('', '(Finish the ribs and pads)');
    g('G0 X68. Y17.', 'G43 H2 Z15.');
    SECT.forEach((s) => { pocketWall(s, -7.5, 8.4, 14.4, 26.9, 1400); // first level stays off the ribs, so the ball can blend the corners
      pocketWall(s, -10, 7, 13, 31); rapid({ Z: 15 }); });

    g('', '(Four holes for M8 on a 100 mm circle)');
    for (const [x, y] of [[40, 30], [40, -30], [-40, -30], [-40, 30]]) {
      rapid({ X: x + 4.5, Y: y }); rapid({ Z: -4 });
      ccw({ X: x + 4.5, Y: y, Z: -6, I: -4.5, J: 0 }, 700); ccw({ X: x + 4.5, Y: y, I: -4.5, J: 0 });
      feed({ X: x + 1.5 });
      for (let d = -7; d >= -19; d--) ccw({ X: x + 1.5, Y: y, Z: d, I: -1.5, J: 0 });
      ccw({ X: x + 1.5, Y: y, I: -1.5, J: 0 }); feed({ X: x });
      rapid({ Z: 2 });
    }
    rapid({ Z: 15 });
    away();

    /* T3: contour passes with the ball center held one tool radius off the surface */
    tool(3, 12000, '6 mm ball, 2 flute carbide');
    const rad = (d) => (d * Math.PI) / 180;
    g('', '(Round the boss edge, R2)');
    g('G0 X22. Y0.', 'G43 H3 Z15.', 'G0 Z2.');
    for (let a = 9; a <= 90; a += 9) { // ball center on an R5 arc about r 21, Z-2
      const r = 21 + 5 * Math.sin(rad(a));
      feed({ X: r, Z: -5 + 5 * Math.cos(rad(a)) }, a > 9 ? 0 : 1200); cw({ X: r, Y: 0, I: -r, J: 0 });
    }
    rapid({ Z: 15 });
    g('', '(Lead-in for the bearing, R1)');
    rapid({ X: 17, Y: 0 }); rapid({ Z: 2 });
    for (let a = 15; a <= 90; a += 15) { // ball center on an R4 arc about r 18.5, Z-1
      const r = 18.5 - 4 * Math.sin(rad(a));
      feed({ X: r, Z: -4 + 4 * Math.cos(rad(a)) }, a > 15 ? 0 : 1200); ccw({ X: r, Y: 0, I: -r, J: 0 });
    }
    feed({ X: 12 }); rapid({ Z: 15 });
    g('', '(Blend the boss into the floor, R5)');
    SECT.forEach((s) => {
      for (let i = 0; i <= 8; i++) { // ball center on an R2 arc about r 28, Z-5, held 0.03 off the walls
        const R = 28.03 - 2 * Math.cos(rad(i * 11.25)), zz = -8 - 2 * Math.sin(rad(i * 11.25));
        const [c1, c2] = rib(s, 7.03, Math.sqrt(R * R - 7.03 ** 2)), [from, to] = i % 2 ? [c2, c1] : [c1, c2];
        if (!i) { rapid(XY(from)); rapid({ Z: -4 }); }
        feed({ ...XY(from), Z: zz }, i ? 0 : 1200);
        arcTo(i % 2 ? ccw : cw, to, from, [0, 0]);
      }
      rapid({ Z: 15 });
    });
    away();
    g('', '(Bring the part forward)', 'G0 X0. Y60.', 'M30', '%');
    return L.join('\n');
  })();

  /* ---------- interpreter: text to timed moves ---------- */
  const compile = (text) => {
    const lines = text.split('\n'), moves = [], ops = [];
    let x = 0, y = 60, T = 0, next = 0, S = 0, F = 0, G = 0, spin = false, t = 0;
    let z = HOME;                                             // spindle empty: Z is the gauge line itself
    const len = () => (T ? TOOLS[T].len : 0);
    const push = (m) => { Object.assign(m, { t0: t, t1: t + m.dur, tool: m.tool ?? T, S: spin ? S : 0, op: ops.length - 1 }); t = m.t1; moves.push(m); };
    lines.forEach((raw, line) => {
      if (/^\([A-Z]/.test(raw)) ops.push({ name: raw.slice(1, -1), t, line });
      const words = {}, codes = [];
      for (const [, k, v] of raw.replace(/\(.*?\)/g, '').matchAll(/([A-Z])([-+]?\d*\.?\d*)/g)) {
        if (k === 'G' || k === 'M') codes.push(k + +v); else words[k] = +v;
      }
      if (raw[0] === 'O' || raw === '%') return;
      if ('S' in words) S = words.S;
      if ('F' in words) F = words.F;
      if ('T' in words) next = words.T;
      let machine = false;
      for (const c of codes) {
        if (c[0] === 'G' && +c.slice(1) <= 3) G = +c.slice(1);
        else if (c === 'G53') machine = true;
        else if (c === 'M3') { spin = true; push({ kind: 'wait', line, x0: x, y0: y, z0: z, dur: 0.8 }); }
        else if (c === 'M5') { spin = false; }
        else if (c === 'M6') {
          /* pick and place at the rack: poses of the spindle gauge line, and what it is holding */
          const kf = [{ p: [x, y, HOME], hold: T }], R = RACK, go = (p, hold, wait = 0) => { const a = kf[kf.length - 1].p; kf.push({ p, hold, d: (Math.hypot(p[0] - a[0], p[1] - a[1], p[2] - a[2]) / RAPID) * 60 + 0.12 + wait }); };
          if (T) { const Y = R.y[T]; go([R.x + R.clear, Y, HOME], T); go([R.x + R.clear, Y, R.z], T); go([R.x, Y, R.z], T, 0.2); go([R.x, Y, R.z + 0.01], 0, 0.3); go([R.x, Y, R.z + 60], 0); }
          const Y = R.y[next];
          if (!T) go([R.x, Y, HOME], 0); else go([R.x, Y, R.z + 60], 0);
          go([R.x, Y, R.z], 0); go([R.x, Y, R.z - 0.01], next, 0.4); go([R.x + R.clear, Y, R.z], next); go([R.x + R.clear, Y, HOME], next);
          push({ kind: 'tool', line, kf, dur: kf.reduce((s, k) => s + (k.d || 0), 0), tool: next, from: T });
          T = next; [x, y] = [R.x + R.clear, Y]; z = HOME - len();
        }
      }
      if (!('X' in words || 'Y' in words || 'Z' in words)) return;
      const X = words.X ?? x, Y = words.Y ?? y, Z = machine ? HOME + words.Z - len() : words.Z ?? z;
      const m = { line, x0: x, y0: y, z0: z, x1: X, y1: Y, z1: Z, F: G ? F : RAPID };
      if (G < 2) { m.kind = G ? 'feed' : 'rapid'; m.L = Math.hypot(X - x, Y - y, Z - z); }
      else {
        const cx = x + (words.I || 0), cy = y + (words.J || 0), R = Math.hypot(x - cx, y - cy);
        if (Math.abs(R - Math.hypot(X - cx, Y - cy)) > 0.003) throw new Error('Arc radius mismatch on line ' + (line + 1) + ': ' + raw);
        const a0 = Math.atan2(y - cy, x - cx); let da = Math.atan2(Y - cy, X - cx) - a0;
        if (G === 2) { while (da > -1e-6) da -= 2 * Math.PI; } else while (da < 1e-6) da += 2 * Math.PI;
        Object.assign(m, { kind: 'arc', cx, cy, R, a0, da, L: Math.hypot(R * da, Z - z) });
      }
      if (G && !(F > 0 && spin)) throw new Error('Feed move without feed or spindle on line ' + (line + 1));
      m.dur = (m.L / m.F) * 60;
      if (m.L > 1e-6) push(m);
      x = X; y = Y; z = Z;
    });
    ops.forEach((o, i) => { o.end = ops[i + 1]?.t ?? t; });
    return { lines, moves, ops, total: t };
  };
  const at = (m, k) => (m.kind === 'arc'
    ? [m.cx + m.R * Math.cos(m.a0 + m.da * k), m.cy + m.R * Math.sin(m.a0 + m.da * k), m.z0 + (m.z1 - m.z0) * k]
    : m.x1 == null ? [m.x0, m.y0, m.z0] : [m.x0 + (m.x1 - m.x0) * k, m.y0 + (m.y1 - m.y0) * k, m.z0 + (m.z1 - m.z0) * k]);

  /* ---------- stock heightfield ----------
     h: height. a: per node [wall or surface normal x, y, tool-mark phase, tag]. Open floors keep
     a slight tilt in place of the normal, so each pass has its own sheen. tag packs a state
     (0 raw, 1 flat cutter, 2 ball) with a small x, y shift in cells: nodes within about one cell of a cut wall are
     slid exactly onto it, so walls are vertical and follow the true curve instead of stair-stepping along the grid. */
  const makeStock = () => {
    const c = STOCK.cell, NEAR = 1.42, W = Math.round((2 * STOCK.x) / c) + 1, H = Math.round((2 * STOCK.y) / c) + 1, TOP = STOCK.top;
    const h = new Float32Array(W * H), a = new Float32Array(W * H * 4), pass = new Uint8Array(W * H); let passNo = 0; // pass: which continuous cut last made a wall at a node
    const s = { c, W, H, h, a, volume: 0, box: [0, 0, W - 1, H - 1] };
    s.reset = () => { h.fill(TOP); a.fill(0); for (let i = 3; i < a.length; i += 4) a[i] = tag(0, 0, 0); s.volume = 0; passNo = 0; pass.fill(0); s.box = [0, 0, W - 1, H - 1]; };
    s.save = () => ({ h: h.slice(), a: a.slice(), pass: pass.slice(), passNo, volume: s.volume });
    s.load = (q) => { h.set(q.h); a.set(q.a); pass.set(q.pass); passNo = q.passNo; s.volume = q.volume; s.box = [0, 0, W - 1, H - 1]; };
    s.at = (x, y) => (Math.abs(x) > STOCK.x || Math.abs(y) > STOCK.y ? -Infinity : h[Math.round((y + STOCK.y) / c) * W + Math.round((x + STOCK.x) / c)]);

    let r, ball, removed;
    const pack = (v) => Math.round((LG.clamp(v, -2, 2) + 2) * 63.75);
    const tag = (state, dx, dy) => state * 65536 + pack(dx) * 256 + pack(dy);
    const NIL = tag(0, 0, 0);
    /* shift of e cells along the wall normal; where a wall from an earlier pass crosses at an angle, aim for the corner of both */
    const onWall = (i, state, nx, ny, e) => {
      let dx = nx * e, dy = ny * e;
      const again = pass[i] === passNo; pass[i] = passNo;
      const q = again ? NIL : a[i * 4 + 3] % 65536, ox = Math.floor(q / 256) / 63.75 - 2, oy = (q % 256) / 63.75 - 2, ol = Math.hypot(ox, oy);
      if (ol > 0.03) {
        const ux = ox / ol, uy = oy / ol, det = ux * ny - uy * nx;
        if (Math.abs(det) > 0.7) { dx = (ol * ny - uy * e) / det; dy = (ux * e - ol * nx) / det; }
      }
      return tag(state, dx, dy);
    };
    /* a cut arrives in pieces: how close (in cells) this same pass already put a wall to the node, or NaN */
    const held = (i) => {
      const q = a[i * 4 + 3] % 65536;
      return pass[i] === passNo && Math.hypot(a[i * 4], a[i * 4 + 1]) > 0.5 ? Math.hypot(Math.floor(q / 256) / 63.75 - 2, (q % 256) / 63.75 - 2) : NaN;
    };
    /* one node: d = distance to the tool centerline, (nx, ny) = unit vector towards it, z = tool tip, ph = tool-mark phase, (gx, gy) = its direction */
    const cut = (i, d, nx, ny, z, ph, gx, gy) => {
      const e = (d - r) / c, j = i * 4;
      /* a ball sunk to its equator in a milled face leaves a sharp rim as well: slide the nearest nodes onto it */
      if (ball && e < NEAR && e > -NEAR && h[i] >= z + r - 0.01 && Math.floor(a[j + 3] / 65536) === 1 && (a[j + 3] % 65536 === NIL || Math.abs(e) < held(i))) {
        a[j] = nx; a[j + 1] = ny; a[j + 3] = tag(1, nx * e, ny * e); pass[i] = passNo;
        if (e < 0) d = r;
      }
      if (ball ? d > r + 0.01 : e >= 0) { // outside the cutter: just note the wall, if this pass makes one
        if (!ball && e < NEAR && h[i] - z > 0.05 && a[j + 3] < 131072 && !(e >= held(i))) { a[j] = nx; a[j + 1] = ny; a[j + 3] = onWall(i, Math.floor(a[j + 3] / 65536), nx, ny, e); }
        return;
      }
      const old = h[i];
      const to = ball ? z + r - Math.sqrt(Math.max(0, r * r - d * d)) : z;
      if (to > old + 1e-4) return;
      if (!ball && e > -NEAR && old - to < 1e-4 && (Math.hypot(a[j], a[j + 1]) < 0.5 || e >= -held(i))) return; // floor already at this level: no nearer wall here
      removed += old - to;
      h[i] = to;
      if (ball) { a[j] = (nx * d) / r; a[j + 1] = (ny * d) / r; a[j + 3] = 131072 + (a[j + 3] % 65536); }
      else if (e > -NEAR) { a[j] = nx; a[j + 1] = ny; a[j + 3] = onWall(i, 1, nx, ny, e); }
      else { a[j] = gx * 0.06; a[j + 1] = gy * 0.06; a[j + 3] = tag(1, 0, 0); }
      a[j + 2] = ph;
    };
    /* node position; the ball cutter needs it where the vertex really is, after its shift onto a wall */
    const P = [0, 0];
    const at2 = (i, j) => {
      P[0] = i * c - STOCK.x; P[1] = j * c - STOCK.y;
      const q = ball ? a[(j * W + i) * 4 + 3] % 65536 : NIL;
      if (q !== NIL) { P[0] += (Math.floor(q / 256) / 63.75 - 2) * c; P[1] += ((q % 256) / 63.75 - 2) * c; }
    };
    const range = (x0, x1, y0, y1) => {
      const m = r + 1.6 * c;
      const i0 = Math.max(0, Math.ceil((x0 - m + STOCK.x) / c)), i1 = Math.min(W - 1, Math.floor((x1 + m + STOCK.x) / c));
      const j0 = Math.max(0, Math.ceil((y0 - m + STOCK.y) / c)), j1 = Math.min(H - 1, Math.floor((y1 + m + STOCK.y) / c));
      if (i0 > i1 || j0 > j1) return null;
      const b = s.box;
      s.box = b ? [Math.min(b[0], i0), Math.min(b[1], j0), Math.max(b[2], i1), Math.max(b[3], j1)] : [i0, j0, i1, j1];
      return [i0, j0, i1, j1];
    };
    const line = (x0, y0, x1, y1, z, s0) => {
      const q = range(Math.min(x0, x1), Math.max(x0, x1), Math.min(y0, y1), Math.max(y0, y1));
      if (!q) return;
      const L = Math.hypot(x1 - x0, y1 - y0), ux = L ? (x1 - x0) / L : 1, uy = L ? (y1 - y0) / L : 0, m2 = (r + 1.6 * c) ** 2;
      for (let j = q[1]; j <= q[3]; j++) for (let i = q[0]; i <= q[2]; i++) {
        at2(i, j); const px = P[0] - x0, py = P[1] - y0, al = px * ux + py * uy, k = al < 0 ? 0 : al > L ? L : al;
        const dx = ux * k - px, dy = uy * k - py, d2 = dx * dx + dy * dy;
        if (d2 > m2) continue;
        const d = Math.sqrt(d2) || 1e-6, off = px * uy - py * ux;
        const w = Math.sqrt(Math.max(0, r * r - off * off));
        cut(j * W + i, d, dx / d, dy / d, z, s0 + al + w, (w * ux - off * uy) / r, (w * uy + off * ux) / r);
      }
    };
    const arc = (m, k0, k1, z, s0) => {
      const a0 = m.a0 + m.da * k0, da = m.da * (k1 - k0), [x0, y0] = at(m, k0), [x1, y1] = at(m, k1), [xm, ym] = at(m, (k0 + k1) / 2);
      const bulge = m.R * (1 - Math.cos(da / 2));
      const q = range(Math.min(x0, x1, xm) - bulge, Math.max(x0, x1, xm) + bulge, Math.min(y0, y1, ym) - bulge, Math.max(y0, y1, ym) + bulge);
      if (!q) return;
      const sg = Math.sign(da), span = Math.abs(da), lim = r + 1.6 * c, TAU = Math.PI * 2;
      for (let j = q[1]; j <= q[3]; j++) for (let i = q[0]; i <= q[2]; i++) {
        at2(i, j); const px = P[0], py = P[1], rx = px - m.cx, ry = py - m.cy, rr = Math.hypot(rx, ry) || 1e-6;
        if (Math.abs(rr - m.R) > lim) continue;
        let th = (Math.atan2(ry, rx) - a0) * sg; th -= Math.floor(th / TAU) * TAU;
        let dx, dy;
        if (th <= span) { const f = m.R / rr - 1; dx = rx * f; dy = ry * f; }
        else { if (th - span < TAU - th) { dx = x1 - px; dy = y1 - py; } else { dx = x0 - px; dy = y0 - py; th -= TAU; } }
        const d = Math.hypot(dx, dy) || 1e-6;
        if (d > lim) continue;
        const off = rr - m.R, w = Math.sqrt(Math.max(0, r * r - off * off)), ex = rx / rr, ey = ry / rr;
        cut(j * W + i, d, dx / d, dy / d, z, s0 + th * m.R + w, (-w * ey * sg - off * ex) / r, (w * ex * sg - off * ey) / r);
      }
    };
    /* remove what the cutter sweeps between fractions k0 and k1 of a move; returns mm3 */
    s.sweep = (m, k0, k1) => {
      if (m.kind === 'rapid' && k0 === 0 && k1 > 0) passNo = (passNo + 1) % 256;
      if ((m.kind !== 'feed' && m.kind !== 'arc') || k1 <= k0) return 0;
      ({ r, ball } = TOOLS[m.tool]); removed = 0;
      const dz = Math.abs(m.z1 - m.z0) * (k1 - k0), turn = m.kind === 'arc' ? Math.abs(m.da) * (k1 - k0) : 0;
      const N = Math.max(1, Math.ceil(dz / (ball ? 0.03 : 0.08)), Math.ceil(turn / 0.6));
      for (let i = 0; i < N; i++) {
        const a = k0 + ((k1 - k0) * i) / N, b = k0 + ((k1 - k0) * (i + 1)) / N, p = at(m, a), q = at(m, b), s0 = m.L * a;
        if (m.kind === 'arc') arc(m, a, b, Math.min(p[2], q[2]), s0); else line(p[0], p[1], q[0], q[1], Math.min(p[2], q[2]), s0);
      }
      s.volume += removed * c * c;
      return removed * c * c;
    };
    s.reset();
    return s;
  };

  /* ---------- stock surface: a static grid displaced and shaded from the two textures ---------- */
  const makeStockMesh = (T, S) => {
    const { W, H, c } = S, bx = STOCK.x, by = STOCK.y;
    const pos = [], idx = [];
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) pos.push(i * c - bx, j * c - by, 0);
    for (let j = 0; j < H - 1; j++) for (let i = 0; i < W - 1; i++) {
      const p = j * W + i, q = p + 1, u = p + W, v = u + 1;
      if ((i + j) & 1) idx.push(p, q, u, q, v, u); else idx.push(p, q, v, p, v, u); // alternate diagonals
    }
    const skirt = (n, f) => { const b = pos.length / 3; for (let i = 0; i < n; i++) { const [x, y] = f(i); pos.push(x, y, 1, x, y, 2); if (i) { const k = b + 2 * i; idx.push(k - 2, k - 1, k, k, k - 1, k + 1); } } };
    skirt(W, (i) => [i * c - bx, -by]); skirt(H, (j) => [bx, j * c - by]);
    skirt(W, (i) => [bx - i * c, by]); skirt(H, (j) => [-bx, by - j * c]);
    const geo = new T.BufferGeometry();
    geo.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
    geo.setIndex(new T.Uint32BufferAttribute(idx, 1));
    geo.boundingSphere = new T.Sphere(new T.Vector3(0, 0, -15), 82);
    geo.boundingBox = new T.Box3(new T.Vector3(-bx, -by, STOCK.bottom), new T.Vector3(bx, by, STOCK.top));

    const tex = (data, fmt, int) => { const t = new T.DataTexture(data, W, H, fmt, T.FloatType); t.internalFormat = int; t.needsUpdate = true; return t; };
    const uH = { value: tex(S.h, T.RedFormat, 'R32F') }, uA = { value: tex(S.a, T.RGBAFormat, 'RGBA32F') };

    const head = `uniform highp sampler2D uH, uA;\n#define ORG vec2(${(-bx).toFixed(1)}, ${(-by).toFixed(1)})\n#define CELL ${c.toFixed(8)}\n#define GRID ivec2(${W}, ${H})\n
      float hAt(vec2 p) { return texelFetch(uH, clamp(ivec2(floor((p - ORG) / CELL + 0.5)), ivec2(0), GRID - 1), 0).r; }\n`;
    const vert = (sh, varying) => {
      sh.uniforms.uH = uH; sh.uniforms.uA = uA;
      sh.vertexShader = head + (varying ? 'varying vec3 vO; varying float vK; varying vec4 vA;\n' : '') + sh.vertexShader
        .replace('#include <beginnormal_vertex>', `
          vec2 wall = texelFetch(uA, ivec2(floor((position.xy - ORG) / CELL + 0.5)), 0).xy;
          vec3 objectNormal = length(wall) > 0.5 ? normalize(vec3(wall, 0.5)) : vec3(0.0, 0.0, 1.0); // only for the shadow offset`)
        .replace('#include <begin_vertex>', `
          vec3 transformed = vec3(position.xy, position.z > 1.5 ? ${STOCK.bottom.toFixed(1)} : hAt(position.xy));
          vec4 tag = texelFetch(uA, ivec2(floor((position.xy - ORG) / CELL + 0.5)), 0);
          float state = floor(tag.w / 65536.0), code = tag.w - state * 65536.0;
          vec2 off = vec2(floor(code / 256.0), mod(code, 256.0)) / 63.75 - 2.0;
          transformed.xy += off * step(vec2(0.012), abs(off)) * CELL * vec2(lessThan(abs(position.xy), -ORG - 0.01)); // block edges stay straight
        ` + (varying ? 'vO = transformed; vK = position.z; vA = vec4(tag.xyz, state);' : ''));
    };
    const surface = () => { // shadows come from faces turned away from the light, so lit walls never shade themselves
      const m = new T.MeshStandardMaterial({ color: 0xffffff, metalness: 0.95, roughness: 0.4 });
      m.customProgramCacheKey = () => 'cnc-stock';
      m.onBeforeCompile = (sh) => {
        vert(sh, true);
        sh.fragmentShader = head + `uniform mat3 normalMatrix; varying vec3 vO; varying float vK; varying vec4 vA;
          float hash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5); }
          float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
            return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
        ` + sh.fragmentShader
          .replace('#include <map_fragment>', `
            vec3 ng = normalize(cross(dFdx(vO), dFdy(vO))), sN = ng;
            float sRough = 0.58, sAo = 1.0;
            vec3 rawCol = vec3(0.30, 0.305, 0.31), cutCol = vec3(0.64, 0.65, 0.665); // aluminum, bare
            if (vK < 0.5) {
              vec2 nn = vA.xy; float state = vA.w;
              float steep = 1.0 - smoothstep(0.35, 0.62, ng.z), len = length(nn);
              vec3 side = len > 0.05 ? vec3(nn / len * sqrt(max(0.0, 1.0 - ng.z * ng.z)), ng.z) : ng, face = vec3(0.0, 0.0, 1.0);
              if (state > 1.5) { face = vec3(nn, sqrt(max(0.02, 1.0 - dot(nn, nn)))); sRough = 0.27; diffuseColor.rgb = cutCol; }
              else if (state > 0.5) {
                /* feed marks: arcs left by the trailing edge of the cutter, faded out before they alias */
                vec2 px = dFdx(vO.xy), py = dFdy(vO.xy); float gx = dFdx(vA.z), gy = dFdy(vA.z), det = px.x * py.y - px.y * py.x;
                vec2 gr = abs(det) > 1e-9 ? vec2(gx * py.y - gy * px.y, gy * px.x - gx * py.x) / det : vec2(0.0);
                float ok = step(length(gr), 1.6), amp = 0.045 * (1.0 - smoothstep(0.12, 0.34, max(length(px), length(py))));
                face = normalize(vec3(nn * 0.06 / max(len, 0.004) + gr * ok * cos(vA.z * 6.2832) * amp, 1.0));
                sRough = 0.22; diffuseColor.rgb = cutCol * 0.86;
              } else {
                float k = noise(vO.xy * vec2(0.35, 5.0)) - 0.5, k2 = noise(vO.xy * vec2(0.5, 5.0) + 31.0) - 0.5;
                face = normalize(vec3(k2 * 0.05, k * 0.22, 1.0)); sRough = 0.6; diffuseColor.rgb = rawCol * (0.92 + 0.2 * k);
              }
              sN = state > 1.5 ? normalize(face) : normalize(mix(face, side, steep));
              if (steep > 0.5) { diffuseColor.rgb = cutCol * 0.96; sRough = 0.33; }
              vec2 o = vO.xy + sN.xy * 0.9; float occ = 0.0;
              for (int i = 0; i < 8; i++) {
                float t = float(i) * 0.7854 + 0.4; vec2 dir = vec2(cos(t), sin(t));
                occ += clamp((hAt(o + dir * 2.6) - vO.z) / 4.0, 0.0, 1.0) + clamp((hAt(o + dir * 7.5) - vO.z) / 10.0, 0.0, 1.0);
              }
              sAo = 1.0 - 1.1 * occ / 16.0;
            } else {
              float u = abs(ng.x) > 0.5 ? vO.y : vO.x, k = noise(vec2(u * 0.05, vO.z * 2.2)) - 0.5;
              sN = normalize(ng + vec3(0.0, 0.0, k * 0.12)); diffuseColor.rgb = rawCol * (0.94 + 0.12 * k);
            }`)
          .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = sRough;')
          .replace('#include <normal_fragment_begin>', 'vec3 normal = normalize(normalMatrix * sN), nonPerturbedNormal = vec3(0.0, 0.0, 1.0);')
          .replace('#include <normal_fragment_maps>', '')
          .replace('#include <aomap_fragment>', 'reflectedLight.indirectDiffuse *= sAo; reflectedLight.indirectSpecular *= sAo; reflectedLight.directSpecular *= mix(1.0, sAo, 0.5);');
      };
      m.clone = surface;       // the hover highlight clones materials: keep the shader when it does
      return m;
    };
    const mesh = new T.Mesh(geo, surface());
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.customDepthMaterial = new T.MeshDepthMaterial({ depthPacking: T.RGBADepthPacking });
    mesh.customDepthMaterial.onBeforeCompile = (sh) => vert(sh, false);
    /* hover test against the block's box instead of a quarter of a million triangles */
    const inv = new T.Matrix4(), ray = new T.Ray(), hit = new T.Vector3();
    mesh.raycast = (rc, out) => {
      inv.copy(mesh.matrixWorld).invert(); ray.copy(rc.ray).applyMatrix4(inv);
      if (!ray.intersectBox(geo.boundingBox, hit)) return;
      const point = hit.clone().applyMatrix4(mesh.matrixWorld);
      out.push({ distance: rc.ray.origin.distanceTo(point), point, object: mesh });
    };
    /* send only the touched rectangle to the GPU */
    mesh.userData.upload = (renderer) => {
      const b = S.box; if (!b) return;
      const gl = renderer.getContext(), todo = [[uH.value, S.h, gl.RED], [uA.value, S.a, gl.RGBA]];
      for (const [t, data, fmt] of todo) {
        const id = renderer.properties.get(t).__webglTexture;
        if (!id) { t.needsUpdate = true; continue; }
        renderer.state.activeTexture(gl.TEXTURE0); renderer.state.bindTexture(gl.TEXTURE_2D, id);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
        gl.pixelStorei(gl.UNPACK_ROW_LENGTH, W); gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, b[0]); gl.pixelStorei(gl.UNPACK_SKIP_ROWS, b[1]);
        gl.texSubImage2D(gl.TEXTURE_2D, 0, b[0], b[1], b[2] - b[0] + 1, b[3] - b[1] + 1, fmt, gl.FLOAT, data);
        gl.pixelStorei(gl.UNPACK_ROW_LENGTH, 0); gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, 0); gl.pixelStorei(gl.UNPACK_SKIP_ROWS, 0);
      }
      S.box = null;
    };
    return mesh;
  };

  /* ---------- toolpath lines, colored in the shader from the program clock ---------- */
  const makePath = (T, job) => {
    const pos = [], info = [];
    for (const m of job.moves) {
      if (m.x1 == null) continue;
      const N = m.kind === 'arc' ? Math.max(2, Math.ceil(Math.abs(m.da) / 0.09)) : 1;
      for (let i = 0; i < N; i++) for (const k of [i / N, (i + 1) / N]) { pos.push(...at(m, k)); info.push(m.t0 + m.dur * k, m.kind === 'rapid' ? 1 : 0, m.op, m.L * k); }
    }
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
    g.setAttribute('info', new T.Float32BufferAttribute(info, 4));
    const m = new T.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: { uT: { value: 0 }, uOp: { value: 0 }, uAll: { value: 0 } },
      vertexShader: `attribute vec4 info; uniform float uT; varying vec4 vI;
        void main() { vI = info; vec4 e = modelViewMatrix * vec4(position + vec3(0.0, 0.0, 0.1), 1.0); gl_Position = projectionMatrix * e;
          /* path still to come shows through the material it is about to remove */
          float lift = info.x > uT ? 0.5 : 0.012; vec4 n = projectionMatrix * vec4(e.xyz + normalize(-e.xyz) * lift, 1.0);
          gl_Position.z = n.z / n.w * gl_Position.w; }`,
      fragmentShader: `uniform float uT, uOp, uAll; varying vec4 vI;
        void main() { if (uAll < 0.5 && abs(vI.z - uOp) > 0.5) discard;
          bool done = vI.x <= uT, rapid = vI.y > 0.5;
          if (rapid && fract(vI.w / 5.0) > 0.5) discard;
          vec3 c = done && !rapid ? vec3(1.0, 0.102, 0.0137) : vec3(0.88, 0.86, 0.83);
          gl_FragColor = vec4(c, rapid ? (done ? 0.4 : 0.22) : done ? 0.85 : 0.3);
          #include <colorspace_fragment>
        }`,
    });
    const o = new T.LineSegments(g, m);
    o.frustumCulled = false; o.raycast = () => {}; o.renderOrder = 2;
    return o;
  };

  /* ---------- machine parts ---------- */
  /* end mill with helical flutes, tip at z = 0, right-hand cut and right-hand helix */
  const millGeometry = (T, { r, flutes, ball, flute, stick }) => {
    const per = 22, rings = 64, pos = [], idx = [], k = Math.tan((38 * Math.PI) / 180) / r, core = flutes === 2 ? 0.5 : 0.6;
    const prof = (u) => { // radius factor from one cutting edge (u = 0) to the next (u = 1)
      if (u < 0.13) return 1 - u * 0.25;
      if (u < 0.6) { const q = (u - 0.13) / 0.47; return LG.lerp(0.967, core, q * q * (3 - 2 * q)); }
      const q = (u - 0.6) / 0.4; return LG.lerp(core, 1, 1 - Math.sqrt(1 - q ** 2.6));
    };
    const zs = Array.from({ length: rings + 1 }, (_, i) => { const u = i / rings; return ball && u < 0.4 ? r * (1 - Math.cos((u / 0.4) * Math.PI / 2)) : ball ? LG.lerp(r, flute, (u - 0.4) / 0.6) : u * flute; });
    for (let f = 0; f < flutes; f++) {
      const b = pos.length / 3;
      zs.forEach((z, i) => {
        const env = ball && z < r ? Math.sqrt(Math.max(0, r * r - (r - z) ** 2)) : r, fade = LG.smooth((z / flute - 0.8) / 0.2);
        for (let j = 0; j <= per; j++) {
          const u = j / per, R = env * LG.lerp(prof(u), 1, fade), t = ((f + u) * 2 * Math.PI) / flutes + z * k;
          pos.push(R * Math.cos(t), R * Math.sin(t), z);
          if (i && j) { const p = b + i * (per + 1) + j; idx.push(p - per - 2, p - per - 1, p, p - per - 2, p, p - 1); }
        }
      });
      if (!ball) { // end face, dished towards the center
        const o = pos.length / 3; pos.push(0, 0, r * 0.07);
        for (let j = 0; j <= per; j++) { const u = j / per, t = ((f + u) * 2 * Math.PI) / flutes; pos.push(r * prof(u) * Math.cos(t), r * prof(u) * Math.sin(t), 0); if (j) idx.push(o, o + j + 1, o + j); }
      }
    }
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
    return g;
  };

  LG.demo('cnc', {
    camera: { pos: [3.44, 4.04, 8.12], target: [-0.49, -0.43, 0.12], fov: 26, aspect: 1.3 },
    floor: -1.84, floorOpacity: 0.42, shadowSize: 3.4, env: 0.7, maxPolar: Math.PI * 0.47,

    build({ T, root, kit, renderer, key, reduced, stage }) {
      const { mesh, extrude, circle, lathe, cyl, capScrew } = kit;
      const M = new T.Group();                 // millimeters, Z up
      M.rotation.x = -Math.PI / 2; M.scale.setScalar(0.02);
      root.add(M);
      key.position.set(4.5, 8, 3.6); key.shadow.normalBias = 0.01; key.shadow.radius = 4;

      const own = (name, o) => Object.assign(kit.mat(name).clone(), o);
      const cast = own('graphite', { roughness: 0.55, metalness: 0.25 }); cast.color.set(0x6d6c6a);
      const ground = own('steel', { roughness: 0.34 }), table = own('darkSteel', { roughness: 0.48 }), bore = own('darkSteel', { side: T.DoubleSide });
      const paint = own('bone', { roughness: 0.42 }), carbide = own('steel', { roughness: 0.2, side: T.DoubleSide }); carbide.color.set(0xb9bcc0);

      stage.scene.environmentRotation.y = 1.6;  // puts a light panel where the machined floors reflect it
      /* bar of a constant cross-section: along X the shape is drawn in (Y, Z), along Y it is drawn in (X, Z) */
      const V = (x, y, z) => new T.Vector3(x, y, z);
      const poly = (pts) => kit.toShape(pts);
      const alongX = (shape, l, bevel = 0.6) => extrude(shape, l, bevel, 12).applyMatrix4(new T.Matrix4().makeBasis(V(0, 1, 0), V(0, 0, 1), V(1, 0, 0)));
      const alongY = (shape, l, bevel = 0.6) => extrude(shape, l, bevel, 12).applyMatrix4(new T.Matrix4().makeBasis(V(1, 0, 0), V(0, 0, 1), V(0, -1, 0)));
      const plate = (w, d, r = 3) => { const s = new T.Shape(), x = w / 2, y = d / 2; s.moveTo(-x + r, -y); s.lineTo(x - r, -y); s.absarc(x - r, -y + r, r, -Math.PI / 2, 0); s.lineTo(x, y - r); s.absarc(x - r, y - r, r, 0, Math.PI / 2); s.lineTo(-x + r, y); s.absarc(-x + r, y - r, r, Math.PI / 2, Math.PI); s.lineTo(-x, -y + r); s.absarc(-x + r, -y + r, r, Math.PI, Math.PI * 1.5); return s; };
      const put = (o, x, y, z, parent = M) => { o.position.set(x, y, z); parent.add(o); return o; };
      const group = (...k) => { const g = new T.Group(); if (k.length) g.add(...k); M.add(g); return g; };

      /* T-slot table section */
      const TT = -74, slots = [75, 25, -25, -75], tp = [[-93, TT - 18], [-93, TT]];
      for (const y of [...slots].reverse()) tp.push([y - 5, TT], [y - 5, TT - 6], [y - 9, TT - 6], [y - 9, TT - 12], [y + 9, TT - 12], [y + 9, TT - 6], [y + 5, TT - 6], [y + 5, TT]);
      tp.push([98, TT], [98, TT - 18]);
      const bed = put(mesh(alongX(poly(tp), 208, 0.8), table), -34, 0, 0);

      /* vise: bed with ways, fixed jaw at the back, moving jaw at the front, ground jaw plates */
      const VT = -52;
      const ways = mesh(alongY(poly([[-62, TT], [-62, TT + 8], [-48, TT + 8], [-48, VT], [-15, VT], [-15, VT - 11], [15, VT - 11], [15, VT], [48, VT], [48, TT + 8], [62, TT + 8], [62, TT]]), 186, 1), cast);
      ways.position.set(0, -5, 0);
      const fixed = mesh(alongX(poly([[60, VT], [60, -22], [72, -22], [86, -33], [86, VT]]), 120, 1.4), cast);
      const vise = group(ways, fixed);
      for (const x of [-55, 55]) for (const y of [-25, 25]) { const s = capScrew({ d: 7, l: 14 }); put(s, x, y, TT + 8, vise); }
      const mover = group();
      const nose2 = new T.Shape(); nose2.moveTo(-60, 14); nose2.lineTo(-60, 7); nose2.lineTo(-44, -11); nose2.quadraticCurveTo(-41, -14, -37, -14); nose2.lineTo(37, -14); nose2.quadraticCurveTo(41, -14, 44, -11); nose2.lineTo(60, 7); nose2.lineTo(60, 14); nose2.closePath();
      put(mesh(extrude(nose2, 28, 2), cast), 0, -74, -38, mover);
      { const s = capScrew({ d: 7, l: 10 }); put(s, 0, -77, -26.6, mover); const c = mesh(lathe([[6, 0], [9, 0], [9, 0.9], [8.4, 1.4], [6, 1.4]], 48), ground); put(c, 0, -77, -24.4, mover); }
      const nutBlock = mesh(alongY(plate(28, 9.5, 1), 26, 0.4), cast); put(nutBlock, 0, -74, VT - 5.4, mover);
      const jaws = [];
      for (const s of [1, -1]) {
        const j = mesh(alongX(poly([[-5, -50.5], [-5, -21], [5, -21], [5, -50.5]]), 126, 0.7), ground); put(j, 0, 55 * s, 0); jaws.push(j);
      }
      const parallels = [-42, 42].map((y) => put(mesh(alongX(poly([[-3, VT], [-3, -31], [3, -31], [3, VT]]), 124, 0.4), ground), 0, y, 0));

      /* lead screw: thread through the slot in the bed, bearing block and hex drive at the front */
      const thread = []; for (let y = 0; y <= 60; y += 1.5) thread.push([(y / 1.5) % 2 ? 6 : 5, y]);
      const screwMat = own('steel', { side: T.DoubleSide, roughness: 0.35 });
      const along = (o, y, z) => { o.rotation.x = Math.PI / 2; o.position.set(0, y, z); return o; };
      const hex = new T.Shape(); for (let i = 0; i < 6; i++) { const t = (i * Math.PI) / 3 + Math.PI / 6; i ? hex.lineTo(7.5 * Math.cos(t), 7.5 * Math.sin(t)) : hex.moveTo(7.5 * Math.cos(t), 7.5 * Math.sin(t)); } hex.closePath();
      const SZ = VT - 1;
      const block = plate(44, 24, 4); block.holes.push(circle(6.6));
      const front = mesh(extrude(block, 11, 1), cast); along(front, -103.6, SZ - 1);
      vise.add(front);
      const screw = group(along(mesh(lathe(thread, 32), screwMat), -40, SZ - 1), along(mesh(cyl(6.4, 14, 40), ground), -104, SZ - 1), along(mesh(lathe([[0, 0], [10, 0], [10, 3], [0, 3]], 40), screwMat), -109.4, SZ - 1), along(mesh(extrude(hex, 12, 0.8), 'blackOxide'), -118, SZ - 1));

      /* stock and its toolpath */
      const S = makeStock(), job = compile(PROGRAM);
      const stock = makeStockMesh(T, S); M.add(stock);
      const path = makePath(T, job); M.add(path);

      /* tool holders: gauge line at z = 0, taper above, cutter below */
      const taper = lathe([[0, 40], [4.5, 40], [4.5, 36], [8, 34], [13.6, 1.4], [13.6, 0], [21, 0], [21.6, -0.6], [21.6, -3.4], [18.6, -5], [18.6, -7.4], [21.6, -9], [21.6, -11.4], [21, -12], [14.2, -12.6], [14.2, -19.5], [0, -19.5]], 72);
      const nutShape = kit.disc(17); nutShape.curves.length = 0;
      { const seg = 6; for (let i = 0; i < seg; i++) { const c = (i * 2 * Math.PI) / seg, hw = 0.17, p = (r, t) => [r * Math.cos(t), r * Math.sin(t)]; const w0 = p(17, c - hw), w1 = p(14.4, c - hw * 0.95), w2 = p(14.4, c + hw * 0.95), w3 = p(17, c + hw); i ? nutShape.lineTo(...w0) : nutShape.moveTo(...w0); nutShape.lineTo(...w1); nutShape.lineTo(...w2); nutShape.lineTo(...w3); nutShape.absarc(0, 0, 17, c + hw, c + (2 * Math.PI) / seg - hw, false); } }
      const holderMat = own('steel', { side: T.DoubleSide, roughness: 0.26 }); holderMat.color.set(0xaeb1b5);
      const nutMat = own('blackOxide', { roughness: 0.36, side: T.DoubleSide }); nutMat.color.set(0x3a3b3e);
      const nutG = extrude(nutShape, 11, 0.6, 10), nutCone = lathe([[0, 0], [15.4, 0], [15.4, -1.5], [16.6, -2], [12.4, -6.2], [10.6, -6.4], [10.6, -5.4], [0, -5.4]], 72);
      const holders = {}, nuts = [], mills = [], bodies = [];
      for (const [k, t] of Object.entries(TOOLS)) {
        const g = group(), b = mesh(taper, holderMat), n1 = mesh(nutG, nutMat), n2 = mesh(nutCone, nutMat);
        n1.position.z = -25.2; n2.position.z = -30.6;
        const col = mesh(lathe([[t.r + 0.05, 0], [9.6, 0], [10.2, 0.6], [10.2, 2], [t.r + 0.05, 2]], 48), holderMat); col.position.z = -37.2;
        const m = new T.Group(); m.position.z = -t.len;
        m.add(mesh(millGeometry(T, t), carbide), mesh(lathe([[0, t.flute - 0.02], [t.r, t.flute - 0.02], [t.r, t.stick + 6], [0, t.stick + 6]], 40), carbide));
        g.add(b, n1, n2, col, m);
        holders[k] = g; bodies.push(b, col); nuts.push(n1, n2); mills.push(m);
      }

      /* rack: a fork for each holder on a common rail, open towards the vise */
      const rack = group(mesh(alongY(poly([[-137, TT], [-137, TT + 6], [-118, TT + 6], [-118, TT]]), 144, 0.8), cast), mesh(alongY(poly([[-131, 8], [-131, 22], [-124, 22], [-124, 8]]), 144, 0.8).translate(0, 0, -4), cast));
      for (const y of [-64, 64]) { const p = mesh(extrude(plate(7, 14, 1), 92, 0.5), cast); put(p, -127.6, y, -28, rack); }
      for (const y of Object.values(RACK.y)) {
        const f = new T.Shape(), ro = 24, ri = 18.9, mouth = 0.62;
        f.moveTo(-18.6, -15.2); f.absarc(0, 0, ro, Math.PI + 0.68, 2 * Math.PI - mouth, false);
        f.lineTo(ri * Math.cos(mouth), -ri * Math.sin(mouth)); f.absarc(0, 0, ri, -mouth, mouth, true); f.lineTo(ro * Math.cos(mouth), ro * Math.sin(mouth));
        f.absarc(0, 0, ro, mouth, Math.PI - 0.68, false); f.lineTo(-18.6, 15.2); f.closePath();
        put(mesh(extrude(f, 2.2, 0.3, 40), paint), RACK.x, y, RACK.z - 6.2, rack);
      }
      for (const y of [-25, 25]) put(capScrew({ d: 6, l: 12 }), -124, y, TT + 6, rack);

      /* spindle: rotating nose inside a fixed cartridge; the gauge line is the nose face */
      const spindle = group(), rotor = new T.Group();
      rotor.add(mesh(lathe([[13.8, 0], [26, 0], [27.4, 1.4], [27.4, 9], [20, 9], [20, 44], [8.4, 44], [8.4, 34], [13.8, 0]], 80), bore));
      for (const s of [1, -1]) { const d = mesh(extrude(plate(5, 8, 0.8), 3, 0.3), ground); d.position.set(0, 24 * s * 0.92, -0.6); rotor.add(d); }
      const shell = mesh(lathe([[28.2, 10], [28.2, 4.5], [30, 3.4], [33, 7], [33, 12], [38, 12.4], [39.2, 13.6], [39.2, 25], [38.2, 26], [36, 26], [36, 300], [0, 300], [0, 60], [22, 60], [22, 10]], 96), paint);
      paint.side = T.DoubleSide;
      const ringG = new T.Group();
      for (let i = 0; i < 8; i++) { const s = capScrew({ d: 3.4, l: 5 }), t = (i * Math.PI) / 4 + 0.2; s.rotation.x = Math.PI; s.position.set(35.6 * Math.cos(t), 35.6 * Math.sin(t), 12.35); ringG.add(s); }
      const collar = mesh(lathe([[36.2, 40], [37.4, 40.6], [37.4, 46.4], [36.2, 47]], 96), own('blackOxide', { side: T.DoubleSide }));
      spindle.add(rotor, shell, ringG, collar);
      /* the spindle carries on out of the picture: fade it into the page at the top edge */
      const fadeTop = 'linear-gradient(to bottom, transparent 0, #000 15%)';
      renderer.domElement.style.maskImage = fadeTop; renderer.domElement.style.webkitMaskImage = fadeTop;

      /* ---------- chips ---------- */
      const NC = 300, chipG = (() => { // a short curled ribbon
        const p = [], ix = [], n = 7;
        for (let i = 0; i <= n; i++) { const t = (i / n) * 4.2, r = 0.75 + 0.12 * t; for (const s of [-1, 1]) p.push(r * Math.cos(t), r * Math.sin(t), s * 0.55 + t * 0.16); if (i) { const k = 2 * i; ix.push(k - 2, k - 1, k, k, k - 1, k + 1); } }
        const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(p, 3)); g.setIndex(ix); g.computeVertexNormals(); return g;
      })();
      const chips = new T.InstancedMesh(chipG, own('aluminum', { side: T.DoubleSide, roughness: 0.3 }), NC);
      chips.frustumCulled = false; chips.raycast = () => {}; chips.castShadow = true; M.add(chips);
      const chip = Array.from({ length: NC }, () => ({ life: 0, p: V(0, 0, 0), v: V(0, 0, 0), e: new T.Euler(), w: V(0, 0, 0), s: 1, rest: false }));
      let nextChip = 0, owed = 0;
      const mx = new T.Matrix4(), qt = new T.Quaternion(), sc = V(1, 1, 1);
      const rnd = (a, b) => a + Math.random() * (b - a);
      const spray = (x, y, z, r, n) => {
        for (; n > 0; n--) {
          const c = chip[nextChip = (nextChip + 1) % NC], t = rnd(0, 6.28), out = rnd(50, 190);
          c.life = rnd(1.4, 3.2); c.rest = false; c.s = rnd(0.55, 1.15) * (r > 4 ? 1 : 0.7);
          c.p.set(x + r * Math.cos(t), y + r * Math.sin(t), z + rnd(0.5, 3));
          /* clockwise cutter: chips leave along the edge direction and a little outwards */
          c.v.set(out * (0.5 * Math.cos(t) + 0.85 * Math.sin(t)), out * (0.5 * Math.sin(t) - 0.85 * Math.cos(t)), rnd(110, 290));
          c.e.set(rnd(0, 6), rnd(0, 6), rnd(0, 6)); c.w.set(rnd(-16, 16), rnd(-16, 16), rnd(-16, 16));
        }
      };
      const landing = (x, y) => { const s = S.at(x, y); if (s > -99) return s; if (Math.abs(x) < 63 && Math.abs(y) < 60) return -21; if (Math.abs(x) < 60 && Math.abs(y) < 72) return -22; return x > -138 && x < 78 && y > -116 && y < 100 ? TT : -400; };
      const moveChips = (dt) => {
        chip.forEach((c, i) => {
          if (c.life > 0) {
            c.life -= dt;
            if (!c.rest) {
              c.v.z -= 1500 * dt; c.p.addScaledVector(c.v, dt); c.e.x += c.w.x * dt; c.e.y += c.w.y * dt; c.e.z += c.w.z * dt;
              const f = landing(c.p.x, c.p.y) + 0.8 * c.s;
              if (c.p.z < f) { if (f - c.p.z > 9 && c.v.x ** 2 + c.v.y ** 2 > 1) { c.v.x *= -0.25; c.v.y *= -0.25; c.p.addScaledVector(c.v, dt * 2); } else { c.p.z = f; if (c.v.z < -160) { c.v.multiplyScalar(0.3); c.v.z *= -1; } else c.rest = true; } }
            } else if (c.p.z > landing(c.p.x, c.p.y) + 2) c.rest = false; // the surface was cut from under it
          }
          const s = c.life > 0 ? c.s * Math.min(1, c.life * 4) : 0;
          mx.compose(c.p, qt.setFromEuler(c.e), sc.setScalar(s)); chips.setMatrixAt(i, mx);
        });
        chips.instanceMatrix.needsUpdate = true;
      };

      /* ---------- playback ---------- */
      let now = 0, mi = 0, speed = 10, hold = 0, turn = 0, busy = false, shown = {};
      const saved = new Map();                 // stock snapshots at the start of each operation, taken as they are passed
      const snapshot = (i) => { const o = job.moves[i]?.op; if (o >= 0 && job.moves[i - 1]?.op !== o && !saved.has(i)) saved.set(i, S.save()); };
      const run = (to) => { // advance the program clock, cutting as it goes; returns mm3 removed
        let v = 0;
        while (mi < job.moves.length) {
          const m = job.moves[mi];
          if (now <= m.t0) snapshot(mi);
          const k0 = LG.clamp((now - m.t0) / m.dur), k1 = LG.clamp((to - m.t0) / m.dur);
          v += S.sweep(m, k0, k1);
          if (to < m.t1) break;
          now = m.t1; mi++;
        }
        now = Math.min(to, job.total);
        return v;
      };
      const seek = (t) => {
        t = LG.clamp(t, 0, job.total); hold = 0;
        let best = -1;
        for (const i of saved.keys()) if (job.moves[i].t0 <= t && i > best) best = i;
        if (t < now || (best > mi)) {
          if (best >= 0) { S.load(saved.get(best)); mi = best; now = job.moves[best].t0; } else { S.reset(); mi = 0; now = 0; }
        }
        run(t); chip.forEach((c) => { c.life = 0; }); moveChips(0); pose(); panelNow(true);
      };

      /* place spindle, holders and path for the current clock */
      const cur = () => job.moves[Math.min(mi, job.moves.length - 1)];
      const nose = V(0, 0, HOME); let holding = 0;
      const pose = () => {
        const m = cur(), k = LG.clamp((now - m.t0) / m.dur);
        if (m.kind === 'tool') {
          let t = k * m.dur, i = 1; while (i < m.kf.length - 1 && t > m.kf[i].d) t -= m.kf[i++].d;
          const a = m.kf[i - 1], b = m.kf[i], u = LG.smooth(t / b.d);
          nose.set(...a.p.map((p, j) => LG.lerp(p, b.p[j], u)));
          holding = u >= 1 || a.hold === b.hold ? b.hold : u > 0.5 ? b.hold : a.hold;
        } else { const p = at(m, k); holding = m.tool; nose.set(p[0], p[1], p[2] + (holding ? TOOLS[holding].len : 0)); }
        spindle.position.copy(nose); rotor.rotation.z = turn;
        for (const [n, g] of Object.entries(holders)) {
          if (+n === holding) { g.position.copy(nose); g.rotation.z = turn; }
          else { g.position.set(RACK.x, RACK.y[n], RACK.z); g.rotation.z = 0; }
        }
        path.material.uniforms.uT.value = now; path.material.uniforms.uOp.value = now >= job.total ? -9 : m.kind === 'tool' ? m.op + 1 : Math.max(0, m.op); // a tool change previews the next cut
        S.box && stock.userData.upload(renderer);
      };

      /* ---------- panel ---------- */
      const ctl = {};
      const clock = (s) => Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0');
      let box, rows, dro, opName, follow = 0, wait = 0;
      const panelNow = (force) => {
        if (!rows) return;
        const m = cur(), z = nose.z - (holding ? TOOLS[holding].len : 0);
        [nose.x, nose.y, z].forEach((v, i) => { dro[i].textContent = (Math.abs(v) < 0.0005 ? 0 : v).toFixed(3); });
        if (shown.line !== m.line || force) {
          rows[shown.line]?.classList.remove('on'); rows[m.line].classList.add('on'); shown.line = m.line;
          if (performance.now() > follow || force) box.scrollTop = rows[m.line].offsetTop - box.clientHeight * 0.42;
        }
        opName.textContent = now >= job.total ? 'Finished. New stock next' : m.kind === 'tool' ? 'Tool change' : job.ops[m.op]?.name ?? 'Set up';
        ctl.write?.('tool', holding ? `T${holding}, ${TOOLS[holding].name}` : 'Spindle empty');
        ctl.write?.('feed', now >= job.total ? 'Stopped' : m.kind === 'rapid' || m.kind === 'tool' ? 'Rapid' : m.F ? m.F + ' mm/min' : 'Dwell');
        ctl.write?.('spin', m.S && now < job.total ? m.S.toLocaleString('en-US') + ' rpm' : 'Stopped');
        ctl.write?.('vol', (S.volume / 1000).toFixed(1) + ' cm³');
        if (!busy) stage.set?.seek?.(+((now / job.total) * 100).toFixed(1), false);
      };

      ctl.controls = [
        { type: 'range', id: 'seek', label: 'Program position', min: 0, max: 100, step: 0.1, value: 0, format: (v) => `${clock((v / 100) * job.total)} of ${clock(job.total)}`, on: (v) => seek((v / 100) * job.total) },
        { type: 'range', id: 'speed', label: 'Simulation speed', min: 1, max: 40, value: speed, unit: '×', on: (v) => { speed = v; } },
        { type: 'seg', id: 'path', label: 'Toolpath', options: [['op', 'This cut'], ['all', 'Whole program'], ['off', 'Hidden']], value: 'op', on: (v) => { path.visible = v !== 'off'; path.material.uniforms.uAll.value = v === 'all' ? 1 : 0; } },
        { type: 'button', id: 'restart', label: 'Restart program', on: () => { seek(0); } },
      ];
      ctl.readouts = [{ id: 'tool', label: 'Tool' }, { id: 'feed', label: 'Feed' }, { id: 'spin', label: 'Spindle' }, { id: 'vol', label: 'Aluminum removed' }];

      ctl.panel = (el) => {
        el.parentNode.prepend(el);             // the program belongs at the top of this panel
        const h = LG.h;
        el.append(h('style', {}, `
          .cnc-dro { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; margin-bottom: 12px; }
          .cnc-dro div { border-top: 1px solid var(--ln); padding-top: 6px; }
          .cnc-dro dt { color: var(--mut); font-size: 0.86rem; line-height: 1.3; }
          .cnc-dro dd { font-size: 1.36rem; font-weight: 600; letter-spacing: -0.02em; line-height: 1.25; font-variant-numeric: tabular-nums; }
          .cnc-op { font-weight: 640; margin: 0 0 8px; min-height: 1.6em; }
          .cnc-code { position: relative; height: 252px; overflow-y: auto; overscroll-behavior: contain; background: #060c17; border-radius: 3px; padding: 8px 0; font: 400 13px/22px ui-monospace, 'Cascadia Mono', Consolas, monospace; scrollbar-width: thin; scrollbar-color: #5b7396 transparent; }
          .cnc-code div { display: grid; grid-template-columns: 40px 1fr; gap: 12px; padding-right: 10px; cursor: pointer; white-space: pre; color: var(--ice); min-height: 22px; }
          .cnc-code div:hover { background: #ffffff14; }
          .cnc-code span { text-align: right; color: #8295b0; }
          .cnc-code i { font-style: normal; color: var(--soft); }
          .cnc-code .on, .cnc-code .on:hover { background: var(--roe); color: var(--ink); }
          .cnc-code .on * { color: inherit; }
          .cnc-tip { color: var(--mut); font-size: 0.86rem; line-height: 1.45; margin: 8px 0 24px; }`));
        dro = ['X', 'Y', 'Z'].map(() => h('dd', {}, '0.000'));
        el.append(h('dl', { class: 'cnc-dro' }, ...['X', 'Y', 'Z'].map((a, i) => h('div', {}, h('dt', {}, a + ' (mm)'), dro[i]))));
        opName = h('p', { class: 'cnc-op' }); el.append(opName);
        const first = job.lines.map(() => null); job.moves.forEach((m) => { first[m.line] = first[m.line] ?? m.t0; });
        for (let i = first.length - 1, t = job.total; i >= 0; i--) t = first[i] = first[i] ?? t;
        rows = job.lines.map((s, i) => {
          const code = h('code', { style: 'font:inherit' }), c = s.indexOf('(');
          if (c < 0) code.append(s); else code.append(s.slice(0, c), h('i', {}, s.slice(c)));
          return h('div', { onclick: () => { seek(first[i] + 0.001); stage.invalidate(); } }, h('span', {}, i + 1), code);
        });
        box = h('div', { class: 'cnc-code', role: 'region', 'aria-label': 'G-code program', tabindex: 0 }, ...rows);
        for (const e of ['wheel', 'pointerdown', 'touchmove', 'keydown']) box.addEventListener(e, () => { follow = performance.now() + 4000; }, { passive: true });
        el.append(box, h('p', { class: 'cnc-tip' }, 'Select a line to jump to it. Feeds and speeds are typical for carbide in 6061 aluminum; time leaves out acceleration.'));
        const s = el.parentNode.querySelector('#cnc-seek');
        s.addEventListener('pointerdown', () => { busy = true; }); addEventListener('pointerup', () => { busy = false; });
        panelNow(true);
      };

      ctl.update = (dt) => {
        if (now >= job.total) { if ((hold += dt) > 5) seek(0); moveChips(dt); return; }
        const m = cur(), rate = m.kind === 'tool' ? Math.min(speed, m.dur / 3.4) : speed; // never rush the tool change past the eye
        const v = run(now + dt * rate), q = cur();
        if (q.S) turn = (turn - dt * 21) % (Math.PI * 2);
        if (v > 0) { owed = Math.min(8, owed + Math.min(v * 0.05, 3.2)); const n = Math.floor(owed), r = holding ? TOOLS[holding].r : 6; owed -= n; const p = at(q, LG.clamp((now - q.t0) / q.dur)); if (q.tool && q.kind !== 'tool') spray(p[0], p[1], p[2], r, n); }
        moveChips(dt); pose();
        if ((wait -= dt) <= 0) { wait = 0.05; panelNow(); }
      };

      ctl.parts = [
        { name: 'Spindle', note: 'Turns clockwise, moves in X, Y and Z', nodes: spindle },
        { name: 'Tool holder', note: 'Taper and V-flange, hardened steel', qty: 3, nodes: bodies },
        { name: 'ER20 collet nut', note: 'Closes the collet on the shank', qty: 3, nodes: nuts },
        { name: 'End mills', note: 'Carbide: 12 mm flat, 6 mm flat, 6 mm ball', qty: 3, nodes: mills },
        { name: 'Stock', note: '6061-T6 aluminum, 120 × 100 × 32 mm', nodes: stock },
        { name: 'Jaw plates', note: 'Ground steel, 10 mm grip', qty: 2, nodes: jaws },
        { name: 'Parallels', note: 'Set the stock height above the vise bed', qty: 2, nodes: parallels },
        { name: 'Vise body', note: 'Cast iron, with the fixed jaw', nodes: vise },
        { name: 'Moving jaw', note: 'Cast iron, slides on the ways', nodes: mover },
        { name: 'Vise screw', note: 'Clamps the moving jaw', nodes: screw },
        { name: 'Tool rack', note: 'Forks hold the V-flanges', nodes: rack },
        { name: 'T-slot table', note: 'Section of the machine table', nodes: bed },
      ];
      ctl.sim = { job, S, seek, run, PROGRAM, TOOLS, STOCK, info: () => ({ now, mi }) };

      /* open part way through the pocket roughing, with chips already in the air */
      const o = job.ops.find((q) => q.name.startsWith('Rough')) || job.ops[0];
      seek(LG.lerp(o.t, o.end, 0.56));
      for (let i = 0; i < 40; i++) ctl.update(1 / 60);
      return ctl;
    },
  });
})();

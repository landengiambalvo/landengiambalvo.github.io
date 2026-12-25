/* Single-stage planetary gearbox.
   Axis is local Z: input end at +Z, output end at -Z, gear mid-plane at z = 0.
   Three members turn about that axis: the sun (with the input shaft), the carrier (with the output
   shaft and planets) and the case (ring gear, cover, rear housing). Every part is a still node that the
   engine pulls apart along Z, holding a child group that is turned with its member. */
LG.demo('gearbox', {
  camera: { pos: [0, 2.5, 10.4], target: [0, 0, 0], fov: 25, aspect: 1.22 },
  floor: -2.15, floorOpacity: 0.45, shadowSize: 5, env: 0.8,

  build({ T, scene, root, kit, key, rim, view, panel, stage }) {
    const { mat, mesh, extrude } = kit;
    const TAU = Math.PI * 2, N = 3;               // three planets
    const M = 0.0325, ZR = 72;                    // module in scene units, ring teeth
    const SETS = [18, 24, 30, 36];                // sun teeth; planets follow from zr = zs + 2 zp
    const RPM = TAU / 60;

    key.position.set(-5, 9, 7);
    rim.position.set(3, 5, -8); rim.intensity = 2;
    const back = new T.DirectionalLight(0xffffff, 1.3); back.position.set(-5, 2, -8); scene.add(back);   // lights the output side when it is orbited into view

    /* ---------- materials: the kit's family, tuned for a light gray ground ---------- */
    const tint = (name, o) => { const m = mat(name).clone(); for (const k in o) k === 'color' ? m.color.set(o[k]) : (m[k] = o[k]); return m; };
    const cast = tint('graphite', { color: 0x46494c, metalness: 0.35, roughness: 0.5 });
    const ground = tint('steel', { color: 0xc9cccf, roughness: 0.26 });
    const plate = tint('darkSteel', { color: 0x8b8f93, roughness: 0.34 });
    const orange = tint('roe', { roughness: 0.42 });
    const paint = tint('graphite', { color: 0x1e1d1c, roughness: 0.7 });
    const chalk = tint('bone', { color: 0xf4f1ea });

    /* ---------- geometry helpers ---------- */
    /* average normals across shallow edges only, so round faces are smooth and corners stay crisp */
    const crease = (g, deg = 32) => {
      if (g.index) g = g.toNonIndexed();
      const p = g.attributes.position.array, n = new Float32Array(p.length), F = p.length / 9;
      const fn = new Float32Array(F * 3), at = new Map(), lim = Math.cos((deg * Math.PI) / 180), key = new Array(F * 3);
      for (let f = 0; f < F; f++) {
        const i = f * 9, ax = p[i + 3] - p[i], ay = p[i + 4] - p[i + 1], az = p[i + 5] - p[i + 2], bx = p[i + 6] - p[i], by = p[i + 7] - p[i + 1], bz = p[i + 8] - p[i + 2];
        const x = ay * bz - az * by, y = az * bx - ax * bz, z = ax * by - ay * bx, l = Math.hypot(x, y, z) || 1;
        fn.set([x / l, y / l, z / l], f * 3);
        for (let v = 0; v < 3; v++) {
          const j = i + v * 3, k = Math.round(p[j] * 2e4) + ',' + Math.round(p[j + 1] * 2e4) + ',' + Math.round(p[j + 2] * 2e4);
          key[f * 3 + v] = k; at.has(k) ? at.get(k).push(f) : at.set(k, [f]);
        }
      }
      for (let c = 0; c < F * 3; c++) {
        const f = ((c / 3) | 0) * 3, a = fn[f], b = fn[f + 1], d = fn[f + 2];
        if (Math.abs(d) > 0.9999) { n.set([a, b, d], c * 3); continue; }     // end faces stay dead flat
        let x = 0, y = 0, z = 0;
        for (const q of at.get(key[c])) { const e = q * 3; if (a * fn[e] + b * fn[e + 1] + d * fn[e + 2] > lim) { x += fn[e]; y += fn[e + 1]; z += fn[e + 2]; } }
        const l = Math.hypot(x, y, z) || 1;
        n[c * 3] = x / l; n[c * 3 + 1] = y / l; n[c * 3 + 2] = z / l;
      }
      g.setAttribute('normal', new T.BufferAttribute(n, 3));
      return g;
    };
    /* turned part: closed [radius, z, chamfer] outline, crisp corners. z values are true positions */
    const turn = (pts, seg = 96) => {
      let area = 0;
      pts.forEach((p, i) => { const q = pts[(i + 1) % pts.length]; area += p[0] * q[1] - q[0] * p[1]; });
      if (area < 0) pts = [...pts].reverse();
      const out = [];
      pts.forEach((p, i) => {
        const c = p[2] || 0, a = pts[(i + pts.length - 1) % pts.length], b = pts[(i + 1) % pts.length];
        const to = (q) => { const l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1; return [p[0] + ((q[0] - p[0]) * c) / l, p[1] + ((q[1] - p[1]) * c) / l]; };
        const add = c ? [to(a), to(b)] : [p];
        add.forEach((v) => out.push(v, v));       // a doubled point keeps the lathe from smoothing the corner
      });
      out.push(out[0]);
      return kit.lathe(out, seg);
    };
    const slab = (shape, z0, z1, bevel = 0.012, seg = 32) => { const g = crease(extrude(shape, z1 - z0, bevel, seg)); g.translate(0, 0, (z0 + z1) / 2); return g; };
    const polar = (r, a) => [r * Math.cos(a), r * Math.sin(a)];
    /* full circles as closed polygons: an arc that ends on its own start leaves a nick in a bevelled extrusion */
    const round = (r, x, y, C) => { const n = Math.round(24 + 120 * Math.sqrt(r)); return kit.toShape(Array.from({ length: n }, (_, i) => { const [u, v] = polar(r, (i * TAU) / n); return [x + u, y + v]; }), C); };
    const circle = (r, x = 0, y = 0) => round(r, x, y, T.Path);
    const disc = (r, cut = []) => { const s = round(r, 0, 0, T.Shape); s.holes.push(...cut); return s; };
    const holes = (list) => list.map(([r, x, y]) => circle(r, x, y));

    /* Involute teeth with a root fillet. External: teeth. Internal: the tooth spaces of the ring, cut as a hole.
       The ring's addendum is 0.9 m rather than 1 m, which keeps its tips off the root flanks of an 18-tooth planet. */
    const teeth = ({ z, internal = false, phase = 0, backlash = 0.05, steps = 7 }) => {
      const a = (20 * Math.PI) / 180, rp = (M * z) / 2, rb = rp * Math.cos(a), pitch = Math.PI / z;
      const inv = (x) => Math.tan(x) - x;
      const half = pitch / 2 + ((internal ? 1 : -1) * backlash * M) / (4 * rp);
      const th = (r) => half + inv(a) - inv(Math.acos(Math.min(1, rb / r)));      // half angle of the tooth (or space) at radius r
      const tip = internal ? rp - 0.9 * M : rp + M, foot = internal ? rp + 1.25 * M : rp - 1.25 * M, s = internal ? -1 : 1;
      let rho = 0.32 * M, phi, r0;
      for (;; rho *= 0.94) {                       // largest fillet that is tangent to flank and root and still fits the space
        const Rc = foot + s * rho;
        let lo = internal ? 0 : th(Rc), hi = internal ? th(Rc) : th(Rc) + (3 * rho) / Rc;
        const near = (f) => {
          let best = 9, at = 0;
          for (let i = 0; i <= 160; i++) { const r = foot + ((tip - foot) * i) / 160, d = Math.sqrt(r * r + Rc * Rc - 2 * r * Rc * Math.cos(f - th(r))); if (d < best) { best = d; at = r; } }
          return [best, at];
        };
        for (let i = 0; i < 40; i++) { const c = (lo + hi) / 2; (near(c)[0] < rho) === internal ? (hi = c) : (lo = c); }
        phi = (lo + hi) / 2; r0 = near(phi)[1];
        if (internal ? phi > 0.0004 : phi < pitch) break;
      }
      const Rc = foot + s * rho, C = polar(Rc, phi), Fp = polar(r0, th(r0));
      const d0 = internal ? phi : phi + Math.PI;
      let d1 = Math.atan2(Fp[1] - C[1], Fp[0] - C[0]);
      while (d1 - d0 > Math.PI) d1 -= TAU;
      while (d1 - d0 < -Math.PI) d1 += TAU;
      const arc = [0, 1, 2, 3, 4].map((i) => { const d = d0 + ((d1 - d0) * i) / 5, x = C[0] + rho * Math.cos(d), y = C[1] + rho * Math.sin(d); return [Math.hypot(x, y), Math.atan2(y, x)]; });
      const flank = Array.from({ length: steps + 1 }, (_, i) => { const r = r0 + ((tip - r0) * i) / steps; return [r, th(r)]; });
      const hf = internal ? [[tip, pitch], ...[...flank].reverse(), ...[...arc].reverse()] : [[foot, pitch], ...arc, ...flank];
      const mid = internal ? foot : tip, pts = [];
      for (let i = 0; i < z; i++) {
        const c = i * 2 * pitch + phase;
        hf.forEach(([r, t]) => pts.push(polar(r, c - t)));
        pts.push(polar(mid, c));
        for (let k = hf.length - 1; k > 0; k--) pts.push(polar(hf[k][0], c + hf[k][1]));
      }
      return pts;
    };

    /* parallel key and the keyed length of a shaft (flat-ended slot at angle 0) */
    const keyed = (r, w, d, z0, z1) => {
      const s = new T.Shape(), a = Math.asin(w / 2 / r);
      s.absarc(0, 0, r, a, TAU - a, false);
      s.lineTo(r - d, -w / 2); s.lineTo(r - d, w / 2); s.closePath();
      return slab(s, z0, z1, 0, 48);
    };
    const keyGeo = (r0, r1, w, l) => {
      const s = new T.Shape(); s.moveTo(r0, -l / 2); s.lineTo(r1, -l / 2); s.lineTo(r1, l / 2); s.lineTo(r0, l / 2); s.closePath();
      const g = extrude(s, w, 0.006); g.rotateX(Math.PI / 2); return g;
    };
    /* external circlip with plier eyes; inside = true gives the bore type */
    const circlip = (r, t, w, inside = false) => {
      const g0 = 0.2, s = new T.Shape(), n = 64, A = [], B = [], sg = inside ? -1 : 1;
      for (let i = 0; i <= n; i++) {
        const a = g0 + ((TAU - 2 * g0) * i) / n, off = Math.min(a - g0, TAU - g0 - a) * r;
        const ear = off < w * 1.5 ? 0.75 * w * Math.sqrt(Math.max(0, 1 - ((off - w * 0.75) / (w * 0.75)) ** 2)) : 0;
        A.push(polar(r - sg * 0.006, a)); B.push(polar(r + sg * (w * (0.78 - 0.22 * Math.cos(a)) + ear), a));
      }
      [...A, ...B.reverse()].forEach(([x, y], i) => (i ? s.lineTo(x, y) : s.moveTo(x, y)));
      s.closePath();
      const e = g0 + (w * 0.8) / r, re = r + sg * w * 0.85;
      s.holes.push(circle(w * 0.26, ...polar(re, e)), circle(w * 0.26, ...polar(re, -e)));
      return extrude(s, t, 0.002, 8);
    };
    /* one instanced set of socket head cap screws, seat at z, heads toward +Z (or -Z when back) */
    const screws = (d, l, places, z, back = false) => {
      const g = new T.Group(), m4 = new T.Matrix4(), one = kit.capScrew({ d, l });
      one.updateMatrixWorld(true);
      one.children.forEach((c) => {
        const im = new T.InstancedMesh(c.geometry, c.material, places.length);
        places.forEach(([x, y], i) => {
          m4.makeRotationX(back ? Math.PI : 0).setPosition(x, y, z);
          im.setMatrixAt(i, m4.multiply(c.matrix));
        });
        im.castShadow = im.receiveShadow = true;
        g.add(im);
      });
      return g;
    };
    const ringOf = (n, r, a0 = 0) => Array.from({ length: n }, (_, i) => polar(r, a0 + (i * TAU) / n));

    /* ---------- scaffolding: a still node per item, a turning group inside it ---------- */
    const rig = new T.Group(); root.add(rig);
    const members = { sun: [], carrier: [], ring: [] };
    const item = (member, ...kids) => {
      const node = new T.Group(), spin = new T.Group();
      spin.add(...kids); node.add(spin); rig.add(node);
      members[member].push(spin); node.userData.spin = spin;
      return node;
    };

    /* ---------- case: ring gear, skeleton cover, rear housing ---------- */
    const BOLTS = 12, RB = 1.45, bolt = ringOf(BOLTS, RB, Math.PI / 12), dowel = [polar(RB, 0), polar(RB, (TAU * 5) / 12)];
    const flange = (inner, dow = 0.04) => {        // round flange, relieved between the screws
      const s = new T.Shape();
      for (let i = 0; i < BOLTS; i++) {            // twelve scallops, as left by a 0.34 radius cutter
        const c = (i * TAU) / BOLTS, R = 1.6, D = 1.87, q = 0.34, w = Math.acos((R * R + D * D - q * q) / (2 * R * D)), e = Math.asin((R * Math.sin(w)) / q);
        for (let k = 0; k <= 12; k++) { const p = LG.lerp(-e, e, k / 12), x = D - q * Math.cos(p), y = q * Math.sin(p), v = polar(Math.hypot(x, y), c + Math.atan2(y, x)); i || k ? s.lineTo(...v) : s.moveTo(...v); }
        for (let k = 1; k < 8; k++) s.lineTo(...polar(R, LG.lerp(c + w, c + TAU / BOLTS - w, k / 8)));
      }
      s.closePath();
      s.holes.push(circle(inner), ...holes(bolt.map(([x, y]) => [0.056, x, y])), ...holes(dowel.map(([x, y]) => [dow, x, y])));
      return s;
    };

    const ring = item('ring',
      mesh(slab(disc(1.27, [kit.toShape(teeth({ z: ZR, internal: true }), T.Path)]), -0.18, 0.18, 0.006, 96), ground),
      mesh(slab(flange(1.26), -0.24, 0.24, 0.014, 96), ground));

    /* cover: open windows between three spokes that carry the input bearing */
    const spider = disc(1.28);
    spider.holes.push(circle(0.3));
    for (let i = 0; i < 3; i++) {
      const w = new T.Path(), r1 = 0.36, r2 = 1.2, sp = 0.062, f = 0.075, a0 = Math.PI / 2 + (i * TAU) / 3, a1 = a0 + TAU / 3;
      const d1 = Math.asin(sp / r1), d2 = Math.asin(sp / r2);
      const S0 = polar(r2 - f, a0 + Math.asin(sp / (r2 - f))), S1 = polar(r1 + f, a0 + Math.asin(sp / (r1 + f))), E0 = polar(r1 + f, a1 - Math.asin(sp / (r1 + f))), E1 = polar(r2 - f, a1 - Math.asin(sp / (r2 - f)));
      w.moveTo(...S0);
      w.quadraticCurveTo(...polar(r2, a0 + d2), ...polar(r2, a0 + d2 + f / r2));
      for (let k = 1; k <= 48; k++) w.lineTo(...polar(r2, LG.lerp(a0 + d2 + f / r2, a1 - d2 - f / r2, k / 48)));
      w.quadraticCurveTo(...polar(r2, a1 - d2), ...E1);
      w.lineTo(...E0);
      w.quadraticCurveTo(...polar(r1, a1 - d1), ...polar(r1, a1 - d1 - f / r1));
      for (let k = 1; k <= 16; k++) w.lineTo(...polar(r1, LG.lerp(a1 - d1 - f / r1, a0 + d1 + f / r1, k / 16)));
      w.quadraticCurveTo(...polar(r1, a0 + d1), ...S1);
      w.closePath();
      spider.holes.push(w);
    }
    const tick = (r0, r1, w, z, a = 0, m = paint) => {      // painted index mark
      const o = mesh(new T.BoxGeometry(r1 - r0, w, 0.004), m), g = new T.Group();
      o.position.set((r0 + r1) / 2, 0, z); g.rotation.z = a; g.add(o); return g;
    };
    const cover = item('ring',
      mesh(slab(flange(1.3), 0.24, 0.34, 0.014, 96), cast),
      mesh(turn([[1.215, 0.195], [1.253, 0.195, 0.008], [1.253, 0.24], [1.34, 0.24], [1.34, 0.6, 0.022], [1.215, 0.6, 0.012]], 144), cast),
      mesh(slab(spider, 0.45, 0.57, 0.018, 48), cast),
      mesh(turn([[0.21, 0.405, 0.01], [0.33, 0.405, 0.02], [0.345, 0.5], [0.33, 0.665, 0.018], [0.25, 0.665, 0.01], [0.25, 0.445], [0.21, 0.445]]), cast),
      tick(1.225, 1.33, 0.034, 0.601, Math.PI / 2, chalk));

    /* rear housing: ribbed casting with both output bearing seats */
    const rib = new T.Shape(); [[0.62, -0.5], [0.62, -0.83], [0.7, -0.83], [1.27, -0.47], [1.27, -0.4]].forEach(([x, y], i) => (i ? rib.lineTo(x, y) : rib.moveTo(x, y))); rib.closePath();
    const ribGeo = extrude(rib, 0.075, 0.012); ribGeo.rotateX(Math.PI / 2);
    const ribs = new T.InstancedMesh(ribGeo, cast, 6), m4 = new T.Matrix4();
    for (let i = 0; i < 6; i++) ribs.setMatrixAt(i, m4.makeRotationZ((i * TAU) / 6));
    ribs.castShadow = ribs.receiveShadow = true;
    const housing = item('ring',
      mesh(slab(flange(1.3), -0.38, -0.24, 0.014, 96), cast),
      mesh(turn([[1.215, -0.195], [1.215, -0.33], [1.17, -0.38], [0.48, -0.38], [0.48, -0.57], [0.43, -0.57], [0.43, -0.66], [0.48, -0.66], [0.48, -0.9], [0.66, -0.9, 0.018],
        [0.66, -0.56], [0.7, -0.52], [1.24, -0.49], [1.31, -0.46], [1.34, -0.4], [1.34, -0.24], [1.253, -0.24], [1.253, -0.195, 0.008]], 144), cast),
      ribs);

    /* output seal cap and its screws */
    const capAt = ringOf(6, 0.57, TAU / 12);
    const cap = item('ring',
      mesh(slab(disc(0.645, [circle(0.36), ...holes(capAt.map(([x, y]) => [0.028, x, y]))]), -0.96, -0.9, 0.01, 48), 'aluminum'),
      mesh(turn([[0.31, -0.99, 0.01], [0.38, -0.99, 0.012], [0.38, -0.9], [0.477, -0.9], [0.477, -0.845, 0.006], [0.42, -0.845], [0.42, -0.88], [0.31, -0.88]]), 'aluminum'));
    const flangeScrews = item('ring', screws(0.1, 0.68, bolt, 0.341));
    const capScrews = item('ring', screws(0.05, 0.17, capAt, -0.961, true));
    const pinGeo = turn([[0, -0.22], [0.0385, -0.22, 0.01], [0.0385, 0.22, 0.01], [0, 0.22]], 24);
    const dowels = item('ring', ...dowel.map(([x, y]) => { const o = mesh(pinGeo, 'steel'); o.position.set(x, y, 0); return o; }));

    /* lip seals */
    const lip = (r, R, z0, z1) => mesh(turn([[r + 0.002, z0 + 0.012], [r + 0.03, z0], [R - 0.001, z0, 0.006], [R - 0.001, z1, 0.006], [r + 0.02, z1], [r + 0.002, z1 - 0.02]]), 'rubber');
    const sealIn = item('ring', lip(0.105, 0.25, 0.605, 0.652)), sealOut = item('ring', lip(0.23, 0.31, -0.985, -0.89));

    /* ---------- input shaft, sun, input bearing ---------- */
    const kw = 0.07;
    const shaft = item('sun',
      mesh(turn([[0, -0.42], [0.075, -0.42, 0.012], [0.075, -0.25], [0.125, -0.25, 0.008], [0.125, -0.233], [0.113, -0.233], [0.113, -0.211], [0.125, -0.211], [0.125, -0.15], [0, -0.15]], 64), 'steel'),
      mesh(keyed(0.125, kw, 0.036, -0.15, 0.15), 'steel'),
      mesh(turn([[0, 0.15], [0.125, 0.15], [0.125, 0.2], [0.16, 0.2, 0.006], [0.16, 0.445, 0.008], [0.115, 0.445], [0.115, 0.578], [0.104, 0.578], [0.104, 0.597], [0.115, 0.597], [0.115, 0.602, 0.004],
        [0.105, 0.602], [0.105, 0.76], [0, 0.76]], 64), 'steel'),
      mesh(keyed(0.105, 0.062, 0.034, 0.76, 1.12), 'steel'),
      mesh(turn([[0, 1.12], [0.105, 1.12], [0.105, 1.2, 0.016], [0, 1.2]], 64), 'steel'));
    const sunMesh = mesh(new T.BufferGeometry(), ground), sunTick = tick(0, 1, 0.02, 0.201);
    const sun = item('sun', sunMesh, sunTick);
    const inBrg = kit.bearing({ ri: 0.115, ro: 0.25, w: 0.13, balls: 8 }); inBrg.position.z = 0.51;
    const inputBearing = item('ring', inBrg);

    /* ---------- carrier ---------- */
    const rearPlate = mesh(new T.BufferGeometry(), plate), frontPlate = mesh(new T.BufferGeometry(), plate);
    const postGeo = turn([[0, -0.22], [0.125, -0.22], [0.125, 0.2145, 0.01], [0.036, 0.2145], [0.036, 0.06], [0, 0.06]], 48);
    const posts = [0, 1, 2].map(() => mesh(postGeo, plate));
    const carrier = item('carrier', rearPlate, ...posts,
      mesh(turn([[0, -0.45], [0.11, -0.45], [0.11, -0.262, 0.006], [0.225, -0.262], [0.225, -0.334], [0.34, -0.334], [0.34, -0.39, 0.01], [0.27, -0.39], [0.27, -0.843], [0.256, -0.843], [0.256, -0.867], [0.27, -0.867], [0.27, -0.875, 0.005],
        [0.23, -0.875], [0.23, -1.02], [0, -1.02]], 72), 'steel'),
      mesh(keyed(0.23, 0.12, 0.06, -1.42, -1.02), 'steel'),
      mesh(turn([[0, -1.52], [0.23, -1.52, 0.022], [0.23, -1.42], [0, -1.42]], 72), 'steel'));
    const seatGeo = turn([[0.037, 0.217], [0.062, 0.217], [0.062, 0.262], [0.037, 0.262]], 24);
    const seats = [0, 1, 2].map(() => mesh(seatGeo, plate));
    const front = item('carrier', frontPlate, ...seats);
    const oneScrew = [0, 1, 2].map(() => screws(0.07, 0.17, [[0, 0]], 0.263));
    const carrierScrews = item('carrier', ...oneScrew);
    const bush = item('carrier', mesh(turn([[0.077, -0.44, 0.006], [0.11, -0.44], [0.11, -0.264], [0.077, -0.264, 0.006]], 48), 'bronze'));
    const outBrg = [-0.48, -0.75].map((z) => { const b = kit.bearing({ ri: 0.27, ro: 0.48, w: 0.18, balls: 12 }); b.position.z = z; return b; });
    const outputBearings = outBrg.map((b) => item('ring', b));

    /* ---------- planets: gear, caged needle roller, pin, thrust washers ---------- */
    const each = (make) => Array.from({ length: N }, (_, i) => { const g = new T.Group(); g.add(...[].concat(make(i))); return g; });   // placed on the pin circle by regen()
    const planetTeeth = [], planetCore = [], planetTick = [];
    const planetSpin = each(() => {
      const a = mesh(new T.BufferGeometry(), orange), b = mesh(new T.BufferGeometry(), orange), c = tick(0, 1, 0.026, 0.1815);
      planetTeeth.push(a); planetCore.push(b); planetTick.push(c);
      return [a, b, c];
    });
    const planets = item('carrier', ...planetSpin);
    const rollers = 12, rn = 0.0268, rm = 0.1375;
    const rollGeo = turn([[0, -0.12], [rn, -0.12, 0.006], [rn, 0.12, 0.006], [0, 0.12]], 12), barGeo = new T.BoxGeometry(0.026, 0.01, 0.28);
    const hoop = [-1, 1].map((s) => turn([[0.117, s * 0.126], [0.158, s * 0.126], [0.158, s * 0.158, 0.004], [0.117, s * 0.158, 0.004]], 48));
    const needleSpin = each(() => {
      const r = new T.InstancedMesh(rollGeo, mat('steel'), rollers), b = new T.InstancedMesh(barGeo, mat('brass'), rollers);
      for (let i = 0; i < rollers; i++) {
        const a = (i * TAU) / rollers, h = a + Math.PI / rollers;
        r.setMatrixAt(i, m4.makeTranslation(...polar(rm, a), 0));
        b.setMatrixAt(i, m4.makeRotationZ(h).setPosition(...polar(rm, h), 0));
      }
      r.castShadow = b.castShadow = r.receiveShadow = b.receiveShadow = true;
      return [r, b, mesh(hoop[0], 'brass'), mesh(hoop[1], 'brass')];
    });
    const needles = item('carrier', ...needleSpin);
    const pinShape = turn([[0.028, -0.334], [0.11, -0.334, 0.014], [0.11, 0.334, 0.014], [0.028, 0.334, 0.008]], 48);
    const pinAt = each(() => mesh(pinShape, 'steel')), pins = item('carrier', ...pinAt);
    const washGeo = turn([[0.113, -0.013], [0.2, -0.013, 0.004], [0.2, 0.013, 0.004], [0.113, 0.013]], 48);
    const washAt = [0.197, -0.197].map((z) => each(() => { const o = mesh(washGeo, 'bronze'); o.position.z = z; return o; }));
    const washers = washAt.map((w) => item('carrier', ...w));

    /* ---------- retaining rings and keys ---------- */
    const clip = (member, r, t, w, z, inside) => { const o = mesh(circlip(r, t, w, inside), 'blackOxide'); o.position.z = z; o.rotation.z = Math.PI / 2; return item(member, o); };
    const clips = [clip('ring', 0.25, 0.014, 0.036, 0.588, true), clip('sun', 0.115, 0.014, 0.036, 0.588), clip('sun', 0.125, 0.016, 0.034, -0.222), clip('carrier', 0.27, 0.018, 0.05, -0.855)];
    const keyMesh = [[0.071, 0.137, 0.061, 0.35, 0.94], [0.089, 0.155, kw - 0.001, 0.29, 0], [0.17, 0.275, 0.119, 0.39, -1.22]].map(([a, b, w, l, z]) => { const o = mesh(keyGeo(a, b, w, l), 'darkSteel'); o.position.z = z; return o; });
    const keys = [item('sun', keyMesh[0]), item('sun', keyMesh[1]), item('carrier', keyMesh[2])];

    /* ---------- the tooth-count set: everything that depends on it is rebuilt here ---------- */
    let zs = 24, zp = 24;
    const swap = (o, g) => { o.geometry.dispose(); o.geometry = g; };
    const carrierOutline = (a, band, pinBoss, postBoss) => {   // hub band blended into six bosses
      const s = new T.Shape(), n = 288, k = 0.14;
      const c = Array.from({ length: 6 }, (_, j) => [...polar(a, (j * TAU) / 6), j % 2 ? postBoss : pinBoss]);
      const f = (x, y) => c.reduce((d, [cx, cy, r]) => { const e = Math.hypot(x - cx, y - cy) - r, h = Math.max(0, k - Math.abs(d - e)) / k; return Math.min(d, e) - (h * h * k) / 4; }, Math.hypot(x, y) - band);
      for (let i = 0; i < n; i++) {
        const t = (i / n) * TAU;
        let r = a + 0.3;
        while (r > band && f(...polar(r, t)) > 0) r -= 0.004;
        for (let j = 0, h = 0.004; j < 12; j++) { h /= 2; f(...polar(r + h, t)) < 0 && (r += h); }
        i ? s.lineTo(...polar(r, t)) : s.moveTo(...polar(r, t));
      }
      s.closePath();
      return s;
    };
    const regen = (sunTeeth) => {
      zs = sunTeeth; zp = (ZR - zs) / 2;
      const a = ((zs + zp) * M) / 2, pinA = ringOf(N, a), postA = ringOf(N, a, Math.PI / N);

      /* Sun: a half-pitch offset is needed when zp is even, so a planet that fits the sun also fits the ring */
      const s = kit.toShape(teeth({ z: zs, phase: zp % 2 ? 0 : Math.PI / zs }));
      const h = new T.Path(), b = 0.1265, ka = Math.asin(kw / 2 / b);
      for (let i = 0; i <= 48; i++) { const p = polar(b, LG.lerp(TAU - ka, ka, i / 48)); i ? h.lineTo(...p) : h.moveTo(...p); }
      h.lineTo(0.157, kw / 2); h.lineTo(0.157, -kw / 2); h.closePath();
      s.holes.push(h);
      swap(sunMesh, slab(s, -0.2, 0.2, 0.007, 32));
      const sr = ((zs - 2.5) * M) / 2;
      sunTick.children[0].scale.x = sr - 0.175; sunTick.children[0].position.x = (sr + 0.175) / 2;
      sunTick.rotation.z = (Math.round(zs / 4) * TAU) / zs + (zp % 2 ? 0 : Math.PI / zs);

      /* Planet: toothed rim and a turned core, relieved between rim and hub where there is room */
      const rf = ((zp - 2.5) * M) / 2, rimIn = Math.max(0.2, rf - 2.6 * M);
      const room = rimIn - 0.215, ps = kit.toShape(teeth({ z: zp })); ps.holes.push(circle(rimIn));
      const pg = slab(ps, -0.18, 0.18, 0.007, 32);
      const deep = room > 0.03 ? 0.09 : 0, hub = deep ? 0.215 : rimIn;
      const cg = turn(deep
        ? [[0.165, -0.18, 0.008], [hub, -0.18, 0.006], [hub + 0.012, -0.18 + deep], [rimIn + 0.002, -0.18 + deep], [rimIn + 0.002, 0.18 - deep], [hub + 0.012, 0.18 - deep], [hub, 0.18, 0.006], [0.165, 0.18, 0.008]]
        : [[0.165, -0.18, 0.008], [rimIn + 0.0005, -0.18], [rimIn + 0.0005, 0.18], [0.165, 0.18, 0.008]], 72);
      planetTeeth.forEach((o, i) => { if (!i) o.geometry.dispose(); o.geometry = pg; });
      planetCore.forEach((o, i) => { if (!i) o.geometry.dispose(); o.geometry = cg; });
      planetTick.forEach((t) => { const c = t.children[0], r0 = rimIn + 0.012, r1 = (zp * M) / 2 + 0.6 * M; c.scale.x = r1 - r0; c.position.x = (r0 + r1) / 2; });

      /* Carrier plates */
      const bore = ((zs + 2) * M) / 2 + 0.03;
      const fs = carrierOutline(a, bore + 0.1, 0.18, 0.12), rs = carrierOutline(a, a - 0.02, 0.2, 0.15);
      fs.holes.push(circle(bore), ...holes(pinA.map(([x, y]) => [0.1115, x, y])), ...holes(postA.map(([x, y]) => [0.06, x, y])));
      rs.holes.push(circle(0.22), ...holes(pinA.map(([x, y]) => [0.1115, x, y])));
      swap(frontPlate, slab(fs, 0.215, 0.335, 0.012, 48));
      swap(rearPlate, slab(rs, -0.335, -0.215, 0.012, 48));

      const put = (o, [x, y]) => { o.position.x = x; o.position.y = y; };
      [planetSpin, needleSpin, pinAt, ...washAt].forEach((set) => set.forEach((o, i) => put(o, pinA[i])));
      [posts, seats, oneScrew].forEach((set) => set.forEach((o, i) => put(o, postA[i])));
      geom.a = a; geom.pin = pinA; geom.post = postA;
    };
    const geom = {};

    /* ---------- kinematics ----------
       Willis: zs (ws - wc) = -zr (wr - wc). Only the sun and ring angles are integrated; the carrier and planet
       angles are derived from them, so no mesh can ever drift out of phase. */
    const MODES = {
      ring: { held: 'ring', in: 'sun', out: 'carrier' },
      carrier: { held: 'carrier', in: 'sun', out: 'ring' },
      sun: { held: 'sun', in: 'ring', out: 'carrier' },
    };
    const NAMES = { sun: 'Sun', carrier: 'Carrier', ring: 'Ring' };
    let mode = 'ring', rpm = 14, moving = false;
    const now = { sun: 0, carrier: 0, ring: 0 }, ang = { sun: 0, ring: 0, carrier: 0 };
    const speeds = () => {                         // steady speeds in rpm, positive = anticlockwise seen from the input end
      const w = { sun: 0, carrier: 0, ring: 0 }, m = MODES[mode];
      w[m.in] = rpm;
      if (m.held === 'ring') w.carrier = (zs * w.sun) / (zs + ZR);
      if (m.held === 'carrier') w.ring = (-zs * w.sun) / ZR;
      if (m.held === 'sun') w.carrier = (ZR * w.ring) / (zs + ZR);
      return w;
    };
    const pose = () => {
      ang.carrier = (zs * ang.sun + ZR * ang.ring) / (zs + ZR);
      for (const k in members) members[k].forEach((g) => { g.rotation.z = ang[k]; });
      const rel = ((ang.carrier - ang.sun) * zs) / zp;          // planet turn relative to its carrier
      planetSpin.forEach((g, i) => { const f = (i * TAU) / N; g.rotation.z = f + Math.PI - Math.PI / zp + rel + (f * zs) / zp + (zp % 2 ? 0 : -Math.PI / zp); });
      /* cages run at the pure-rolling speed between their races */
      needleSpin.forEach((g) => { g.rotation.z = (rel * (rm + rn)) / (2 * rm); });
      const cage = (b, inner, ri, ro) => { const D = ri + ro, d = (ro - ri) * 0.58, x = inner - ang.ring; b.userData.inner.rotation.z = x; b.userData.orbit.rotation.z = (x * (1 - d / D)) / 2; };
      cage(inBrg, ang.sun, 0.115, 0.25);
      outBrg.forEach((b) => cage(b, ang.carrier, 0.27, 0.48));
    };

    /* ---------- parts list, in order along the axis from the input end ---------- */
    const parts = [
      { name: 'Flange screws', note: 'M6 cap screws, clamp cover, ring and housing', qty: 12, nodes: flangeScrews, explode: [0, 0, 4.15], phase: [0, 0.5], anchor: [...polar(RB, (-TAU * 5) / 24), 0.44] },
      { name: 'Shaft seals', note: 'Nitrile lip seals, input and output', qty: 2, nodes: [sealIn, sealOut], explode: (n, j) => [0, 0, j ? -4.25 : 4.75], phase: [0, 0.55], anchor: [0, 0.2, 0.65] },
      { name: 'Retaining rings', note: 'Spring steel, hold bearings and sun', qty: 4, nodes: clips, explode: (n, j) => (j === 2 ? null : [0, 0, [4.35, 4.5, 0, -3.75][j]]), phase: [0.05, 0.6], anchorNode: clips[3], anchor: [...polar(0.3, 2.4), -0.855] },
      { name: 'Input bearing', note: 'Deep-groove ball bearing', nodes: inputBearing, explode: [0, 0, 4.1], phase: [0.05, 0.65], anchor: [0, 0.2, 0.57] },
      { name: 'Skeleton cover', note: 'Windows left open to show the mesh', nodes: cover, explode: [0, 0, 3.4], phase: [0.05, 0.7], anchor: [...polar(1.28, -1.0), 0.6] },
      { name: 'Input shaft', note: 'Alloy steel, drives the sun', nodes: shaft, explode: [0, 0, 1.75], phase: [0.15, 0.85], anchor: [0, 0.1, 0.72] },
      { name: 'Keys', note: 'Parallel keys, input, sun and output', qty: 3, nodes: keys, explode: (n, j) => [0, 0, [1.75, 1.75, -1.15][j]], phase: [0.15, 0.85], anchor: [0, 0, 0.94] },
      { name: 'Front carrier plate', note: 'Supports the outer pin ends, held by three M4 screws', nodes: [front, carrierScrews], explode: (n, j) => [0, 0, j ? 3.0 : 2.72], phase: [0.15, 0.85] },
      { name: 'Planet pins', note: 'Hardened, pressed into both plates', qty: 3, nodes: pins, explode: [0, 0, 2.0], phase: [0.25, 0.95] },
      { name: 'Needle bearings', note: 'Caged rollers running on the pins', qty: 3, nodes: needles, explode: [0, 0, 1.42], phase: [0.3, 1] },
      { name: 'Thrust washers', note: 'Bronze, one each side of a planet', qty: 6, nodes: washers, explode: (n, j) => [0, 0, j ? 0.68 : 1.02], phase: [0.3, 1] },
      { name: 'Planet gears', note: 'Mesh with the sun and the ring at once', qty: 3, nodes: planets, explode: [0, 0, 0.86], phase: [0.3, 1] },
      { name: 'Sun gear', note: 'Keyed to the input shaft', nodes: sun, explode: [0, 0, 0.86], phase: [0.3, 1] },
      { name: 'Ring gear', note: '72 internal teeth, bolted into the case', nodes: ring, explode: [0, 0, 0], anchor: [...polar(1.56, 2.35), 0.24] },
      { name: 'Dowel pins', note: 'Locate cover, ring and housing', qty: 2, nodes: dowels, explode: [0, 0, 0.56], phase: [0.2, 0.8] },
      { name: 'Pilot bush', note: 'Bronze, steadies the free end of the shaft', nodes: bush, explode: [0, 0, 1.545], phase: [0.15, 0.85], anchor: [0, 0.1, -0.3] },
      { name: 'Carrier and output shaft', note: 'Rear plate, posts and shaft in one piece', nodes: carrier, explode: [0, 0, -1.15], phase: [0.15, 0.9], anchor: [0, 0.2, -1.2] },
      { name: 'Output bearings', note: 'Deep-groove pair on the output shaft', qty: 2, nodes: outputBearings, explode: (n, j) => [0, 0, j ? -3.35 : -2.45], phase: [0.08, 0.75], anchor: [...polar(0.44, 1.75), -0.39] },
      { name: 'Rear housing', note: 'Ribbed casting, carries the output bearings', nodes: housing, explode: [0, 0, -2.85], phase: [0.08, 0.75], anchor: [...polar(1.56, 1.2), -0.3] },
      { name: 'Output seal cap', note: 'Traps the rear bearing, held by six M3 screws', nodes: [cap, capScrews], explode: (n, j) => [0, 0, j ? -4.5 : -4.05], phase: [0.04, 0.6], anchor: [0, 0.6, -0.95] },
    ];
    /* The opened axis runs from bottom left to top right, so the empty corners hold the balloons:
       input-end parts are labeled at lower right, output-end parts at upper left. */
    const upper = ['Retaining rings', 'Thrust washers', 'Planet gears', 'Ring gear', 'Dowel pins', 'Carrier and output shaft', 'Output bearings', 'Rear housing', 'Output seal cap'];
    parts.forEach((p) => { p.side = upper.includes(p.name) ? 'left' : 'right'; });
    const byName = Object.fromEntries(parts.map((p) => [p.name, p]));
    const anchors = () => {                        // balloon points that move with the pin circle
      const at = (name, x, y, z) => { byName[name].anchor = [x, y, z]; }, low = (r) => polar(r, (TAU * 2) / 3), high = (r) => polar(r, TAU / 3);
      at('Front carrier plate', ...polar(geom.a + 0.1, -Math.PI / 3), 0.33);
      at('Planet pins', ...low(geom.a + 0.08), 0.2); at('Needle bearings', ...low(geom.a + 0.14), 0.14);
      at('Thrust washers', ...high(geom.a + 0.18), 0.2); at('Planet gears', ...high(geom.a + 0.3), 0.1);
      at('Sun gear', ...polar((zs * M) / 2, -1.2), 0.2);
      at('Dowel pins', ...dowel[1], 0.2);
    };

    /* ---------- framing: as it opens, the assembly turns side-on and shrinks to stay in view ----------
       The drive runs down as the parts separate, then coasts to a drawing pose with the pins at 0, 120 and
       240 degrees, so every balloon points at its part. */
    const floor = scene.children.find((o) => o.material?.isShadowMaterial);
    let lastK = 0, ui = null;
    const drive = (k) => 1 - LG.smooth((k - 0.15) / 0.45);
    const coast = (dt) => {
      const third = TAU / N, c = -(ang.carrier - Math.round(ang.carrier / third) * third) * (1 - Math.exp(-dt * 4));
      if (mode === 'sun') ang.ring += (c * (zs + ZR)) / ZR; else ang.sun += (c * (zs + ZR)) / zs;
    };
    const onExplode = (k) => {
      const s = LG.smooth(k / 0.62), tall = view.clientHeight > view.clientWidth * 1.05;   // ahead of the parts, so nothing leaves the frame
      rig.rotation.set(0.1 * s, LG.lerp(-0.5, -0.98, s), 0, 'YXZ');
      root.rotation.z = LG.lerp(0, tall ? 0.68 : 0.36, s);
      root.scale.setScalar(LG.lerp(tall ? 1.55 : 1.2, tall ? 0.7 : 0.56, s));
      root.position.set((tall ? 0.22 : 0.42) * s, 0.5 * s, 0);
      if (floor) floor.material.opacity = 0.45 * (1 - s);
      if (!stage.playing && k > 0.4) { coast(Math.abs(k - lastK) * 6); pose(); }
      lastK = k;
      if (ui) ui.stop.hidden = k < 0.6;
      clips[2].userData.spin.position.z = 0.62 * LG.smooth((k - 0.3) / 0.7);     // the ring behind the sun leaves with it, later than the outer rings
      const lift = LG.smooth((k - 0.45) / 0.45);
      keyMesh.forEach((o, i) => { o.position.x = lift * [0.26, 0.3, 0.42][i]; });
    };
    new ResizeObserver(() => { onExplode(stage.k); stage.invalidate(); }).observe(view);

    regen(zs); anchors(); pose(); onExplode(0);

    /* ---------- panel: speed diagram (the lever analogy used for epicyclic trains) ---------- */
    const fmt = (v, d = 1) => { const s = Math.abs(v).toFixed(d); return (v < 0 && +s !== 0 ? '\u2212' : '') + s; };
    const drawLever = () => {
      if (!ui) return;
      const X = { sun: 44, ring: 304 }, W = speeds(), m = MODES[mode], y = (v) => 118 - (v / rpm) * 92;
      X.carrier = LG.lerp(X.sun, X.ring, ZR / (ZR + zs));
      ui.line.setAttribute('d', `M${X.sun} ${y(W.sun)}L${X.ring} ${y(W.ring)}`);
      for (const k in X) {
        const u = ui[k];
        u.post.setAttribute('d', `M${X[k]} 18V172`);
        u.dot.setAttribute('cx', X[k]); u.dot.setAttribute('cy', y(W[k]));
        u.dot.setAttribute('class', 'gearbox-dot ' + (k === m.held ? 'held' : k === m.out ? 'out' : 'in'));
        [u.name, u.rpm, u.role].forEach((t) => t.setAttribute('x', X[k]));
        u.rpm.textContent = fmt(W[k]);
        u.role.textContent = k === m.held ? 'held' : k === m.in ? 'in' : 'out';
      }
      ui.note.textContent = `Speeds in rpm. The three always lie on one straight line, and the tooth counts set the spacing of the posts. (${zs} + ${ZR}) ÷ ${N} = ${(zs + ZR) / N}, a whole number, so ${N} planets fit at equal spacing.`;
    };

    const ctl = {
      parts,
      controls: [
        { type: 'seg', id: 'held', label: 'Held still', options: [['ring', 'Ring'], ['carrier', 'Carrier'], ['sun', 'Sun']], value: mode, on: (v) => { mode = v; refresh(); } },
        { type: 'seg', id: 'teeth', label: 'Teeth: sun / planet / ring', options: SETS.map((z) => [z, `${z} / ${(ZR - z) / 2} / ${ZR}`]), value: zs,
          on: (v) => { regen(+v); ang.sun = ang.ring = 0; anchors(); pose(); refresh(); } },
        { type: 'range', id: 'speed', label: 'Input speed', min: 2, max: 40, step: 1, value: rpm, format: (v) => v + ' rpm', on: (v) => { rpm = v; refresh(); } },
      ],
      readouts: [
        { id: 'path', label: 'Power path' }, { id: 'ratio', label: 'Ratio' }, { id: 'out', label: 'Output speed' },
        { id: 'dir', label: 'Output direction' }, { id: 'torque', label: 'Torque multiplication, ignoring losses' }, { id: 'react', label: 'Torque on the held part' },
      ],
      onReady: () => refresh(),
      onExplode,
      update(dt) {
        const to = speeds(), k = moving ? 1 - Math.exp(-dt * 5) : 1;   // ease between power paths; any blend still satisfies Willis
        moving = true;
        now.sun += (to.sun - now.sun) * k; now.ring += (to.ring - now.ring) * k;
        const run = drive(stage.k) * RPM * dt;
        ang.sun += now.sun * run; ang.ring += now.ring * run;
        if (!run) coast(dt);
        pose();
      },
      panel(el) {
        const st = document.createElement('style');
        st.textContent = `.gearbox-lever{margin-top:26px;max-width:440px}.gearbox-lever svg{display:block;width:100%;height:auto;overflow:visible}
          .gearbox-lever text{font:400 14px var(--font);fill:var(--fg);text-anchor:middle;font-variant-numeric:tabular-nums}.gearbox-lever .nm{font-weight:600}.gearbox-lever .rl{fill:var(--mut)}
          .gearbox-lever .zero,.gearbox-lever .post{fill:none;stroke:var(--fg);stroke-width:1;opacity:.45}.gearbox-lever .zero{stroke-dasharray:3 4}
          .gearbox-lever .bar{fill:none;stroke:var(--fg);stroke-width:3;stroke-linecap:round}
          .gearbox-dot{stroke:var(--fg);stroke-width:2.5;fill:var(--fg)}.gearbox-dot.held{fill:var(--g)}.gearbox-dot.out{fill:var(--roe)}
          .gearbox-lever p{font-size:.86rem;line-height:1.45;color:var(--mut);margin-top:8px}.panel .opts label[for^='gearbox-teeth']{flex:1 0 40%}.panel .gearbox-lever h4{margin:0 0 6px}`;
        const NS = 'http://www.w3.org/2000/svg', svg = document.createElementNS(NS, 'svg');
        svg.setAttribute('viewBox', '0 0 348 234'); svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', 'Speed diagram for the sun, carrier and ring');
        const add = (tag, cls, at = {}, text) => { const e = document.createElementNS(NS, tag); e.setAttribute('class', cls); for (const k in at) e.setAttribute(k, at[k]); if (text) e.textContent = text; svg.append(e); return e; };
        add('path', 'zero', { d: 'M8 118H340' });
        add('text', 'rl', { x: 340, y: 111, style: 'text-anchor:end' }, '0');
        ui = {};
        for (const k of ['sun', 'carrier', 'ring']) ui[k] = { post: add('path', 'post') };
        ui.line = add('path', 'bar');
        for (const k of ['sun', 'carrier', 'ring']) Object.assign(ui[k], { dot: add('circle', '', { r: 6 }), name: add('text', 'nm', { y: 192 }, NAMES[k]), rpm: add('text', '', { y: 210 }), role: add('text', 'rl', { y: 228 }) });
        ui.note = LG.h('p'); ui.stop = LG.h('p', { hidden: true }, 'The drive stops while the gearbox is apart. Put it back together to see it turn.');
        el.append(st, LG.h('div', { class: 'gearbox-lever' }, LG.h('h4', {}, 'Speed diagram'), svg, ui.note, ui.stop));
        drawLever();
      },
    };
    function refresh() {
      const w = speeds(), m = MODES[mode], ratio = w[m.in] / w[m.out], write = (k, v) => ctl.write?.(k, v);
      write('path', `${NAMES[m.in]} in, ${NAMES[m.out].toLowerCase()} out`);
      write('ratio', Math.abs(ratio).toFixed(2) + ' : 1');
      write('out', Math.abs(w[m.out]).toFixed(1) + ' rpm');
      write('dir', ratio > 0 ? 'Same as input' : 'Reversed');
      write('torque', '× ' + Math.abs(ratio).toFixed(2));
      write('react', `${Math.abs(ratio - 1).toFixed(2)} × input`);   // the three external torques sum to zero
      const lab = panel.querySelector('label[for="gearbox-speed"]');
      if (lab) lab.firstChild.textContent = `Input speed, ${m.in === 'ring' ? 'ring and case' : 'sun shaft'}`;
      drawLever();
    }
    return ctl;
  },
});

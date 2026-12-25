/* Machine-element kit: materials and parametric standard parts shared by the demos.
   Axis convention: every rotational part is built around +Z and centered on z = 0. */
(() => {
  const LG = (window.LG = window.LG || {});

  LG.makeKit = (T) => {
    const cache = {};
    const std = (o) => new T.MeshStandardMaterial(o);
    const defs = {
      steel: () => std({ color: 0xc4c7ca, metalness: 1, roughness: 0.3 }),
      darkSteel: () => std({ color: 0x5b5e62, metalness: 1, roughness: 0.38 }),
      blackOxide: () => std({ color: 0x2b2c2e, metalness: 0.85, roughness: 0.45 }),
      aluminum: () => std({ color: 0xdfe1e2, metalness: 0.95, roughness: 0.42 }),
      brass: () => std({ color: 0xd2a850, metalness: 1, roughness: 0.28 }),
      bronze: () => std({ color: 0xa9713f, metalness: 1, roughness: 0.36 }),
      copper: () => std({ color: 0xc9713f, metalness: 1, roughness: 0.32 }),
      roe: () => std({ color: 0xff5a1f, metalness: 0, roughness: 0.52 }),       // the site's accent, as printed plastic
      bone: () => std({ color: 0xe9e6df, metalness: 0, roughness: 0.6 }),
      graphite: () => std({ color: 0x2f2e2d, metalness: 0.1, roughness: 0.62 }),
      rubber: () => std({ color: 0x1d1c1c, metalness: 0, roughness: 0.9 }),
      pcb: () => std({ color: 0x21463a, metalness: 0.1, roughness: 0.55 }),
      clear: () => new T.MeshPhysicalMaterial({ color: 0xffffff, metalness: 0, roughness: 0.06, transparent: true, opacity: 0.28, side: T.DoubleSide, depthWrite: false }),
    };
    const mat = (n) => (cache[n] = cache[n] || defs[n]());
    const mesh = (g, m) => { const o = new T.Mesh(g, typeof m === 'string' ? mat(m) : m); o.castShadow = o.receiveShadow = true; return o; };

    /* extrude a T.Shape along Z, centered, with a small machined edge break */
    const extrude = (shape, depth, bevel = 0.02, curveSegments = 24) => {
      const b = Math.min(bevel, depth / 3);
      const g = new T.ExtrudeGeometry(shape, { depth: depth - 2 * b, bevelEnabled: b > 0, bevelThickness: b, bevelSize: b, bevelOffset: -b, bevelSegments: 2, curveSegments });
      g.translate(0, 0, -(depth - 2 * b) / 2);
      return g;
    };
    const circle = (r, x = 0, y = 0) => { const p = new T.Path(); p.absarc(x, y, r, 0, Math.PI * 2, true); return p; };
    const disc = (r, holes = []) => { const s = new T.Shape(); s.absarc(0, 0, r, 0, Math.PI * 2, false); s.holes.push(...holes); return s; };
    /* solid of revolution about Z from [radius, z] points */
    const lathe = (pts, seg = 96, a0 = 0, sweep = Math.PI * 2) => {
      const g = new T.LatheGeometry(pts.map(([r, z]) => new T.Vector2(r, z)), seg, a0, sweep);
      g.rotateX(Math.PI / 2);
      return g;
    };
    const cyl = (r, l, seg = 48) => { const g = new T.CylinderGeometry(r, r, l, seg); g.rotateX(Math.PI / 2); return g; };

    /* True involute spur profile, counter-clockwise, one tooth centered on +X.
       grow = true swaps addendum and dedendum: use it as the hole that cuts an internal ring gear. */
    const gearPoints = ({ m, z, alpha = 20, backlash = 0.02, grow = false, steps = 9 }) => {
      const a = (alpha * Math.PI) / 180, rp = (m * z) / 2, rb = rp * Math.cos(a);
      const ra = rp + (grow ? 1.25 : 1) * m, rf = rp - (grow ? 1 : 1.25) * m;
      const inv = (x) => Math.tan(x) - x, half = Math.PI / (2 * z) + ((grow ? 1 : -1) * backlash * m) / (2 * rp);
      const th = (r) => half + inv(a) - inv(Math.acos(Math.min(1, rb / r)));
      const r0 = Math.max(rf, rb), pts = [];
      for (let i = 0; i < z; i++) {
        const c = (i * 2 * Math.PI) / z, P = (r, t) => pts.push([r * Math.cos(c + t), r * Math.sin(c + t)]);
        const pitch = Math.PI / z;
        P(rf, -pitch);
        if (rf < rb) P(rf, -th(r0) - 0.0005);
        for (let k = 0; k <= steps; k++) { const r = r0 + ((ra - r0) * k) / steps; P(r, -th(r)); }
        P(ra, 0);
        for (let k = steps; k >= 0; k--) { const r = r0 + ((ra - r0) * k) / steps; P(r, th(r)); }
        if (rf < rb) P(rf, th(r0) + 0.0005);
      }
      return pts;
    };
    const toShape = (pts, C = T.Shape) => { const s = new C(); pts.forEach(([x, y], i) => (i ? s.lineTo(x, y) : s.moveTo(x, y))); s.closePath(); return s; };
    const gear = ({ width = 1, bore = 0, bevel = 0.02, holes = [], ...p }) => {
      const s = toShape(gearPoints(p));
      if (bore) s.holes.push(circle(bore));
      s.holes.push(...holes);
      return extrude(s, width, bevel);
    };
    const ringGear = ({ width = 1, outer, bevel = 0.02, holes = [], ...p }) => extrude(disc(outer, [toShape(gearPoints({ ...p, grow: true }), T.Path), ...holes]), width, bevel, 96);

    /* deep-groove ball bearing: outer race, inner race, balls, cage. userData.inner spins with the shaft. */
    const bearing = ({ ri, ro, w, balls = 9 }) => {
      const g = new T.Group(), rm = (ri + ro) / 2, rb = (ro - ri) * 0.29, land = (ro - ri) * 0.27, c = w * 0.06, n = 10;
      const groove = (sgn, r) => Array.from({ length: n + 1 }, (_, i) => { const zz = -rb * 0.8 + (1.6 * rb * i) / n; return [rm + sgn * Math.max(Math.abs(r - rm), Math.sqrt(rb * rb * 1.04 - zz * zz)), zz]; });
      const outer = [[ro - c, -w / 2], [ro, -w / 2 + c], [ro, w / 2 - c], [ro - c, w / 2], [ro - land, w / 2], ...groove(1, ro - land).reverse(), [ro - land, -w / 2], [ro - c, -w / 2]];
      const inner = [[ri + land, -w / 2], ...groove(-1, ri + land), [ri + land, w / 2], [ri + c, w / 2], [ri, w / 2 - c], [ri, -w / 2 + c], [ri + c, -w / 2], [ri + land, -w / 2]];
      const race = mat('steel').clone(); race.side = T.DoubleSide;
      const spin = new T.Group();
      g.add(mesh(lathe(outer), race));
      spin.add(mesh(lathe(inner), race));
      const orbit = new T.Group(), bg = new T.SphereGeometry(rb, 20, 14);
      for (let i = 0; i < balls; i++) { const b = mesh(bg, 'steel'), t = (i * 2 * Math.PI) / balls; b.position.set(rm * Math.cos(t), rm * Math.sin(t), 0); orbit.add(b); }
      const cage = mesh(new T.TorusGeometry(rm, rb * 0.28, 8, 72), 'brass'); cage.position.z = rb * 0.55;
      orbit.add(cage);
      g.add(spin, orbit);
      g.userData = { inner: spin, orbit };
      return g;
    };

    /* socket head cap screw, head toward +Z, seating face at z = 0, shank toward -Z */
    const capScrew = ({ d, l, material = 'blackOxide' }) => {
      const g = new T.Group(), R = d * 0.78, hex = new T.Path();
      for (let i = 0; i < 6; i++) { const t = (i * Math.PI) / 3; i ? hex.lineTo(d * 0.46 * Math.cos(t), d * 0.46 * Math.sin(t)) : hex.moveTo(d * 0.46, 0); }
      hex.closePath();
      const head = mesh(extrude(disc(R, [hex]), d, d * 0.07), material); head.position.z = d / 2;
      const web = mesh(cyl(R * 0.9, d * 0.45, 32), material); web.position.z = d * 0.25;
      const n = 5, pts = [[0, 0], [d / 2, 0], [d / 2, -l * 0.35]], N = Math.round((l * 0.62) / (d * 0.18));
      for (let i = 0; i < N; i++) { const zz = -l * 0.35 - i * d * 0.18; pts.push([d / 2, zz - d * 0.05], [d * 0.43, zz - d * 0.13]); }
      pts.push([d * 0.4, -l], [0, -l]);
      const sm = mat(material).clone(); sm.side = T.DoubleSide;
      g.add(head, web, mesh(lathe(pts, 24), sm));
      return g;
    };
    const washer = ({ d, material = 'steel' }) => mesh(extrude(disc(d * 1.05, [circle(d * 0.54)]), d * 0.18, d * 0.03), material);

    return { mat, mesh, extrude, circle, disc, lathe, cyl, gearPoints, toShape, gear, ringGear, bearing, capScrew, washer };
  };
})();

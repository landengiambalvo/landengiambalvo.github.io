/* Loads the meshes exported from my SolidWorks files (js/cad/*.js) and turns them into three.js parts.
   Everything is kept in millimeters; viewers scale the whole scene. */
(() => {
  const LG = window.LG, got = {}, geos = {};

  /* The model files are plain scripts, so the page also works when opened straight from a folder. */
  LG.need = (src) => (got[src] ??= new Promise((ok, no) => {
    const s = document.createElement('script');
    s.src = src; s.onload = ok; s.onerror = () => no(new Error('Could not load ' + src));
    document.head.append(s);
  }));

  LG.bytes = (b64) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)).buffer;
  LG.unpack = (m, b64) => {
    const a = new Uint16Array(LG.bytes(b64)), f = new Float32Array(a.length);
    for (let i = 0; i < a.length; i++) f[i] = m.o[i % 3] + m.s * a[i];
    return f;
  };

  LG.geo = (name) => {
    if (geos[name]) return geos[name];
    const T = LG.T, m = LG.cad[name], g = new T.BufferGeometry(), e = new T.BufferGeometry();
    g.setAttribute('position', new T.BufferAttribute(LG.unpack(m, m.p), 3));
    g.setAttribute('normal', new T.BufferAttribute(new Int8Array(LG.bytes(m.n)), 3, true));
    g.setIndex(new T.BufferAttribute(m.wide ? new Uint32Array(LG.bytes(m.i)) : new Uint16Array(LG.bytes(m.i)), 1));
    e.setAttribute('position', new T.BufferAttribute(LG.unpack(m, m.e), 3));
    return (geos[name] = { mesh: g, edges: e, info: m });
  };

  /* One CAD part, shaded with crisp model edges. */
  LG.part = (name, opts = {}) => {
    const T = LG.T, g = LG.geo(name), o = new T.Group();
    const mat = opts.material || new T.MeshStandardMaterial({ color: opts.color ?? 0xf4511a, roughness: opts.roughness ?? 0.5, metalness: 0,
      polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
    const mesh = new T.Mesh(g.mesh, mat);
    mesh.castShadow = mesh.receiveShadow = opts.shadow !== false;
    o.add(mesh);
    if (opts.edges !== false) o.add(new T.LineSegments(g.edges, new T.LineBasicMaterial({ color: opts.edge ?? 0x431302, transparent: true, opacity: opts.edgeOpacity ?? 0.75 })));
    o.userData = { mesh, info: g.info };
    return o;
  };

  /* A burrower frame with its cap, assembled the way the parts mate. userData.pose(k): 0 closed, 1 open. */
  // The three test frames share the slim hub (9 mm, same bore), so they take its cap.
  const CAP = { p2: 'p2c', p3: 'p3c', p3v: 'p3c', csa1: 'csa1c', csa2: 'csa2c', csa3: 'csa3c', csa4: 'csa4c', split: 'splitc', lock0: 'lockc', lock3: 'lockc', lock4: 'lockc', lock6: 'lockc', lock8: 'lockc', slim3: 'slimc', slim6: 'slimc', slim8: 'slimc', short: 'slimc', regular: 'slimc', long: 'slimc' };
  const HUB = 26.5, SPLIT = 33.87;   // mm: frame height, and how far apart the two shell halves sit in their file
  LG.frame = (key, { cap = true } = {}) => {
    const T = LG.T, g = new T.Group(), u = g.userData, { smooth } = LG;
    u.key = key; u.opens = false; u.pose = () => {};
    let halves = null;
    if (key === 'split') {
      const a = LG.part('splitA'), b = LG.part('splitB'), s2 = Math.SQRT1_2;
      g.add(a, b);
      u.info = { area: LG.cad.splitA.area + LG.cad.splitB.area, size: [30, HUB, 30], o: [-15, 0, -15] };
      u.opens = true;
      u.pose = halves = (k) => { const s = smooth(k) * 11 * s2; a.position.set(s, 0, s - SPLIT); b.position.set(-s, 0, -s); };
      halves(0);
    } else { g.add(LG.part(key)); u.info = LG.cad[key]; }
    const top = u.top = u.info.o[1] + u.info.size[1];     // the slim-hub frames are 26 mm tall, the rest 26.5
    const c = cap && CAP[key];
    if (!c) return g;
    const p = LG.part(c, { color: 0xd8d4cc, edge: 0x3b3833 }), m = new T.Group();
    m.add(p); g.add(m); u.opens = true;
    if (c === 'lockc') {                       // collar points down into the frame, tab lined up with the entry slot
      const line = around('lockc', 8.9, 11.6) + around(key, 26.4, 26.6);
      p.position.y = 11.5; u.top = HUB + 6.5;
      u.pose = (k) => { p.rotation.set(Math.PI, line + 1.35 * (1 - smooth(k / 0.35)), 0); m.position.y = HUB - 5 + smooth((k - 0.3) / 0.7) * 10.5; };
    } else {
      if (c.startsWith('csa')) {
        const b = LG.geo(c).mesh; b.computeBoundingBox(); const q = b.boundingBox;
        p.rotation.x = Math.PI; p.position.set(-(q.min.x + q.max.x) / 2, 6.5, (q.min.z + q.max.z) / 2); u.top = top + 6.5;
      } else { p.rotation.x = -Math.PI / 2; u.top = top + LG.cad[c].size[2]; }   // these caps are modeled on the z axis
      u.pose = (k) => { m.position.y = top + smooth(halves ? k / 0.6 : k) * 9; halves?.((k - 0.3) / 0.7); };   // the split shell loses its cap first, then parts
    }
    u.pose(0);
    return g;
  };
  /* mean direction of the vertices on the 6 mm tab / slot radius between two heights */
  function around(name, lo, hi) {
    const p = LG.geo(name).mesh.attributes.position; let x = 0, z = 0;
    for (let i = 0; i < p.count; i++) { const y = p.getY(i), r = Math.hypot(p.getX(i), p.getZ(i)); if (y > lo && y < hi && r > 5.9 && r < 6.1) { x += p.getX(i); z += p.getZ(i); } }
    return Math.atan2(z, x);
  }

  /* Keeps an HTML label glued to a point in the scene. Call the returned function after each render. */
  LG.pins = (st, list) => {
    const v = new LG.T.Vector3();
    return () => {
      for (const p of list) {
        v.copy(p.at()).project(st.camera);
        let x = (v.x * 0.5 + 0.5) * st.w;
        if (p.dx === '0%') x = Math.min(x, st.w - p.el.offsetWidth - 2);        // keep labels inside the view
        p.el.style.transform = `translate(${p.left ?? x.toFixed(1)}px,${((-v.y * 0.5 + 0.5) * st.h).toFixed(1)}px) translate(${p.left != null ? 0 : p.dx ?? '-50%'},${p.dy ?? '-50%'})`;
      }
    };
  };
})();

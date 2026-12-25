/* Mechanics of Solids beam: both versions, colored by the stresses stored in our SolidWorks Simulation
   results files (js/cad/beam-fea.js). Stress and deflection are the solver's numbers, not re-created. */
(() => {
  const LG = window.LG, { h, clamp, lerp, smooth } = LG;
  const TOP = 3;                                                     // MPa at the hot end of the scale, same for both versions
  const RAMP = [[0, 0xf4f0e9], [0.22, 0xffd0a6], [0.5, 0xff8a45], [0.75, 0xe33d06], [1, 0x7c1604]];
  const V = {
    v1: { cad: 'beam1', hole: null, vol: 51.6, peak: '5.72 MPa', disp: '4.91 mm' },
    v2: { cad: 'beam2', hole: null, vol: 78.1, peak: '2.35 MPa', disp: '1.09 mm' },
  };

  LG.demo('beam', {
    needs: ['js/cad/beam.js', 'js/cad/beam-fea.js'],
    alt: 'Two versions of a cantilever beam colored by von Mises stress. The braced final version is far less stressed than the flat first version.',
    camera: { pos: [10.5, 9.6, 21.5], target: [0.35, -1.0, 0], fov: 25, aspect: 1.5 },
    floor: -5.6, floorOpacity: 0.42, shadowSize: 13, env: 0.62, maxPolar: Math.PI * 0.56,
    build(api) {
      const { T, root, renderer } = api, F = LG.fea;
      root.scale.setScalar(0.07);
      renderer.localClippingEnabled = true;
      const cut = new T.Plane(new T.Vector3(1, 0, 0), 1e4), stops = RAMP.map(([k, c]) => [k, new T.Color(c)]), col = new T.Color();
      const ramp = (x) => { x = clamp(x); let i = 1; while (i < stops.length - 1 && x > stops[i][0]) i++; const [a, ca] = stops[i - 1], [b, cb] = stops[i]; return col.copy(ca).lerp(cb, (x - a) / (b - a)); };

      const models = {};
      for (const key of ['v1', 'v2']) {
        const m = F[key], pos = LG.unpack(m, m.p), d16 = new Int16Array(LG.bytes(m.d)), s16 = new Uint16Array(LG.bytes(m.v)), n = pos.length / 3;
        const g = new T.BufferGeometry(), disp = new Float32Array(n * 3), c = new Float32Array(n * 3);
        for (let i = 0; i < n * 3; i++) disp[i] = d16[i] * m.ds;
        for (let i = 0; i < n; i++) { const q = ramp((s16[i] / 65535) * m.peak / TOP); c[i * 3] = q.r; c[i * 3 + 1] = q.g; c[i * 3 + 2] = q.b; }
        g.setAttribute('position', new T.BufferAttribute(pos, 3)); g.setAttribute('normal', new T.BufferAttribute(new Int8Array(LG.bytes(m.n)), 3, true));
        g.setAttribute('disp', new T.BufferAttribute(disp, 3)); g.setAttribute('color', new T.BufferAttribute(c, 3));
        g.setIndex(new T.BufferAttribute(m.wide ? new Uint32Array(LG.bytes(m.i)) : new Uint16Array(LG.bytes(m.i)), 1));
        const uK = { value: 0 }, bend = (mat) => { mat.onBeforeCompile = (s) => { s.uniforms.uK = uK; s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 disp; uniform float uK;').replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed += disp * uK;'); }; return mat; };
        const skin = new T.Mesh(g, bend(new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, clippingPlanes: [cut], clipShadows: true, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 })));
        const core = new T.Mesh(g, bend(new T.MeshBasicMaterial({ color: 0x35312d, side: T.BackSide, clippingPlanes: [cut] })));   // seen only through the cut
        skin.castShadow = true; core.userData.noShadow = true;
        const lg = new T.BufferGeometry(), ld = new Int16Array(LG.bytes(m.ed)), lf = new Float32Array(ld.length);
        for (let i = 0; i < ld.length; i++) lf[i] = ld[i] * m.ds;
        lg.setAttribute('position', new T.BufferAttribute(LG.unpack(m, m.e), 3)); lg.setAttribute('disp', new T.BufferAttribute(lf, 3));
        const lines = new T.LineSegments(lg, bend(new T.LineBasicMaterial({ color: 0x4a2414, transparent: true, opacity: 0.7, clippingPlanes: [cut] })));
        const grp = new T.Group(), turn = new T.Group();
        turn.add(skin, core, lines); grp.add(turn);
        // both files use different axes: stand them the same way, clamp at x = 0, load pulling down
        if (key === 'v1') turn.matrix.set(-1, 0, 0, 0, 0, 0, 1, 5, 0, 1, 0, 0, 0, 0, 0, 1); else turn.matrix.set(0, 0, 1, 0, 0, 1, 0, -10, -1, 0, 0, 20, 0, 0, 0, 1);
        turn.matrixAutoUpdate = false;
        // which way did the solver push it?
        let lo = 0, at = 0; const vv = new T.Vector3();
        for (let i = 0; i < n; i++) { vv.fromArray(disp, i * 3).transformDirection(turn.matrix); const s = new T.Vector3().fromArray(disp, i * 3).length() * vv.y; if (Math.abs(s) > Math.abs(lo)) { lo = s; at = i; } }
        if (lo > 0) { const flip = new T.Matrix4().makeRotationX(Math.PI); turn.matrix.premultiply(flip); }
        grp.position.x = -106; root.add(grp);
        // displacement at the load hole, for hanging the weight
        const hole = holeDisp(T, pos, disp, turn.matrix, key);
        models[key] = { grp, uK, hole, core, info: m };
      }

      /* clamp and 1 kg weight: simple stand-ins for the load case */
      const gray = new T.MeshStandardMaterial({ color: 0x4a4d50, roughness: 0.55, metalness: 0.4 }), jaw = new T.Group();
      for (const s of [1, -1]) { const b = new T.Mesh(new T.BoxGeometry(30, 9, 62), gray); b.position.set(15, s * 16.2, 0); b.userData.jaw = s; jaw.add(b); }
      jaw.position.x = -106; root.add(jaw);
      const load = new T.Group(), rod = new T.Mesh(new T.CylinderGeometry(1.1, 1.1, 34, 20), gray), kg = new T.Mesh(new T.CylinderGeometry(15, 15, 18, 64), gray), nut = new T.Mesh(new T.CylinderGeometry(6, 6, 2, 40), gray);
      rod.position.y = -16; kg.position.y = -34; nut.position.y = 1; load.add(rod, kg, nut); root.add(load);

      const pinEl = h('div', { class: 'pins', 'aria-hidden': 'true' }), wt = h('span', { class: 'plain', style: 'color:#faf9f7' }, '1 kg'), cl = h('span', { class: 'plain', style: 'color:#0a1322' }, 'Clamp');
      pinEl.append(wt, cl); api.view.append(pinEl);
      const legend = h('div', { class: 'ramp' }, h('span', {}, 'Von Mises stress, MPa'), h('i', { style: `background:linear-gradient(90deg,${RAMP.map(([k, c]) => '#' + c.toString(16).padStart(6, '0') + ' ' + k * 100 + '%').join(',')})` }), h('p', {}, h('b', {}, '0'), h('b', {}, '1'), h('b', {}, '2'), h('b', {}, '3 and up')));
      api.view.append(legend);

      let cur = 'v2', k = 0, kTo = 1, amp = 8, slice = 1, bounce = 0, ctl;
      const put = () => {
        for (const key in models) { models[key].grp.visible = key === cur; models[key].uK.value = k * amp; }
        const { at, d } = models[cur].hole;
        load.position.set(at.x - 106 + d.x * k * amp, at.y + d.y * k * amp, at.z + d.z * k * amp);
        jaw.children.forEach((b) => { b.position.y = b.userData.jaw * (cur === 'v1' ? 9.6 : 14.6); });
        cut.normal.set(-1, 0, 0).transformDirection(root.matrixWorld); cut.constant = 0;
        const p = new T.Vector3(lerp(-90, 108, slice), 0, 0).applyMatrix4(root.matrixWorld); cut.setFromNormalAndCoplanarPoint(cut.normal, p);
        load.visible = slice > 0.93;
        for (const key in models) models[key].core.visible = slice < 0.995;
      };
      const pick = (key) => { cur = key; const v = V[key]; for (const id of ['peak', 'disp']) ctl?.write?.(id, v[id]); ctl?.write?.('vol', v.vol + ' cm³'); ctl?.write?.('mesh', models[key].info.elems.toLocaleString('en-US')); k = LG.reduced ? 1 : 0; bounce = 0; put(); };
      root.updateMatrixWorld(true);
      put();

      ctl = {
        playable: false,
        controls: [
          { id: 'version', type: 'seg', label: 'Version', value: 'v2', options: [['v1', 'First'], ['v2', 'Final']], on: pick },
          { id: 'amp', type: 'range', label: 'Exaggerate the bending', min: 0, max: 20, step: 1, value: 8, format: (v) => (v === 0 ? 'off' : v + '×'), on: (v) => { amp = v; put(); } },
          { id: 'slice', type: 'range', label: 'Cut it open', min: 0, max: 1, step: 0.005, value: 1, format: (v) => (v > 0.99 ? 'whole' : 'section'), on: (v) => { slice = v; put(); } },
        ],
        readouts: [{ id: 'peak', label: 'Peak von Mises stress' }, { id: 'disp', label: 'Largest deflection' }, { id: 'vol', label: 'Volume of ABS' }, { id: 'mesh', label: 'Elements in the study' }],
        onReady: () => pick('v2'),
        update(dt) {
          if (!dt || k === 1 && bounce > 4) return;
          bounce += dt; k = LG.reduced ? 1 : 1 - Math.exp(-bounce * 2.6) * Math.cos(bounce * 11);
          if (bounce > 4) k = 1;
          put();
        },
      };
      queueMicrotask(() => {
        ctl.onRender = LG.pins(api.stage, [{ el: wt, at: () => { wt.style.visibility = load.visible ? '' : 'hidden'; return load.localToWorld(new T.Vector3(6, -34, 14)); } }, { el: cl, at: () => jaw.localToWorld(new T.Vector3(15, cur === 'v1' ? 14.2 : 19.2, 0)), dy: '-120%' }]);
      });
      return ctl;
    },
  });

  /* The 8 mm load hole is at 200 mm along the beam: average the solver's displacement around it. */
  function holeDisp(T, pos, disp, M, key) {
    const c = key === 'v1' ? null : new T.Vector3(40, 10, 200), p = new T.Vector3(), d = new T.Vector3(), at = new T.Vector3(), sum = new T.Vector3();
    const hc = c || findHole(T, pos); let n = 0;
    for (let i = 0; i < pos.length; i += 3) {
      p.fromArray(pos, i);
      const r = key === 'v1' ? Math.hypot(p.x - hc.x, p.y - hc.y) : Math.hypot(p.x - hc.x, p.z - hc.z);
      if (r < 4.3) { sum.add(d.fromArray(disp, i)); at.add(p); n++; }
    }
    sum.divideScalar(n || 1); at.copy(hc).applyMatrix4(M);
    const o = new T.Vector3().applyMatrix4(M); sum.applyMatrix4(M).sub(o);
    return { at, d: sum };
  }
  function findHole(T, pos) {      // first version: the only round hole, near the free end
    let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9; const pts = [];
    const LGe = LG.cad.beam1, e = LG.unpack(LGe, LGe.e);
    // short edges belong to the circle; long ones to the outline
    for (let i = 0; i < e.length; i += 6) { const l = Math.hypot(e[i] - e[i + 3], e[i + 1] - e[i + 4], e[i + 2] - e[i + 5]); if (l < 1.2) pts.push(e[i], e[i + 1]); }
    for (let i = 0; i < pts.length; i += 2) { x0 = Math.min(x0, pts[i]); x1 = Math.max(x1, pts[i]); y0 = Math.min(y0, pts[i + 1]); y1 = Math.max(y1, pts[i + 1]); }
    return new T.Vector3((x0 + x1) / 2, (y0 + y1) / 2, -5);
  }
})();

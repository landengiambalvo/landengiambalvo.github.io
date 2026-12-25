/* Shared 3D engine for the demonstration bench.
   Loads three.js, builds a viewer for every <section data-demo>, and gives each demo the same
   behavior: orbit, explode, item balloons, parts list, run/pause, and rendering only while on screen.

   A demo registers itself with  LG.demo(id, { camera, build(api) })  - see js/demos/*.js. */
(() => {
  const LG = (window.LG = window.LG || {});
  LG.defs = {};
  LG.stages = {};
  LG.reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  LG.demo = (id, def) => { LG.defs[id] = def; };

  LG.clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
  LG.lerp = (a, b, k) => a + (b - a) * k;
  LG.smooth = (x) => { x = LG.clamp(x); return x * x * (3 - 2 * x); };
  LG.h = (tag, attrs = {}, ...kids) => {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (k === 'class') e.className = v;
      else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
      else if (v === true) e.setAttribute(k, '');
      else if (v !== false && v != null) e.setAttribute(k, v);
    }
    e.append(...kids.filter((k) => k != null));
    return e;
  };
  const { h, clamp, smooth } = LG;

  LG.ready = Promise.all([
    import('three'),
    import('three/addons/controls/OrbitControls.js'),
    import('three/addons/environments/RoomEnvironment.js'),
  ]).then(([T, oc, re]) => {
    LG.T = T;
    LG.kit = LG.makeKit(T);
    return { T, OrbitControls: oc.OrbitControls, RoomEnvironment: re.RoomEnvironment };
  });

  /* Renderer with the house look. Transparent, so the section's flat color shows through. */
  LG.makeRenderer = (T, el, opts = {}) => {
    const r = new T.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance', ...opts });
    r.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
    r.toneMapping = T.NeutralToneMapping;
    r.toneMappingExposure = 1.05;
    r.shadowMap.enabled = true;
    r.shadowMap.type = T.PCFSoftShadowMap;
    el.append(r.domElement);
    return r;
  };

  /* ---------- one viewer per demo ---------- */
  LG.mount = async (sec) => {
    const id = sec.dataset.demo, def = LG.defs[id];
    const view = sec.querySelector('.view'), panel = sec.querySelector('.panel');
    const { T, OrbitControls, RoomEnvironment } = await LG.ready;
    await Promise.all((def.needs || []).map(LG.need));

    let renderer;
    try { renderer = LG.makeRenderer(T, view); }
    catch (e) { view.append(h('p', { class: 'nogl' }, 'This 3D demonstration needs WebGL, which this browser has turned off.')); return; }

    const canvas = renderer.domElement;
    canvas.tabIndex = 0;
    canvas.setAttribute('role', 'img');
    canvas.setAttribute('aria-label', def.alt || (sec.querySelector('h3')?.textContent || id) + '. Interactive 3D model. Arrow keys rotate it.');

    const scene = new T.Scene();
    const pm = new T.PMREMGenerator(renderer);
    scene.environment = pm.fromScene(new RoomEnvironment(), 0.03).texture;
    scene.environmentIntensity = def.env ?? 0.75;

    const cam = { pos: [6, 4, 8], target: [0, 0, 0], fov: 26, aspect: 1.35, ...def.camera };
    const camera = new T.PerspectiveCamera(cam.fov, 1, 0.05, 200);
    camera.position.set(...cam.pos);

    const key = new T.DirectionalLight(0xffffff, 2.6);
    key.position.set(5, 9, 6);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    const S = def.shadowSize ?? 6;
    Object.assign(key.shadow.camera, { left: -S, right: S, top: S, bottom: -S, near: 0.5, far: 40 });
    key.shadow.bias = -0.0004; key.shadow.normalBias = 0.02; key.shadow.radius = 5;
    const rim = new T.DirectionalLight(0xffe9dd, 1.1);
    rim.position.set(-6, 3, -7);
    scene.add(key, rim);

    if (def.floor !== false && def.floor != null) {
      const floor = new T.Mesh(new T.PlaneGeometry(60, 60), new T.ShadowMaterial({ opacity: def.floorOpacity ?? 0.22 }));
      floor.rotation.x = -Math.PI / 2;
      floor.position.y = def.floor;
      floor.receiveShadow = true;
      scene.add(floor);
    }

    const controls = new OrbitControls(camera, canvas);
    controls.target.set(...cam.target);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.enablePan = false;
    controls.enableZoom = false;           // the wheel always scrolls the page
    controls.minPolarAngle = 0.15;
    controls.maxPolarAngle = def.maxPolar ?? Math.PI * 0.62;
    canvas.style.touchAction = 'pan-y';    // a vertical swipe still scrolls on phones

    const root = new T.Group();
    scene.add(root);

    const st = { id, sec, view, panel, scene, root, camera, controls, renderer, T,
      visible: false, dirty: 3, playing: !LG.reduced, time: 0, k: 0, kTo: 0, zoom: 1, hot: null };
    LG.stages[id] = st;
    st.invalidate = () => { st.dirty = 3; };
    controls.addEventListener('change', st.invalidate);

    const api = { T, scene, root, camera, controls, renderer, key, rim, kit: LG.kit, view, panel, sec,
      invalidate: st.invalidate, reduced: LG.reduced, stage: st };
    const ctl = (st.ctl = def.build(api) || {});
    ctl.parts = ctl.parts || [];
    root.traverse((o) => { if (o.isMesh && o.castShadow === false && !o.userData.noShadow) { o.castShadow = o.receiveShadow = true; } });

    /* explode bookkeeping: every part node moves from its built position by `explode` */
    const movers = [];
    ctl.parts.forEach((p, i) => {
      p.no = i + 1;
      p.nodes = [].concat(p.nodes || p.node || []);
      p.nodes.forEach((n, j) => {
        n.traverse((o) => { o.userData.part = o.userData.part || p; });
        const off = typeof p.explode === 'function' ? p.explode(n, j) : p.explode;
        if (off) movers.push({ n, base: n.position.clone(), off: new T.Vector3(...off), a: p.phase?.[0] ?? 0, b: p.phase?.[1] ?? 1 });
      });
    });
    const applyExplode = () => {
      for (const m of movers) m.n.position.copy(m.base).addScaledVector(m.off, smooth((st.k - m.a) / (m.b - m.a)));
      ctl.onExplode?.(st.k);
      st.invalidate();
    };
    st.setExplode = (k, now) => { st.kTo = clamp(k); if (now || LG.reduced) { st.k = st.kTo; applyExplode(); } if (st.kInput) st.kInput.value = st.kTo;
      if (st.kTo > 0.6 && st.w < 640 && st.bom) st.bom.open = true;   // phones show numbers only, so open their key
      st.invalidate(); };

    /* highlight, shared by the model and the parts list */
    const glow = new Map();
    const hotMat = (m) => {
      if (!glow.has(m)) { const c = m.clone(); if (c.emissive) { c.emissive.set(0xff5a1f); c.emissiveIntensity = 0.55; } glow.set(m, c); }
      return glow.get(m);
    };
    st.highlight = (p) => {
      if (st.hot === p) return;
      const paint = (part, on) => part?.nodes.forEach((n) => n.traverse((o) => {
        if (!o.isMesh || o.userData.part !== part) return;
        if (on) { o.userData.mat = o.material; o.material = Array.isArray(o.material) ? o.material.map(hotMat) : hotMat(o.material); }
        else if (o.userData.mat) { o.material = o.userData.mat; o.userData.mat = null; }
      }));
      paint(st.hot, false); paint(p, true);
      st.hot = p;
      ctl.parts.forEach((q) => { q.row?.classList.toggle('on', q === p); q.tag?.classList.toggle('on', q === p); });
      st.invalidate();
    };
    if (ctl.parts.length) {
      const ray = new T.Raycaster(), v2 = new T.Vector2();
      let down = false;
      canvas.addEventListener('pointerdown', () => { down = true; });
      addEventListener('pointerup', () => { down = false; });
      canvas.addEventListener('pointermove', (e) => {
        if (down || e.pointerType === 'touch') return;
        const b = canvas.getBoundingClientRect();
        v2.set(((e.clientX - b.left) / b.width) * 2 - 1, -((e.clientY - b.top) / b.height) * 2 + 1);
        ray.setFromCamera(v2, camera);
        const hit = ray.intersectObject(root, true).find((x) => x.object.visible && x.object.userData.part);
        st.highlight(hit ? hit.object.userData.part : null);
      });
      canvas.addEventListener('pointerleave', () => st.highlight(null));
    }

    canvas.addEventListener('keydown', (e) => {
      const d = { ArrowLeft: [-0.15, 0], ArrowRight: [0.15, 0], ArrowUp: [0, -0.1], ArrowDown: [0, 0.1] }[e.key];
      if (!d) return;
      e.preventDefault();
      const off = camera.position.clone().sub(controls.target), s = new T.Spherical().setFromVector3(off);
      s.theta += d[0]; s.phi = clamp(s.phi + d[1], controls.minPolarAngle, controls.maxPolarAngle);
      camera.position.copy(controls.target).add(off.setFromSpherical(s));
      st.invalidate();
    });

    if (!def.bare) buildUI(st, movers.length > 0);
    ctl.panel?.(panel.querySelector('.extra'));

    /* sizing: keep the framed width visible in narrow views */
    const fit = () => {
      const w = view.clientWidth, hh = view.clientHeight;
      if (!w || !hh) return;
      renderer.setSize(w, hh, false);
      camera.aspect = w / hh;
      const t = Math.tan((cam.fov * Math.PI) / 360) * Math.max(1, cam.aspect / camera.aspect);
      camera.fov = (Math.atan(t) * 360) / Math.PI;
      camera.zoom = st.zoom;
      camera.updateProjectionMatrix();
      st.w = w; st.h = hh;
      st.invalidate();
    };
    st.fit = fit;
    const ro = new ResizeObserver(fit);
    ro.observe(view);
    st.off = [() => ro.disconnect()];
    fit();
    applyExplode();

    const io = new IntersectionObserver(([e]) => { st.visible = e.isIntersecting; st.invalidate(); }, { rootMargin: '80px' });
    io.observe(view);
    st.off.push(() => io.disconnect(), () => { controls.dispose(); renderer.dispose(); renderer.forceContextLoss(); });
    // balloon widths are cached, so measure them again once the web font arrives
    document.fonts?.ready.then(() => { ctl.parts.forEach((q) => { q.tw = null; }); st.invalidate(); });

    const home = camera.position.clone();
    st.resetView = () => { camera.position.copy(home); st.zoom = 1; controls.update(); fit(); };

    st.frame = (dt) => {
      if (Math.abs(st.kTo - st.k) > 0.0005) { st.k += (st.kTo - st.k) * Math.min(1, dt * 5); applyExplode(); }
      else if (st.k !== st.kTo) { st.k = st.kTo; applyExplode(); }
      if (st.playing && ctl.update) { st.time += dt; ctl.update(dt, st.time); st.dirty = Math.max(st.dirty, 1); }
      controls.update();
      if (st.dirty > 0) { st.dirty--; renderer.render(scene, camera); placeTags(st); ctl.onRender?.(); }
    };
    ctl.update?.(0, 0);
    view.classList.add('live');
    return st;
  };

  /* ---------- panel: controls, readouts, parts list ---------- */
  function buildUI(st, canExplode) {
    const { ctl, panel, id } = st;
    const box = h('div', { class: 'controls' });
    if (canExplode) {
      st.kInput = h('input', { type: 'range', id: id + '-explode', min: 0, max: 1, step: 0.01, value: 0, oninput: (e) => st.setExplode(+e.target.value) });
      box.append(h('div', { class: 'field explode' }, h('label', { for: id + '-explode' }, 'Pull it apart'), st.kInput,
        h('div', { class: 'ends' }, h('button', { type: 'button', onclick: () => st.setExplode(0) }, 'Assembled'), h('button', { type: 'button', onclick: () => st.setExplode(1) }, 'Exploded'))));
    }
    st.set = {};
    for (const c of ctl.controls || []) box.append(field(st, c));
    panel.append(box);

    if (ctl.readouts) {
      const dl = h('dl', { class: 'readouts' });
      st.read = {};
      for (const r of ctl.readouts) {
        const dd = h('dd', {}, r.value ?? '');
        st.read[r.id] = dd;
        dl.append(h('div', {}, h('dt', {}, r.label), dd));
      }
      ctl.write = (k, v) => { if (st.read[k] && st.read[k].textContent !== String(v)) st.read[k].textContent = v; };
      panel.append(dl);
      ctl.onReady?.();
    }
    panel.append(h('div', { class: 'extra' }));

    if (ctl.parts.length) {
      const list = h('ol', { class: 'bom' });
      ctl.parts.forEach((p) => {
        p.row = h('li', { onpointerenter: () => st.highlight(p), onpointerleave: () => st.highlight(null) },
          h('span', { class: 'n' }, p.no), h('span', { class: 'name' }, p.name, p.note ? h('small', {}, p.note) : null), h('span', { class: 'q' }, '×' + (p.qty || 1)));
        list.append(p.row);
      });
      panel.append(st.bom = h('details', { class: 'bomwrap' }, h('summary', {}, 'Parts list', h('span', {}, ctl.parts.length + ' items')), list));
    }

    /* view buttons + balloons */
    const zoom = (f) => { st.zoom = clamp(st.zoom * f, 0.6, 2.6); st.fit(); st.controls.dispatchEvent({ type: 'change' }); };
    const bar = h('div', { class: 'viewbar' });
    if (ctl.update && ctl.playable !== false) {
      const b = h('button', { type: 'button', class: 'run' }, '');
      const label = () => { b.textContent = st.playing ? 'Pause' : 'Run'; b.setAttribute('aria-pressed', st.playing); };
      b.onclick = () => { st.playing = !st.playing; label(); st.invalidate(); };
      st.setPlaying = (v) => { st.playing = v; label(); };
      label(); bar.append(b);
    }
    bar.append(h('button', { type: 'button', 'aria-label': 'Zoom out', onclick: () => zoom(1 / 1.2) }, '−'), h('button', { type: 'button', 'aria-label': 'Zoom in', onclick: () => zoom(1.2) }, '+'),
      h('button', { type: 'button', onclick: () => st.resetView() }, 'Reset view'));
    st.view.append(bar);

    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('class', 'leaders'); svg.setAttribute('aria-hidden', 'true');
    st.svg = svg;
    st.tags = h('div', { class: 'tags', 'aria-hidden': 'true' });
    st.view.append(svg, st.tags);
    ctl.parts.forEach((p) => {
      if (p.balloon === false) return;
      p.line = document.createElementNS(svg.namespaceURI, 'path');
      p.dot = document.createElementNS(svg.namespaceURI, 'circle');
      p.dot.setAttribute('r', 2.5);
      svg.append(p.line, p.dot);
      p.tag = h('span', { class: 'tag' }, h('b', {}, p.no), h('i', {}, p.name));
      st.tags.append(p.tag);
    });
  }

  function field(st, c) {
    const id = st.id + '-' + c.id;
    if (c.type === 'range') {
      const out = h('output', { for: id });
      const show = (v) => { out.textContent = c.format ? c.format(v) : v + (c.unit || ''); };
      const inp = h('input', { type: 'range', id, min: c.min, max: c.max, step: c.step ?? 1, value: c.value,
        oninput: (e) => { show(+e.target.value); c.on(+e.target.value); st.invalidate(); } });
      show(c.value);
      st.set[c.id] = (v, fire = true) => { inp.value = v; show(+v); if (fire) c.on(+v); st.invalidate(); };
      return h('div', { class: 'field' }, h('label', { for: id }, c.label, out), inp);
    }
    if (c.type === 'seg') {
      const fs = h('fieldset', { class: 'field seg' }, h('legend', {}, c.label));
      const row = h('div', { class: 'opts' });
      c.options.forEach((o) => {
        const [v, t] = Array.isArray(o) ? o : [o, o], oid = id + '-' + String(v).replace(/\W/g, '');
        const r = h('input', { type: 'radio', name: id, id: oid, value: v, onchange: () => { c.on(v); st.invalidate(); } });
        r.checked = v === c.value;
        row.append(r, h('label', { for: oid }, String(t)));
      });
      st.set[c.id] = (v, fire = true) => { const r = fs.querySelector(`#${id}-${String(v).replace(/\W/g, '')}`); if (r) r.checked = true; if (fire) c.on(v); st.invalidate(); };
      fs.append(row);
      return fs;
    }
    const b = h('button', { type: 'button', class: 'act', id, onclick: () => { c.on(); st.invalidate(); } }, c.label);
    st.set[c.id] = () => c.on();
    return b;
  }

  /* Item balloons, laid out down both sides of the view like an assembly drawing. */
  function placeTags(st) {
    const { ctl, T, camera, w, h: H } = st;
    if (!st.tags) return;
    const a = smooth((st.k - 0.55) / 0.35), wide = w > 640;
    st.tags.style.opacity = st.svg.style.opacity = a;
    st.tags.classList.toggle('short', !wide);
    if (a <= 0) return;
    const v = new T.Vector3(), L = [], R = [];
    for (const p of ctl.parts) {
      if (!p.tag) continue;
      const n = p.anchorNode || p.nodes[0];
      v.set(...(p.anchor || [0, 0, 0]));
      n.updateWorldMatrix(true, false);
      v.applyMatrix4(n.matrixWorld).project(camera);
      p.sx = (v.x * 0.5 + 0.5) * w; p.sy = (-v.y * 0.5 + 0.5) * H;
      (p.side ? (p.side === 'left' ? L : R) : p.sx < w / 2 ? L : R).push(p);
    }
    if (!L.some((p) => p.side) && !R.some((p) => p.side)) { // balance the two columns
      const by = (x, y) => x.sx - y.sx;
      while (L.length > R.length + 2) { L.sort(by); R.push(L.pop()); }
      while (R.length > L.length + 2) { R.sort(by); L.push(R.shift()); }
    }
    const pad = wide ? 16 : 10, gap = wide ? 34 : 30, top = 26, bot = H - 74;
    for (const [col, left] of [[L, true], [R, false]]) {
      col.sort((x, y) => x.sy - y.sy);
      let y = top;
      col.forEach((p) => { p.ty = Math.max(p.sy, y); y = p.ty + gap; });
      let lim = bot;
      for (let i = col.length - 1; i >= 0; i--) { col[i].ty = Math.min(col[i].ty, lim); lim = col[i].ty - gap; }
      for (const p of col) {
        p.tag.classList.toggle('r', !left);
        p.tag.style.transform = `translate(${left ? pad : w - pad}px,${p.ty}px) translate(${left ? 0 : -100}%,-50%)`;
        if (p.tw == null || p.twWide !== wide) { p.tw = p.tag.offsetWidth; p.twWide = wide; }
        const x0 = left ? pad + p.tw + 4 : w - pad - p.tw - 4, x1 = left ? Math.min(x0 + 18, p.sx) : Math.max(x0 - 18, p.sx);
        p.line.setAttribute('d', `M${x0} ${p.ty}H${x1}L${p.sx} ${p.sy}`);
        p.dot.setAttribute('cx', p.sx); p.dot.setAttribute('cy', p.sy);
      }
    }
  }

  /* one clock for everything on the page */
  LG.tickers = [];
  let last = 0;
  const loop = (t) => {
    const dt = Math.min(0.05, (t - last) / 1000 || 0);
    last = t;
    for (const f of LG.tickers) f(dt, t / 1000);
    for (const s of Object.values(LG.stages)) if (s.visible && s.frame) s.frame(dt);
    requestAnimationFrame(loop);
  };

  /* Browsers cap live WebGL canvases (as few as 8 on phones), so the stage farthest from the
     reader is taken down when there are too many, and rebuilt if they scroll back. */
  const LIMIT = matchMedia('(pointer: coarse)').matches ? 4 : 11;
  LG.unmount = (st) => {
    st.off.forEach((f) => f());
    st.panel.style.minHeight = st.panel.offsetHeight + 'px';   // keeps the page from jumping
    st.panel.replaceChildren(); st.view.replaceChildren(); st.view.classList.remove('live');
    delete LG.stages[st.id];
  };
  const trim = () => {
    const live = Object.values(LG.stages), far = (s) => { const b = s.sec.getBoundingClientRect(); return Math.max(b.top - innerHeight, -b.bottom, 0); };
    if (live.length <= LIMIT) return;
    const s = live.sort((a, b) => far(b) - far(a))[0];
    if (far(s) > 900) { LG.unmount(s); LG.watch(s.sec); }
  };

  LG.start = () => {
    requestAnimationFrame(loop);
    const io = new IntersectionObserver((es) => es.forEach((e) => {
      if (!e.isIntersecting) return;
      io.unobserve(e.target);
      LG.mount(e.target).then((st) => { e.target.querySelector('.panel').style.minHeight = ''; trim(); return st; }).catch((err) => {
        console.error(err);
        e.target.querySelector('.view').append(h('p', { class: 'nogl' }, 'The 3D library did not load. Check the connection and reload.'));
      });
    }), { rootMargin: '900px' });
    LG.watch = (s) => io.observe(s);
    document.querySelectorAll('[data-demo]').forEach(LG.watch);
  };
})();

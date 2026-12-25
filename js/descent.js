/* The opening descent: scrolling drives my short fin SolidWorks frame from the surface to seven
   body-lengths down, through a cut face of illustrated grains that loosen around the body. */
(() => {
  const LG = window.LG;
  const { clamp, lerp, smooth } = LG;
  const BL = 1.3;            // robot length = one body-length on the gauge
  const MM = BL / 27;        // one body-length is 27 mm
  const R = 4.5 * MM;        // hub radius
  const MAX = 7;             // body-lengths at the end of the story
  const START = 0.42;        // nose already in the ground on the first screen

  const wrap = document.getElementById('research'), scene_ = wrap.querySelector('.scene');
  const mark = wrap.querySelector('.gauge b'), num = wrap.querySelector('.gauge b span');

  const surf = (x) => 0.05 * Math.sin(x * 1.1 + 0.6) + 0.03 * Math.sin(x * 2.7);

  LG.descent = async () => {
    const { T, RoomEnvironment } = await LG.ready;
    let renderer;
    try { renderer = LG.makeRenderer(T, scene_); } catch (e) { return; }
    renderer.shadowMap.enabled = false;
    const canvas = renderer.domElement;
    canvas.setAttribute('aria-hidden', 'true');
    scene_.prepend(canvas);

    const scene = new T.Scene();
    scene.fog = new T.Fog(0x162a47, 8, 40);        // the horizon color of the sky behind the canvas (site.css)
    scene.environment = new T.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environmentIntensity = 0.42;
    const sun = new T.DirectionalLight(0xffffff, 2.3); sun.position.set(-5, 7, 5);
    const back = new T.DirectionalLight(0xbfd4ff, 1.4); back.position.set(6, 2, -4);
    scene.add(sun, back);
    const camera = new T.PerspectiveCamera(30, 1, 0.1, 80);

    /* ---- surface ---- */
    const tg = new T.PlaneGeometry(90, 34, 260, 130);
    tg.rotateX(-Math.PI / 2); tg.translate(0, 0, -17);
    const craters = [[-2.6, -5.2, 1.5], [3.9, -3.4, 0.8], [7, -9, 2.6], [-8, -11, 3], [0.8, -10, 1.6], [-5.6, -2.6, 0.6], [13, -6, 1.7], [-14, -7, 2], [1.4, -2.1, 0.35], [-1.4, -1.8, 0.28]];
    const p = tg.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), z = p.getZ(i), far = clamp(-z / 5);
      let y = surf(x) + far * (0.12 * Math.sin(x * 0.5 + z * 0.4) + 0.1 * Math.sin(x * 0.23 - z * 0.7)) + clamp((-z - 14) / 18) * (0.7 + 0.6 * Math.sin(x * 0.21) + 0.3 * Math.sin(x * 0.6 + 2));
      for (const [cx, cz, r] of craters) { const d = Math.hypot(x - cx, (z - cz)) / r; if (d < 1.7) y += r * 0.2 * (d < 1 ? d * d - 0.8 : 0.2 * Math.exp(-(((d - 1) * 4) ** 2)) + 0); }
      p.setY(i, y);
    }
    tg.computeVertexNormals();
    const terrain = new T.Mesh(tg, new T.MeshStandardMaterial({ color: 0x2f3947, roughness: 1, metalness: 0 }));
    scene.add(terrain);

    /* ---- stars ---- */
    const rnd = (() => { let s = 7; return () => ((s = (s * 16807) % 2147483647) / 2147483647); })();
    for (const [n, size] of [[420, 1.3], [70, 2.3]]) {
      const at = [], tint = [];
      for (let i = 0; i < n; i++) { const b = 0.35 + 0.65 * rnd(); at.push((rnd() - 0.5) * 110, rnd() * 34, -70); tint.push(b * 0.86, b * 0.93, b); }
      const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(at, 3)); g.setAttribute('color', new T.Float32BufferAttribute(tint, 3));
      scene.add(new T.Points(g, new T.PointsMaterial({ size, sizeAttenuation: false, vertexColors: true, fog: false })));
    }

    /* ---- sand: a cut face that follows the camera ---- */
    const U = { uUnit: { value: 1 }, uBot: { value: new T.Vector2() }, uTime: { value: 0 }, uShake: { value: 1 }, uR: { value: 0.7 } };
    const sand = new T.Mesh(new T.PlaneGeometry(26, 9), LG.sandMaterial(T, U, `
      uniform vec2 uBot; uniform float uTime, uShake, uR;
      float sandTop(vec2 p){ return .05 * sin(p.x * 1.1 + .6) + .03 * sin(p.x * 2.7); }
      float reachTo(vec2 p){ vec2 d = vec2(abs(p.x - uBot.x) - uR, max(uBot.y - p.y, p.y - uBot.y - ${BL.toFixed(2)})); return length(max(d, 0.)) + min(max(d.x, d.y), 0.); }
      vec3 tone(vec2 c){
        float dep = sandTop(c) - c.y + .16 * sin(c.x * .9 + 1.) + .07 * sin(c.x * 2.9 + c.y);
        float id = floor(dep * .82), t = clamp(id / 8., 0., 1.);          // strata, darker with depth
        vec3 lay = mix(mix(vec3(.175,.195,.23), vec3(.088,.102,.128), smoothstep(0., .42, t)), vec3(.018,.024,.036), smoothstep(.36, 1., t));
        return lay * (.78 + .44 * h21(vec2(id, 3.))) * (.9 + .2 * vnoise(c * 1.7));
      }
      void main(){
        float d = reachTo(vW), loose = 1. - smoothstep(0., .34, d);
        Grain a = pebbles(vW, 0., .024, 1., loose * uShake, uTime), b = pebbles(vW, 3.7, .011, 1., loose * uShake, uTime);
        Grain s = pebbles(vW, 11.3, .085, .035, 0., 0.);                   // a few coarser grains
        vec2 at = a.c; float top = sandTop(vW);
        if (a.z < 0. && b.z < 0. && vW.y > top - .012) discard;
        vec3 T0 = tone(at), col = T0 * .3;
        if (b.z > 0.) col = lightGrain(b, T0) * .66;
        if (a.z > 0.) col = lightGrain(a, T0);
        if (s.z > .5 && s.c.y < top - .08) col = lightGrain(s, tone(s.c) * .95);
        float trail = (1. - smoothstep(uR * .72, uR * 1.08, abs(at.x - uBot.x + .03 * sin(at.y * 5.)))) * smoothstep(uBot.y + ${(BL * 0.7).toFixed(2)}, uBot.y + ${(BL * 1.1).toFixed(2)}, at.y);
        col = mix(col, col * 1.3 + T0 * .06, max(trail, loose * .7));
        col *= 1. - .42 * (1. - smoothstep(-.04, .22, reachTo(vW + vec2(-.13, .15))));   // the frame's soft shadow
        gl_FragColor = vec4(col * 1.12, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`));
    sand.frustumCulled = false;
    scene.add(sand);

    /* ---- the burrower: my short fin SolidWorks frame ---- */
    await LG.need('js/cad/frames.js');
    const bot = new T.Group(), body = new T.Group(), kit = LG.kit; bot.add(body);
    const pts = []; for (let i = 0; i <= 40; i++) pts.push(new T.Vector3(0.05 * Math.sin(i * 0.34) * Math.min(1, i / 8), i * 0.36, 0));
    const tether = kit.mesh(new T.TubeGeometry(new T.CatmullRomCurve3(pts), 200, 0.013, 8), new T.MeshStandardMaterial({ color: 0x9fb0c8, roughness: 0.6 }));
    body.add(tether);
    scene.add(bot);
    const frame = LG.frame('short', { cap: false }), info = frame.userData.info;
    frame.scale.setScalar(MM); frame.position.y = -info.o[1] * MM;
    body.add(frame);
    tether.position.y = (frame.userData.top - info.o[1] - 1) * MM;
    U.uR.value = (Math.max(info.size[0], info.size[2]) / 2) * MM;      // how far the sand loosens around it

    /* ---- buried rocks, kept clear of the shaft ---- */
    const rocks = new T.Group(), rm = [0x717c8c, 0x525c6b, 0x3a4350, 0x29313d].map((c) => new T.MeshStandardMaterial({ color: c, roughness: 0.92 }));
    const rockGeo = [0, 1, 2].map((k) => {                    // smooth, water-worn stones
      const g = new T.SphereGeometry(1, 72, 48), a = g.attributes.position, v = new T.Vector3();
      for (let i = 0; i < a.count; i++) {
        v.fromBufferAttribute(a, i);
        const f = 1 + 0.1 * Math.sin(v.x * 2.3 + k * 2) * Math.cos(v.y * 2.1 + k) + 0.05 * Math.sin(v.z * 4.1 + v.x * 3 + k);
        a.setXYZ(i, v.x * f * 1.15, v.y * f * 0.78, v.z * f);
      }
      g.computeVertexNormals(); return g;
    });
    for (let i = 0; i < 40; i++) {
      const y = -0.6 - rnd() * 11, r = 0.04 + rnd() ** 2 * 0.12, o = new T.Mesh(rockGeo[i % 3], rm[Math.min(3, Math.floor(-y / 3))]);
      o.position.set((rnd() - 0.5) * 11, y, 0.02); o.scale.setScalar(r); o.rotation.z = (rnd() - 0.5) * 1.2;
      o.userData.x = o.position.x; rocks.add(o);
    }
    scene.add(rocks);

    /* ---- framing ---- */
    let w = 1, h = 1, narrow = false, rx = 0;
    const size = () => {
      w = scene_.clientWidth; h = scene_.clientHeight;
      renderer.setPixelRatio(Math.min(devicePixelRatio || 1, w < 700 ? 1.75 : 2));
      renderer.setSize(w, h, false);
      camera.aspect = w / h; camera.updateProjectionMatrix();
      narrow = w < 760;
    };
    new ResizeObserver(size).observe(scene_); size();

    let k = -1, near = true, spin = 0;
    new IntersectionObserver(([e]) => { near = e.isIntersecting; }).observe(wrap);

    LG.tickers.push((dt, t) => {
      if (!near) return;
      const b = wrap.getBoundingClientRect(), bar = scene_.offsetTop || 0;
      const goal = clamp((60 - b.top) / Math.max(1, b.height - h));
      const moving = Math.abs(goal - k) > 0.0004;
      k = k < 0 || LG.reduced ? goal : lerp(k, goal, 1 - Math.exp(-dt * 7));
      const depth = lerp(START, MAX, k);
      const shake = LG.reduced ? 0 : 1;

      const dist = lerp(narrow ? 9.9 : 5.7, narrow ? 8.6 : 6.5, smooth(k * 6));
      const vh = 2 * dist * Math.tan((camera.fov * Math.PI) / 360), vw = vh * camera.aspect;
      rx = narrow ? vw * lerp(0.16, -0.08, smooth(k * 6)) : vw * lerp(0.2, 0.13, smooth(k * 6));
      const nose = -depth * BL;
      bot.position.set(rx, nose, 0.04);
      tether.visible = !narrow || k > 0.09;                   // on phones the cable would cross the opening text
      if (moving) spin += dt * 0.5;
      body.rotation.y = 0.42 + spin + depth * 0.5;
      body.position.x = shake * 0.004 * Math.sin(t * 43); body.rotation.z = shake * 0.006 * Math.cos(t * 39);

      const at = narrow ? lerp(0.85, 0.24, smooth(k * 7)) : lerp(0.56, 0.47, smooth(k * 6)); // where the robot's middle sits on screen, from the top
      const pitch = lerp(0.12, 0, smooth(k * 7));
      const y = nose + BL / 2 + (at - 0.5) * vh + Math.tan(pitch) * dist;
      camera.position.set(0, y, dist);
      camera.rotation.set(-pitch, 0, 0);

      const cy = y - Math.tan(pitch) * dist;
      sand.position.y = cy; U.uBot.value.set(rx, nose); U.uTime.value = t % 60; U.uShake.value = shake;
      terrain.visible = cy + vh > -0.5;
      rocks.children.forEach((o) => { o.visible = Math.abs(o.position.y - cy) < vh && Math.abs(o.userData.x - rx) > 1.05; });
      renderer.render(scene, camera);

      mark.style.top = (depth / MAX) * 100 + '%';
      num.textContent = depth.toFixed(1);
    });
    wrap.classList.add('live');
  };
})();

/* My three test frames replaying their measured mean depth. Positions come from js/cad/trials.js,
   built from my Tracker recordings; the frames are the SolidWorks parts at true scale. */
(() => {
  const LG = window.LG, { h, clamp, lerp, smooth } = LG;
  const COLS = [['short', 'Short fin', -78], ['regular', 'Regular fin', 0], ['long', 'Long fin', 78]];
  const HUB = 26.5, DROP = 197;                    // mm: frame height, depth of sand in view

  LG.demo('trials', {
    needs: ['js/cad/frames.js', 'js/cad/trials.js'],
    alt: 'Three finned robot frames sinking through a cut face of sand. After 300 seconds the short fin averages 4.87 body-lengths, the regular fin 4.28 and the long fin 2.30.',
    camera: { pos: [3.2, -5.6, 47.5], target: [0, -7.3, 0], fov: 26, aspect: 1.36 },
    env: 0.55, shadowSize: 17, maxPolar: Math.PI * 0.55,
    build(api) {
      const { T, root, controls } = api, D = LG.trials;
      root.scale.setScalar(0.1);
      controls.minAzimuthAngle = -0.7; controls.maxAzimuthAngle = 0.7; controls.minPolarAngle = Math.PI * 0.3;
      api.key.position.set(-10, 24, 26); api.key.shadow.camera.far = 80; api.key.shadow.camera.updateProjectionMatrix();

      /* sand: the same grains as the opening scene, seen through a cut face */
      const U = { uUnit: { value: 1 }, uTime: { value: 0 }, uShake: { value: 0 }, uB: { value: COLS.map((c) => new T.Vector3(c[2], 0, LG.cad[c[0]].size[0] / 2)) } };
      const face = new T.Mesh(new T.PlaneGeometry(900, 460), LG.sandMaterial(T, U, `
        uniform vec3 uB[3]; uniform float uTime, uShake;
        float sandTop(vec2 p){ return .5 * sin(p.x * .05) + .35 * sin(p.x * .13 + 1.); }
        void main(){
          float loose = 0., trail = 0., shade = 1.;
          for (int i = 0; i < 3; i++) {
            vec3 b = uB[i];
            vec2 e = vec2(abs(vW.x - b.x) - b.z, max(b.y - vW.y, vW.y - b.y - ${HUB.toFixed(1)}));
            loose = max(loose, 1. - smoothstep(0., 8., length(max(e, 0.)) + min(max(e.x, e.y), 0.)));
            trail = max(trail, (1. - smoothstep(b.z * .8, b.z * 1.12, abs(vW.x - b.x + .8 * sin(vW.y * .16)))) * smoothstep(b.y + 14., b.y + 30., vW.y));
          }
          Grain a = pebbles(vW, 0., 1.35, 1., loose * uShake, uTime), b = pebbles(vW, 3.7, .7, 1., loose * uShake, uTime), s = pebbles(vW, 11.3, 4.2, .025, 0., 0.);
          if (a.z < 0. && b.z < 0. && vW.y > sandTop(vW) - .5) discard;
          vec3 tone = mix(vec3(.20, .222, .262), vec3(.115, .13, .16), smoothstep(0., 210., -a.c.y)) * (.88 + .24 * vnoise(a.c * .045));
          vec3 col = tone * .3;
          if (b.z > 0.) col = lightGrain(b, tone) * .66;
          if (a.z > 0.) col = lightGrain(a, tone);
          col = mix(col, tone * .74, .34);                 // seen from farther back, so gentler contrast
          if (s.z > .5 && s.c.y < -5.) col = lightGrain(s, tone * .95);
          col *= 1. - .34 * trail;
          float rule = abs(fract(-vW.y / ${(27).toFixed(1)} + .5) - .5) * ${(27).toFixed(1)};   // one line per body-length
          if (vW.y < -20.) col = mix(col, vec3(.34, .42, .54), (1. - smoothstep(.16, .4, rule)) * .6);
          gl_FragColor = vec4(col * 1.12, 1.);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`));
      face.position.y = -215; face.userData.noShadow = true;
      const catcher = new T.Mesh(new T.PlaneGeometry(900, 460), new T.ShadowMaterial({ opacity: 0.42 }));
      catcher.position.set(0, -232, 0.4); catcher.receiveShadow = true; catcher.userData.noShadow = true;
      root.add(face, catcher);
      root.updateMatrixWorld(); U.uUnit.value = 0.1;

      const over = h('div', { class: 'pins', 'aria-hidden': 'true' }), pins = [];
      api.view.append(over);
      const pin = (cls, html, at, o = {}) => { const el = h('span', { class: cls }, html); over.append(el); pins.push(Object.assign(Object.defineProperties({}, Object.getOwnPropertyDescriptors(o)), { el, at })); return el; };
      const W = (x, y, z) => new T.Vector3(x * 0.1, y * 0.1, z * 0.1);
      for (let i = 0; i <= 6; i++) pin('rule', i === 0 ? 'Surface' : i === 1 ? '1 body-length' : String(i), () => W(-150, -i * D.bl, 0.3), { left: 0, dy: '-50%' });

      const bots = {};
      for (const [key, name, x] of COLS) {
        const g = new T.Group(), part = LG.part(key), r = LG.cad[key].size[0] / 2;
        part.rotation.y = 0.45;
        g.add(part); g.position.set(x, 0, 0); root.add(g);
        const tag = pin('bot', name, () => (api.stage.w < 560 ? W(x, g.position.y - 5, 0) : W(x + r + 5, g.position.y + HUB / 2, 6)), { get dx() { return api.stage.w < 560 ? '-50%' : '0%'; }, get dy() { return api.stage.w < 560 ? '0%' : '-50%'; } });
        const val = h('b', {}, ''); tag.prepend(val);
        /* a tick for where each of the five trials finished */
        const ticks = new T.Group();
        for (const d of D.final[key]) { const t = new T.Mesh(new T.PlaneGeometry(11, 1.3), new T.MeshBasicMaterial({ color: 0xe9eff8 })); t.position.set(x - r - 9, -d * D.bl, 1.4); t.userData.noShadow = true; ticks.add(t); }
        root.add(ticks);
        bots[key] = { g, val, x, r, ticks };
      }

      const depth = (key, s) => { const m = D.mean[key], i = clamp(s / D.dt, 0, m.length - 1), a = Math.floor(i); return lerp(m[a], m[Math.min(a + 1, m.length - 1)], i - a); };
      let sec = 300, hold = 0, started = false, ctl;
      const show = () => {
        for (const [key] of COLS) {
          const b = bots[key], bl = sec >= 300 ? D.avg[key][0] : depth(key, sec), y = -bl * D.bl;
          b.g.position.y = y;                          // the nose marks the depth
          U.uB.value[COLS.findIndex((c) => c[0] === key)].y = y;
          b.ticks.visible = sec > 292;
          b.val.textContent = bl.toFixed(2);
          ctl?.write?.(key, `${bl.toFixed(2)} (${sec >= 300 ? D.mm[key] : (bl * D.bl).toFixed(0)} mm)`);
        }
      };
      show();

      ctl = {
        controls: [{ id: 'time', type: 'range', label: 'Time in the sand', min: 0, max: 300, step: 1, value: 300, format: (v) => v + ' s',
          on: (v) => { sec = v; hold = 5; started = true; api.stage.setPlaying(false); show(); } }],
        readouts: [{ id: 'short', label: 'Short fin, 26.8 cm²' }, { id: 'regular', label: 'Regular fin, 36.1 cm²' }, { id: 'long', label: 'Long fin, 45.5 cm²' }],
        onReady: show,
        panel: (el) => el.append(h('p', { class: 'aside' }, 'Depth in body-lengths of 27 mm, averaged over five trials per design. At 300 s, the white marks beside each frame show where its five trials finished: the regular fin had the deepest of these 15 runs, 5.87, and also the widest spread.')),
        update(dt) {
          if (!dt) return;
          U.uTime.value = (U.uTime.value + dt) % 60; U.uShake.value = sec < 300 ? 1 : 0;
          if (!started) { started = true; sec = 0; }
          if (sec >= 300) { hold += dt; if (hold > 4.5) { sec = 0; hold = 0; } else return; }
          sec = Math.min(300, sec + dt * 24); hold = 0;
          api.stage.set.time(Math.round(sec), false);
          show();
        },
        onRender: null,
      };
      queueMicrotask(() => { ctl.onRender = LG.pins(api.stage, pins); });
      return ctl;
    },
  });
})();

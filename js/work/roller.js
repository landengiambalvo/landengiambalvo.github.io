/* My leather embossing roller. The strap's impression is computed from the roller's own surface:
   the CAD mesh is unrolled into a height map, then pressed into the leather as the roller passes. */
(() => {
  const LG = window.LG, { h, clamp, lerp } = LG;
  const R = 24.765, OUT = 25.91, WIDE = 38.1, X0 = -74, X1 = 84, LONG = 360, THICK = 4.4;   // mm
  const MW = 2048, MH = 512;

  LG.demo('roller', {
    needs: ['js/cad/roller.js'],
    alt: 'A 3D model of a floral embossing roller rolling along a leather strap and leaving its vine pattern behind.',
    camera: { pos: [-9.5, 14, 27], target: [0.3, 1.35, 0], fov: 25, aspect: 1.35 },
    floor: -THICK * 0.1 - 0.02, floorOpacity: 0.5, shadowSize: 14, env: 0.5, maxPolar: Math.PI * 0.49,
    build(api) {
      const { T, root } = api;
      root.scale.setScalar(0.1);
      api.key.position.set(7, 12, 5);

      const part = LG.part('roller', { roughness: 0.42, edges: false }), turn = new T.Group(), car = new T.Group();
      part.rotation.x = Math.PI / 2; part.position.z = -WIDE / 2;      // the roller's axis runs across the strap
      turn.add(part); car.add(turn); root.add(car);

      const map = unroll(T, LG.geo('roller').mesh);

      /* the strap */
      const uX = { value: X0 }, geo = new T.PlaneGeometry(LONG, WIDE, 1200, 190);
      geo.rotateX(-Math.PI / 2);
      const skin = new T.MeshStandardMaterial({ color: 0xffffff, roughness: 0.62, metalness: 0 });
      skin.onBeforeCompile = (s) => {
        s.uniforms.uX = uX; s.uniforms.uMap = { value: map };
        const common = `
          uniform sampler2D uMap; uniform float uX;
          vec2 muv(vec2 p){ return vec2((p.x / ${R.toFixed(3)} - 1.5707963) / 6.2831853, p.y / ${WIDE.toFixed(2)} + .5); }
          float press(vec2 p){ return texture2D(uMap, muv(p)).r * (1. - smoothstep(uX - .4, uX + 1.6, p.x)) * smoothstep(${(X0 - 1).toFixed(1)}, ${(X0 + 1).toFixed(1)}, p.x); }`;
        s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vP;' + common)
          .replace('#include <begin_vertex>', `#include <begin_vertex>
            vP = position.xz;
            float edge = smoothstep(${(WIDE / 2 - 1.6).toFixed(2)}, ${(WIDE / 2).toFixed(2)}, abs(position.z));
            transformed.y -= press(vP) * .95 + edge * edge * 1.1;`);
        s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vP;' + common + `
          float hn(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
          float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(hn(i), hn(i + vec2(1, 0)), f.x), mix(hn(i + vec2(0, 1)), hn(i + vec2(1, 1)), f.x), f.y); }
          float grain(vec2 p){ return vn(p * 1.9) * .5 + vn(p * 4.7 + 9.) * .32 + vn(p * 10. + 4.) * .18; }
          float relief(vec2 p){ return -press(p) * .95 + grain(p) * .085; }`)
          .replace('#include <color_fragment>', `#include <color_fragment>
            float d = press(vP), g = grain(vP);
            vec3 hide = mix(vec3(.15, .05, .017), vec3(.245, .088, .032), g);
            hide *= .9 + .2 * vn(vP * .06);
            diffuseColor.rgb = mix(hide, vec3(.034, .0105, .0045), d * .8);
            diffuseColor.rgb *= 1. - .3 * smoothstep(${(WIDE / 2 - 1.8).toFixed(2)}, ${(WIDE / 2).toFixed(2)}, abs(vP.y));`)
          .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
            float q = .11;
            vec3 tn = normalize(vec3(relief(vP - vec2(q, 0.)) - relief(vP + vec2(q, 0.)), 2. * q, relief(vP - vec2(0., q)) - relief(vP + vec2(0., q))));
            normal = normalize((viewMatrix * vec4(tn, 0.)).xyz);`);
      };
      const top = new T.Mesh(geo, skin); top.receiveShadow = true; top.userData.noShadow = true; root.add(top);
      const side = new T.Mesh(new T.BoxGeometry(LONG, THICK - 1, WIDE - 0.02), new T.MeshStandardMaterial({ color: 0x4e2b17, roughness: 0.95 }));
      side.position.y = -1.05 - (THICK - 1) / 2; side.castShadow = true; root.add(side);

      let k = 0, dir = 1, wait = 0;
      const put = () => {
        const x = lerp(X0, X1, k);
        car.position.set(x, OUT - 0.95, 0);
        turn.rotation.z = -x / R;                     // rolls without slipping
        uX.value = x;
      };
      put();

      return {
        controls: [{ id: 'roll', type: 'range', label: 'Roll it along the strap', min: 0, max: 1, step: 0.002, value: 0, format: (v) => Math.round(v * (X1 - X0)) + ' mm', on: (v) => { k = v; api.stage.setPlaying(false); put(); } }],
        readouts: [
          { id: 'od', label: 'Diameter over the pattern', value: '51.8 mm' },
          { id: 'w', label: 'Width, to suit a 1.5 in strap', value: '38.1 mm' },
          { id: 'h', label: 'Pattern height', value: '1.1 mm' },
          { id: 'b', label: 'Bore, with a keyway', value: '25.65 mm' },
          { id: 't', label: 'My design time', value: '1.5 hours' },
        ],
        panel: (el) => el.append(h('h4', {}, 'What it costs to have a pattern'), bars()),
        update(dt) {
          if (!dt) return;
          if (wait > 0) { wait -= dt; return; }
          k = clamp(k + (dt / 7.5) * dir);
          if (k >= 1 && dir > 0) { wait = 2.6; dir = -4; } else if (k <= 0 && dir < 0) { wait = 0.7; dir = 1; }
          api.stage.set.roll(k, false); put();
        },
      };
    },
  });

  const bars = () => h('div', { class: 'bars' },
    ...[['Purchased embossing roll', 270, '$270'], ['My printed roll, material only', 10, 'about $10']].map(([a, v, t]) =>
      h('div', {}, h('span', {}, a), h('b', {}, t), h('i', { style: `width:${Math.max(1.5, (v / 270) * 100)}%`, class: v < 100 ? 'mine' : '' }))));

  /* Unroll the CAD surface: for every angle and position along the width, how far the pattern stands proud. */
  function unroll(T, geo) {
    const p = geo.attributes.position, ix = geo.index, H = new Float32Array(MW * MH), TAU = Math.PI * 2;
    const th = new Float32Array(p.count), v = new Float32Array(p.count), r = new Float32Array(p.count);
    for (let i = 0; i < p.count; i++) {
      // roller frame: file (x, y, z) -> (x, -z) around the axis, y along it
      const x = p.getX(i), y = -p.getZ(i);
      r[i] = clamp((Math.hypot(x, y) - R) / (OUT - R));
      th[i] = (Math.atan2(y, x) / TAU) * MW; v[i] = (p.getY(i) / WIDE) * MH;
    }
    for (let t = 0; t < ix.count; t += 3) {
      const a = ix.getX(t), b = ix.getX(t + 1), c = ix.getX(t + 2);
      if (r[a] + r[b] + r[c] < 0.02) continue;
      let ax = th[a], bx = th[b], cx = th[c];
      if (bx - ax > MW / 2) bx -= MW; else if (ax - bx > MW / 2) bx += MW;
      if (cx - ax > MW / 2) cx -= MW; else if (ax - cx > MW / 2) cx += MW;
      const ay = v[a], by = v[b], cy = v[c], den = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy);
      if (Math.abs(den) < 1e-6) continue;
      const x0 = Math.floor(Math.min(ax, bx, cx)), x1 = Math.ceil(Math.max(ax, bx, cx)), y0 = Math.max(0, Math.floor(Math.min(ay, by, cy))), y1 = Math.min(MH - 1, Math.ceil(Math.max(ay, by, cy)));
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        const l = ((by - cy) * (x - cx) + (cx - bx) * (y - cy)) / den, m = ((cy - ay) * (x - cx) + (ax - cx) * (y - cy)) / den, n = 1 - l - m;
        if (l < -0.02 || m < -0.02 || n < -0.02) continue;
        const i = y * MW + ((x % MW) + MW) % MW, z = l * r[a] + m * r[b] + n * r[c];
        if (z > H[i]) H[i] = z;
      }
    }
    /* leather rounds off sharp steps, so soften the map a little */
    let src = H;
    for (let pass = 0; pass < 2; pass++) {
      const o = new Float32Array(MW * MH);
      for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) {
        let s = 0;
        for (let j = -1; j <= 1; j++) { const yy = Math.min(MH - 1, Math.max(0, y + j)) * MW; for (let i = -2; i <= 2; i++) s += src[yy + ((x + i + MW) % MW)]; }
        o[y * MW + x] = s / 15;
      }
      src = o;
    }
    const out = new Uint8Array(MW * MH * 4);
    for (let i = 0; i < src.length; i++) { out[i * 4] = src[i] * 255; out[i * 4 + 3] = 255; }
    const t = new T.DataTexture(out, MW, MH, T.RGBAFormat);
    t.wrapS = T.RepeatWrapping; t.magFilter = T.LinearFilter; t.minFilter = T.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 8; t.needsUpdate = true;
    return t;
  }
})();

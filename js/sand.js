/* Sand drawn per pixel: every grain is a small rounded pebble with its own tilt, size and tone, so it
   stays smooth at any zoom. Used by the opening descent and by the trial replay. */
(() => {
  const LG = window.LG;

  LG.SAND = /* glsl */ `
    float h21(vec2 p){ p = fract(p * vec2(233.34, 851.73)); p += dot(p, p + 23.45); return fract(p.x * p.y); }
    float vnoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y); }
    float sandTop(vec2 p);               // surface height at p.x, supplied by the scene

    struct Grain { float z; vec3 n; vec2 c; float id; };

    /* The frontmost pebble over point p in a jittered grid of the given size. */
    Grain pebbles(vec2 p, float off, float size, float fill, float shake, float t) {
      float w = off * .37 + .55; mat2 turn = mat2(cos(w), sin(w), -sin(w), cos(w));   // no two layers share a grid direction
      vec2 q = turn * (p + off) / size, i = floor(q), f = q - i;
      Grain g; g.z = -1.; g.n = vec3(0., 0., 1.); g.c = p; g.id = 0.;
      for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
        vec2 k = vec2(float(x), float(y)), cell = i + k;
        float a = h21(cell), c = h21(cell + 41.3);
        if (c > fill) continue;
        float b = h21(cell + 17.7);
        vec2 o = k + .5 + (vec2(a, b) - .5) * .92;
        vec2 at = (i + o) * turn * size - off;                           // off only decorrelates the layers
        if (at.y > sandTop(at)) continue;
        o += shake * .3 * vec2(sin(t * 41. + a * 60.), cos(t * 37. + b * 91.));
        float ang = a * 6.2831, r = mix(.44, .66, b), ca = cos(ang), sa = sin(ang);
        vec2 d = f - o; d = vec2(ca * d.x + sa * d.y, -sa * d.x + ca * d.y);
        float e = 1. + .55 * a;                                   // slightly oval
        vec2 m = vec2(d.x, d.y * e) / r;
        m += .1 * vec2(sin(d.y * 9. + a * 20.), sin(d.x * 9. + b * 20.));   // and never quite regular
        float s = 1. - dot(m, m);
        if (s <= 0.) continue;
        float z = sqrt(s) * r + c * .5;
        if (z > g.z) {
          vec3 n = normalize(vec3(m.x, m.y * e, sqrt(s) + .25));
          g.z = z; g.n = vec3(vec2(ca * n.x - sa * n.y, sa * n.x + ca * n.y) * turn, n.z); g.c = at; g.id = b;
        }
      }
      return g;
    }

    /* Light one grain: key from the upper left, soft fill, and shade where grains sit deeper. */
    vec3 lightGrain(Grain g, vec3 tone) {
      vec3 L = normalize(vec3(-.5, .72, .62));
      float k = dot(g.n, L) * .5 + .5, sink = smoothstep(.0, .9, g.z);     // wrapped light keeps fine sand soft
      vec3 c = tone * (.74 + .52 * g.id) * (.12 + 1.12 * k * k) * mix(.5, 1.06, sink);
      return c + tone * .1 * pow(max(dot(g.n, normalize(L + vec3(0., 0., 1.))), 0.), 24.);
    }
  `;

  LG.sandMaterial = (T, uniforms, main) => new T.ShaderMaterial({
    uniforms, transparent: false,
    vertexShader: 'varying vec2 vW; uniform float uUnit; void main(){ vec4 w = modelMatrix * vec4(position, 1.); vW = w.xy / uUnit; gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: 'precision highp float; varying vec2 vW;\n' + LG.SAND + main + '\n',
  });
})();

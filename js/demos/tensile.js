/* Tensile test of a round dog-bone specimen, tied to its engineering stress-strain curve.
   The model is built in millimeters inside one scaled group; Y is the load axis and y = 0 is the middle of the gauge length.

   How the numbers are made
   1. Up to the tensile strength: Ramberg-Osgood, e = S/E + 0.002 (S/Sy)^n, strain uniform along the gauge.
   2. After it (ductile metals): the neck keeps hardening as  sigma = K eps^m  with m = true uniform strain, which is
      Considere's condition for maximum load. Load = sigma x neck area, so the fall of the curve follows from the neck.
   3. The neck is a smooth bump of extra true strain. Its width is solved so that the elongation over 50 mm and the
      reduction of area at fracture both match the table. Radius everywhere is r0 / sqrt(stretch): constant volume. */
(() => {
  /* Typical room-temperature handbook values, not measured data. MPa.
     el = elongation at break in 50 mm, ra = reduction of area, n = Ramberg-Osgood exponent, fitted so the curve
     arrives at the tensile strength at a typical uniform strain. The PMMA offset yield is an estimate for cast rod. */
  const MATS = {
    steel: { short: '1018', name: '1018 cold-drawn steel', E: 205000, Sy: 370, Su: 440, el: 0.15, ra: 0.40, n: 20, color: 0xb4b9be, rough: 0.27 },
    al: { short: '6061', name: '6061-T6 aluminum', E: 68900, Sy: 276, Su: 310, el: 0.17, ra: 0.45, n: 31, color: 0xdcdfe2, rough: 0.36 },
    brass: { short: 'C360', name: 'C360 half-hard brass', E: 97000, Sy: 310, Su: 400, el: 0.25, ra: 0.50, n: 17, color: 0xd6ab4e, rough: 0.24 },
    pmma: { short: 'PMMA', name: 'PMMA (acrylic)', E: 3000, Sy: 50, Su: 70, n: 7, brittle: true, color: 0xbdd1d8, rough: 0.05 },
  };

  /* specimen: 12.5 mm round, 50 mm gauge length (ASTM E8 proportions) */
  const R0 = 6.25, A0 = Math.PI * R0 * R0, GL = 50, HP = 29, RF = 10, RG = 10, HF = HP + Math.sqrt(RF * RF - (RF - (RG - R0)) ** 2), HE = 72;
  const NECK = 2.5;                         // the neck forms slightly off the middle, as real ones do
  const DX = 0.25, NX = Math.round((2 * HE) / DX) + 1;
  const { exp, log, pow, abs, min, max, PI, sin, cos, hypot } = Math;

  const r0 = (X) => {                       // as-machined radius at reference position X
    const a = abs(X);
    if (a <= HP) return R0;
    if (a < HF) return R0 + RF - Math.sqrt(RF * RF - (a - HP) ** 2);
    return a > HE - 1.5 ? RG - (a - HE + 1.5) : RG;
  };
  const bump = (X, w) => exp(-(((X - NECK) / w) ** 2));
  const gaugeStrain = (eu, D, w) => {       // mean stretch over the gauge length, minus one
    let s = 0;
    for (let i = 0, N = GL / DX; i <= N; i++) s += (i && i < N ? 1 : 0.5) * eu * exp(D * bump(-GL / 2 + i * DX, w));
    return (s * DX) / GL - 1;
  };

  for (const m of Object.values(MATS)) {
    const e = (S) => S / m.E + 0.002 * pow(S / m.Sy, m.n);
    m.strainAt = e;
    m.eu = e(m.Su);
    m.ey = e(m.Sy);
    m.curve = [];
    for (let i = 0; i <= 160; i++) { const S = m.Su * (1 - (1 - i / 160) ** 2); m.curve.push([e(S), S]); }
    if (m.brittle) { m.ef = m.eu; m.Sf = m.Su; m.trueF = m.Su * (1 + m.eu); m.el = m.ef; m.ra = 0; m.w = 5; m.D = 0; continue; }
    const pu = log(1 + m.eu), pf = -log(1 - m.ra);
    m.neckS = (p) => m.Su * pow(p / pu, pu) * exp(pu - p);
    m.D = pf - pu;
    m.Sf = m.neckS(pf);
    m.ef = m.el + m.Sf / m.E;               // the handbook elongation is read after the elastic part has sprung back
    let lo = 0.5, hi = 20;
    for (let i = 0; i < 50; i++) { const w = (lo + hi) / 2; gaugeStrain(1 + m.eu, m.D, w) > m.ef ? (hi = w) : (lo = w); }
    m.w = (lo + hi) / 2;
    m.trueF = m.Sf / (1 - m.ra);
    m.neck = [];
    for (let i = 0; i <= 120; i++) { const D = (m.D * i) / 120; m.neck.push([gaugeStrain(1 + m.eu, D, m.w), D]); }
    m.neck.forEach(([x, D], i) => i && m.curve.push([x, m.neckS(pu + D)]));
  }

  /* everything about the specimen at gauge strain e */
  const stateAt = (m, e) => {
    if (e <= m.eu) {
      let lo = 0, hi = m.Su;
      for (let i = 0; i < 44; i++) { const S = (lo + hi) / 2; m.strainAt(S) > e ? (hi = S) : (lo = S); }
      return { e, S: lo, u: e, D: 0, stretch: 1 + e };
    }
    let i = 1;
    while (i < m.neck.length - 1 && m.neck[i][0] < e) i++;
    const [e0, d0] = m.neck[i - 1], [e1, d1] = m.neck[i];
    const D = d0 + ((d1 - d0) * (e - e0)) / (e1 - e0), pu = log(1 + m.eu);
    return { e, S: m.neckS(pu + D), u: m.eu, D, stretch: exp(pu + D) };
  };

  /* Test progress 0..1 to strain. The elastic part is over in a blink at constant speed, so it gets extra time.
     The last tenth is the crosshead running on after the break. */
  const BREAK = 0.9;
  const strainAtProgress = (m, p) => {
    if (m.brittle) return m.ef * min(1, p / BREAK);
    const k = [[0, 0], [0.16, m.ey * 1.3], [0.5, m.eu], [BREAK, m.ef]];
    for (let i = 1; i < 4; i++) if (p <= k[i][0]) return LG.lerp(k[i - 1][1], k[i][1], (p - k[i - 1][0]) / (k[i][0] - k[i - 1][0]));
    return m.ef;
  };

  /* repeatable noise for the fracture surfaces */
  const hash = (a, b) => { const s = sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s); };

  LG.demo('tensile', {
    camera: { pos: [-3.6, 2.0, 9.6], target: [0, 0.62, 0], fov: 26, aspect: 1.02 },
    shadowSize: 4.2, env: 0.8, maxPolar: PI * 0.6,

    build(api) {
      const { T, root, kit, stage } = api, { mesh, mat } = kit;
      const world = new T.Group();
      root.add(world);

      let m = MATS.steel, progress = 0.74, dirtyCap = true;
      let phase = 'pull', clock = 0;        // pull, hold, swap
      let explodeK = 0, near = 0, nearTo = 0;

      /* ---------- materials ---------- */
      const gripMat = mat('steel').clone(); gripMat.color.set(0xb0b4b8); gripMat.roughness = 0.42; gripMat.envMapIntensity = 1.35;
      const jawMat = mat('blackOxide').clone(); jawMat.color.set(0x4a4b4d); jawMat.roughness = 0.4;
      const cellMat = mat('aluminum').clone();
      const fading = [];                    // the frame fades away when the load train is pulled apart
      const frameMat = (n, o = {}) => { const c = mat(n).clone(); Object.assign(c, o); fading.push(c); return c; };
      const paint = frameMat('graphite', { roughness: 0.5 }), chrome = frameMat('steel', { roughness: 0.2 }), nutMat = frameMat('darkSteel');

      /* ---------- machine frame: crosshead on two ball screws and guide columns, base below ---------- */
      const frame = new T.Group(), head = new T.Group();
      frame.add(head); world.add(frame);
      const PITCH = 8, SX = 105, SCZ = -50;
      const beam = (h) => {
        const s = new T.Shape(), W = 139, z0 = -38, z1 = 74, c = 14; // drawn in x and -z
        s.moveTo(-W + c, z0); s.lineTo(-62, z0); s.lineTo(-48, z0 - 14); s.lineTo(48, z0 - 14); s.lineTo(62, z0); s.lineTo(W - c, z0);
        s.absarc(W - c, z0 + c, c, -PI / 2, 0); s.lineTo(W, z1 - c); s.absarc(W - c, z1 - c, c, 0, PI / 2);
        s.lineTo(-W + c, z1); s.absarc(-W + c, z1 - c, c, PI / 2, PI); s.lineTo(-W, z0 + c); s.absarc(-W + c, z0 + c, c, PI, PI * 1.5);
        for (const x of [-SX, SX]) s.holes.push(kit.circle(13, x, 0), kit.circle(12.5, x, -SCZ));
        const g = kit.extrude(s, h, 2.2, 20); g.rotateX(-PI / 2); return g;
      };
      const cross = mesh(beam(58), paint); cross.position.y = 172;
      const base = mesh(beam(52), paint); base.position.y = -132;
      head.add(cross); frame.add(base);
      const up = (g) => { g.rotateX(-PI / 2); return g; };   // kit parts run along Z, the load train along Y
      /* sharper shading than the lathe's own normals, without a visible line where it closes */
      const closeSeam = (g, n, seg) => {
        g.computeVertexNormals();
        const N = g.attributes.normal, v = new T.Vector3(), w = new T.Vector3();
        for (let i = 0; i < n; i++) { v.fromBufferAttribute(N, i).add(w.fromBufferAttribute(N, seg * n + i)).normalize(); N.setXYZ(i, v.x, v.y, v.z); N.setXYZ(seg * n + i, v.x, v.y, v.z); }
      };
      const plate = mesh(up(kit.extrude(kit.disc(48), 9, 1.2, 64)), nutMat); plate.position.y = 138.6; head.add(plate);

      /* right-hand ball screw: rows follow the helix, so the thread is a real one */
      const helix = (R, depth, pitch, y0, y1) => {
        const prof = [0, 0.34, 0.42, 0.54, 0.67, 0.8, 0.92].map((f) => [f, f <= 0.34 ? R : R - depth * pow(sin((PI * (f - 0.34)) / 0.66), 0.7)]);
        const seg = 36, n = prof.length, rows = Math.round((y1 - y0) / pitch) * n + 1, pos = [], idx = [];
        for (let k = 0; k < rows; k++) for (let j = 0; j <= seg; j++) {
          const a = (j / seg) * 2 * PI, [f, r] = prof[k % n];
          pos.push(r * sin(a), y0 + pitch * (Math.floor(k / n) + f + j / seg), r * cos(a));
        }
        for (let k = 0; k < rows - 1; k++) for (let j = 0; j < seg; j++) { const a = k * (seg + 1) + j, b = a + seg + 1; idx.push(a, a + 1, b, b, a + 1, b + 1); }
        const g = new T.BufferGeometry();
        g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
        const N = g.attributes.normal, v = new T.Vector3(), w = new T.Vector3(); // close the seam: the end of one turn is the start of the next
        for (let k = 0; k + n < rows; k++) {
          const a = k * (seg + 1) + seg, b = (k + n) * (seg + 1);
          v.fromBufferAttribute(N, a).add(w.fromBufferAttribute(N, b)).normalize();
          N.setXYZ(a, v.x, v.y, v.z); N.setXYZ(b, v.x, v.y, v.z);
        }
        return g;
      };
      const screwGeo = helix(11, 1.7, PITCH, -110, 326), colGeo = up(kit.cyl(12.5, 446, 64)), screws = [];
      for (const x of [-SX, SX]) {
        const s = mesh(screwGeo, chrome); s.position.set(x, 0, SCZ); screws.push(s);
        const c = mesh(colGeo, chrome); c.position.set(x, 113, 0);
        const flange = (y, parent, sgn, z) => {
          const f = mesh(up(kit.extrude(kit.disc(24, [kit.circle(z ? 12 : 12.8)]), 9, 1, 48)), nutMat); f.position.set(x, y, z); parent.add(f);
          for (let i = 0; i < 6; i++) {
            const b = kit.capScrew({ d: 4.5, l: 8 }), a = (i + 0.5) * (PI / 3);
            b.traverse((o) => { if (o.isMesh) o.material = nutMat; });
            b.rotation.x = (-sgn * PI) / 2; b.position.set(x + 19 * cos(a), y + sgn * 4.6, z + 19 * sin(a)); parent.add(b);
          }
        };
        for (const z of [0, SCZ]) { flange(138.4, head, -1, z); flange(-101.4, frame, 1, z); }
        frame.add(s, c);
      }

      /* ---------- load cell: low-profile "pancake" type ---------- */
      const cell = new T.Group(), cellMove = new T.Group(), cellIn = new T.Group(); cell.add(cellMove); cellMove.add(cellIn); cellIn.position.y = -5; world.add(cell);
      const cellBody = mesh(up(kit.lathe([[11.6, 109.5], [19, 109.5], [20, 110.5], [20, 116], [22, 118], [31, 118], [33, 116], [33, 110], [34, 109], [45, 109], [46.5, 110.5], [46.5, 119], [45, 120.4], [45, 122.4], [46.5, 124], [46.5, 137.4], [45, 138.9], [11.6, 138.9], [11.6, 109.5]], 96)), cellMat);
      closeSeam(cellBody.geometry, 19, 96); cellMat.side = T.DoubleSide;
      cellIn.add(cellBody);
      for (let i = 0; i < 12; i++) { const b = kit.capScrew({ d: 5, l: 8 }), a = (i + 0.5) * (PI / 6); b.rotation.x = PI / 2; b.position.set(39.5 * cos(a), 109.2, 39.5 * sin(a)); cellIn.add(b); }
      const conn = new T.Group(); conn.position.set(46, 131, 0);
      const collar = kit.extrude(kit.disc(5.6), 9, 0.8); collar.rotateY(PI / 2); collar.translate(4, 0, 0);
      const plug = kit.extrude(kit.disc(4.2), 14, 0.8); plug.rotateY(PI / 2); plug.translate(15, 0, 0);
      conn.add(mesh(collar, 'steel'), mesh(plug, 'graphite')); cellIn.add(conn);
      const cv = document.createElement('canvas'); cv.width = 512; cv.height = 128;
      const cx = cv.getContext('2d'); cx.fillStyle = '#232221'; cx.fillRect(0, 0, 512, 128); cx.fillStyle = '#f1efeb'; cx.font = '600 72px "Segoe UI", sans-serif'; cx.textAlign = 'center'; cx.textBaseline = 'middle'; cx.fillText('100 kN', 256, 68);
      const tex = new T.CanvasTexture(cv); tex.colorSpace = T.SRGBColorSpace; tex.anisotropy = 8;
      const tag = mesh(new T.CylinderGeometry(46.8, 46.8, 7.6, 24, 1, true, -0.62, 0.65), new T.MeshStandardMaterial({ map: tex, roughness: 0.5 })); tag.position.y = 114.8; cellIn.add(tag);

      /* ---------- grips: open-front wedge bodies, four serrated jaws, lock rings ---------- */
      const TAPER = Math.tan((12 * PI) / 180), MOUTH = 40, wedge = (y) => 19 + (y - MOUTH) * TAPER; // pocket half-width
      const bodyShape = kit.toShape([[-19, 40], [-34, 40], [-45, 54], [-45, 92], [-40, 97], [40, 97], [45, 92], [45, 54], [34, 40], [19, 40],
        [wedge(79), 79], [wedge(79) - 0.6, 81.6], [wedge(79) - 3.2, 83], [-wedge(79) + 3.2, 83], [-wedge(79) + 0.6, 81.6], [-wedge(79), 79]]);
      const bodyGeo = kit.extrude(bodyShape, 54, 1.1);
      const studGeo = up(kit.lathe([[0, 96], [10.4, 96], ...Array.from({ length: 9 }, (_, i) => [i % 2 ? 9.3 : 10.6, 98 + i * 1.3]), [9.4, 110], [0, 110]], 48));
      const slots = Array.from({ length: 4 }, (_, i) => { const a = (i * PI) / 2 + 0.6; return kit.circle(2.4, 20 * cos(a), 20 * sin(a)); });
      const ringGeo = up(kit.extrude(kit.disc(26, [kit.circle(11), ...slots]), 5.6, 0.8, 64));

      const jawGeo = (() => {               // lofted section by section up the jaw, so each tooth of the V is cut
        const secs = [], y0 = 41, y1 = 76, dz = 23.5, g = 3, c = 1.4, tooth = 1.6;
        const sec = (y, cut) => {
          const o = wedge(y) - 0.12, v = 14.14 + cut, t = v - 3.2;
          return [[g + 0.8, dz], [o - c, dz], [o, dz - c], [o, c - dz], [o - c, -dz], [g + 0.8, -dz], [g, 0.8 - dz], [g, g - v], [t, -3.2], [t, 3.2], [g, v - g], [g, dz - 0.8]].map(([x, z]) => [x, y, z]);
        };
        for (let y = y0; y < y1 - 0.01; y += tooth) secs.push(sec(y, y === y0 ? 0.8 : 0), sec(min(y1, y + tooth * 0.86), 0.95));
        secs.push(sec(y1, 0.95));
        const pos = [], tri = (a, b, d) => pos.push(...a, ...b, ...d), n = secs[0].length;
        for (let k = 0; k < secs.length - 1; k++) for (let i = 0; i < n; i++) {
          const j = (i + 1) % n, A = secs[k], B = secs[k + 1];
          tri(A[i], A[j], B[i]); tri(B[i], A[j], B[j]);
        }
        for (const [s, flip] of [[secs[0], true], [secs[secs.length - 1], false]]) {
          for (const [a, b, d] of T.ShapeUtils.triangulateShape(s.map((q) => new T.Vector2(q[0], -q[2])), [])) (flip === T.ShapeUtils.isClockWise([s[a], s[b], s[d]].map((q) => new T.Vector2(q[0], -q[2]))) ? tri(s[a], s[b], s[d]) : tri(s[a], s[d], s[b]));
        }
        const geo = new T.BufferGeometry();
        geo.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); geo.computeVertexNormals();
        return geo;
      })();
      jawMat.side = T.DoubleSide;

      const lift = [cellMove, head];        // everything that rides on the moving crosshead
      const slide = [], bodies = [], rings = [], jaws = [];
      for (const top of [true, false]) {
        const turn = (o) => { if (!top) o.rotation.z = PI; return o; };
        const node = () => { const n = new T.Group(), c = new T.Group(); n.add(c); world.add(n); if (top) lift.push(c); n.userData.top = top; return [n, c]; };
        const [b, bc] = node(), inner = turn(new T.Group()); inner.add(mesh(bodyGeo, gripMat), mesh(studGeo, 'darkSteel'));
        for (const x of [-37, 37]) for (const y of [61, 86]) for (const f of [1, -1]) {
          const s = kit.capScrew({ d: 5, l: 6 }); s.position.set(x, y, 27 * f); if (f < 0) s.rotation.y = PI; inner.add(s);
        }
        bc.add(inner); slide.push(inner); bodies.push(b);
        const [r, rc] = node(), ring = mesh(ringGeo, 'darkSteel'); ring.position.y = top ? 100.4 : -100.4; rc.add(ring); rings.push(r);
        for (const side of [1, -1]) {
          const [j, jc] = node(), q = mesh(jawGeo, jawMat);
          if (side < 0) q.rotation.y = PI;
          jc.add(turn(new T.Group()).add(q)); j.userData.side = top ? side : -side; jaws.push(j);
        }
      }

      /* ---------- specimen: two lathe-like halves rewritten as the strain field changes ---------- */
      const spec = new T.Group(), halfUp = new T.Group(), halfLo = new T.Group(); spec.add(halfLo, halfUp); world.add(spec);
      const SEG = 64, NN = 72, CAP = 14;
      const metal = new T.MeshStandardMaterial({ metalness: 0.72, roughness: 0.28, vertexColors: true, envMapIntensity: 1.7 });
      const acrylic = new T.MeshPhysicalMaterial({ roughness: 0.05, metalness: 0, envMapIntensity: 0.7, vertexColors: true, transparent: true, opacity: 0.5, side: T.DoubleSide, depthWrite: false });
      /* acrylic reads by its edges: denser and darker where the surface turns away from the eye */
      acrylic.onBeforeCompile = (sh) => { sh.fragmentShader = sh.fragmentShader.replace('#include <opaque_fragment>', 'float fr = pow(1.0 - abs(dot(normalize(normal), normalize(vViewPosition))), 1.8);\n diffuseColor.a *= mix(0.5, 1.9, fr); outgoingLight *= mix(1.0, 0.42, fr);\n#include <opaque_fragment>'); };
      const fracMetal = new T.MeshStandardMaterial({ metalness: 0.4, roughness: 0.75, side: T.DoubleSide, flatShading: true });
      const fracAcrylic = new T.MeshPhysicalMaterial({ color: 0xc6dbe3, roughness: 0.25, transparent: true, opacity: 0.86, side: T.DoubleSide, flatShading: true });
      const ends = [-HE, -HE + 1.5, -HE + 1.6, -58, -48, -HF - 0.12, -HF, -HF + 0.5, -HF + 1.2, -HF + 2.2, -HF + 3.4, -HF + 4.8, -HF + 6.2];
      const grid = (rows, cols) => {
        const g = new T.BufferGeometry(), idx = [];
        g.setAttribute('position', new T.BufferAttribute(new Float32Array(rows * (cols + 1) * 3), 3));
        g.setAttribute('normal', new T.BufferAttribute(new Float32Array(rows * (cols + 1) * 3), 3));
        g.setAttribute('color', new T.BufferAttribute(new Float32Array(rows * (cols + 1) * 3).fill(1), 3));
        for (let k = 0; k < rows - 1; k++) for (let j = 0; j < cols; j++) { const a = k * (cols + 1) + j, b = a + cols + 1; idx.push(a, a + 1, b, b, a + 1, b + 1); }
        g.setIndex(idx); g.boundingSphere = new T.Sphere(new T.Vector3(), 110);
        return g;
      };
      const ROWS = ends.length + NN;
      const halves = [halfLo, halfUp].map((grp, i) => {
        const skin = mesh(grid(ROWS, SEG), metal), cap = mesh(grid(CAP + 1, SEG), fracMetal), end = mesh(new T.CircleGeometry(RG - 1.5, SEG), metal);
        end.geometry.setAttribute('color', new T.BufferAttribute(new Float32Array((SEG + 2) * 3).fill(1), 3));
        end.rotation.x = i ? -PI / 2 : PI / 2;
        grp.add(skin, cap, end);
        return { upper: !!i, skin, cap, end, X: new Float64Array(ROWS) };
      });
      const CA = Array.from({ length: SEG + 1 }, (_, j) => cos((j / SEG) * 2 * PI)), SA = Array.from({ length: SEG + 1 }, (_, j) => sin((j / SEG) * 2 * PI));
      /* ink marks every 5 mm: evenly spaced before the test, spread wide across the neck after it */
      const marks = Array.from({ length: 11 }, (_, i) => -25 + i * 5);
      const markMat = new T.MeshStandardMaterial({ color: 0x2a2928, roughness: 0.6 });
      const markGeo = new T.CylinderGeometry(1, 1, 0.42, 64, 1, true);
      const markMesh = marks.map((X) => { const o = new T.Mesh(markGeo, markMat); o.userData.noShadow = true; o.userData.X = X; spec.add(o); return o; });

      const cum = new Float64Array(NX), lam = new Float64Array(NX);
      const at = (arr, X) => { const f = LG.clamp((X + HE) / DX, 0, NX - 1), i = min(NX - 2, Math.floor(f)); return arr[i] + (arr[i + 1] - arr[i]) * (f - i); };
      const Y = (X) => at(cum, X), R = (X) => r0(X) / Math.sqrt(at(lam, X));
      const field = (s) => {                // stretch and deformed position along the bar, held at the lower end
        for (let i = 0; i < NX; i++) {
          const X = -HE + i * DX;
          lam[i] = (1 + s.u * pow(R0 / r0(X), 8)) * (s.D ? exp(s.D * bump(X, m.w)) : 1);
          cum[i] = i ? cum[i - 1] + (DX * (lam[i] + lam[i - 1])) / 2 : -HE;
        }
      };

      /* fracture surface of the current material: height over (radius, angle), the same for both halves */
      let cut = null;
      const makeCut = () => {
        field(stateAt(m, m.ef));
        const yn = Y(NECK), rn = R(NECK);
        if (m.brittle) {                    // flat, with hackle fanning out from the flaw where the crack began
          const ox = -rn * 0.95, oz = rn * 0.25;
          cut = { X: NECK, re: rn, y: (r, c, s) => {
            const x = r * s - ox, z = r * c - oz, d = hypot(x, z) / (2 * rn), a = Math.atan2(z, x) * 7;
            return yn + 0.05 * (r * s) + 2.2 * d * d * abs((a - Math.floor(a)) - 0.5) + 0.25 * d * (hash(Math.round(a), 3) - 0.5);
          } };
          return;
        }
        const rc = rn * 0.6;                // cup and cone: flat fibrous center, 45 degree shear lip
        let lo = NECK, hi = NECK + 6;
        const mid = yn - (rn - rc) / 2;
        for (let i = 0; i < 40; i++) { const X = (lo + hi) / 2; Y(X) - mid > R(X) - rc ? (hi = X) : (lo = X); }
        cut = { X: lo, re: R(lo), y: (r, c, s) => {
          const lip = max(0, r - rc), a = Math.atan2(s, c);
          return mid + lip + (r < rc * 0.98 ? 0.42 * (hash(Math.round(r * 5), Math.round(a * 9)) - 0.5) : 0.16 * sin(a * 5 + 1) * (lip / (rn - rc)) + 0.1 * sin(a * 13) * (lip / (rn - rc)));
        } };
      };

      const base0 = new T.Color(), hot = new T.Color(0xff5210), warm = new T.Color(0xe0854a), tmp = new T.Color();
      const stressColor = (c, t) => (t < 0.5 ? c.lerp(warm, t * 2) : c.copy(warm).lerp(hot, t * 2 - 1));
      const heat = (t) => pow(LG.clamp(t), 2.4);   // color ramp, shared with the key in the panel
      const drawSpecimen = (s, broken, sep) => {
        const edge = CA.map((c, j) => cut.y(cut.re, c, SA[j]));
        for (const h of halves) {
          const g = h.skin.geometry, P = g.attributes.position.array, N = g.attributes.normal.array, C = g.attributes.color.array;
          const sg = h.upper ? 1 : -1;
          for (let k = 0; k < ROWS; k++) h.X[k] = h.upper
            ? (k < NN ? LG.lerp(cut.X, HP, k / (NN - 1)) : -ends[ends.length - 1 - (k - NN)])
            : (k < ends.length ? ends[k] : LG.lerp(-HP, cut.X, (k - ends.length) / (NN - 1)));
          const ry = Array.from(h.X, (X) => [R(X), Y(X)]);
          for (let k = 0, o = 0; k < ROWS; k++) {
            const [r, y] = ry[k], a = ry[max(0, k - 1)], b = ry[min(ROWS - 1, k + 1)];
            let ny = -(b[0] - a[0]), nr = b[1] - a[1]; const q = hypot(ny, nr) || 1; ny /= q; nr /= q;
            const X = h.X[k], grip = abs(X) > 41 ? max(0, (HE - abs(X)) / (HE - 41)) : 1; // the jaws take the load out along the grip length
            const sig = broken ? 0 : ((s.S * A0) / (PI * r * r)) * grip;
            tmp.copy(base0); stressColor(tmp, heat(sig / m.trueF));
            for (let j = 0; j <= SEG; j++, o += 3) {
              let yy = y;
              if (broken) yy = h.upper ? max(y, edge[j]) : min(y, edge[j]);
              if (broken && k === (h.upper ? 0 : ROWS - 1)) yy = edge[j];
              P[o] = r * SA[j]; P[o + 1] = yy; P[o + 2] = r * CA[j];
              N[o] = nr * SA[j]; N[o + 1] = ny; N[o + 2] = nr * CA[j];
              C[o] = tmp.r; C[o + 1] = tmp.g; C[o + 2] = tmp.b;
            }
          }
          g.attributes.position.needsUpdate = g.attributes.normal.needsUpdate = g.attributes.color.needsUpdate = true;
          h.end.position.y = Y(sg * HE);
          h.cap.visible = broken;
          const ec = h.end.geometry.attributes.color; tmp.copy(base0); for (let i = 0; i < ec.count; i++) ec.setXYZ(i, tmp.r, tmp.g, tmp.b); ec.needsUpdate = true;
          if (broken && dirtyCap) {
            const q = h.cap.geometry.attributes.position;
            for (let k = 0, i = 0; k <= CAP; k++) for (let j = 0; j <= SEG; j++, i++) { const r = (cut.re * k) / CAP, jj = j % SEG; q.setXYZ(i, r * SA[jj], cut.y(r, CA[jj], SA[jj]), r * CA[jj]); }
            q.needsUpdate = true;
          }
        }
        if (broken) dirtyCap = false;
        halfUp.position.y = sep;
        for (const o of markMesh) { const X = o.userData.X, r = R(X) + 0.05; o.scale.set(r, at(lam, X), r); o.position.y = Y(X) + (X > cut.X ? sep : 0); }
      };

      /* ---------- clip-on extensometer: two arms on a flexure, knife edges 50 mm apart ---------- */
      const ext = new T.Group(), extMove = new T.Group(), armU = new T.Group(), armL = new T.Group();
      ext.add(extMove); extMove.add(armU, armL); world.add(ext);
      const ARM = 56, armR = hypot(ARM, GL / 2), arm0 = Math.atan2(GL / 2, ARM);
      const anod = mat('blackOxide').clone(); anod.color.set(0x333537); anod.metalness = 0.6;
      const armShape = new T.Shape();
      armShape.moveTo(-ARM + 7, 22.2); armShape.lineTo(-19, 20.8); armShape.quadraticCurveTo(-8, 20, -8, 9); armShape.lineTo(-8, 4.2); armShape.lineTo(9, 4.2); armShape.lineTo(9, 23.4);
      armShape.quadraticCurveTo(9, 29.4, 3, 29.4); armShape.lineTo(-12, 29.4); armShape.lineTo(-ARM + 7, 27.8); armShape.closePath();
      armShape.holes.push(kit.circle(3, 0.5, 21));
      const armGeo = kit.extrude(armShape, 13, 0.7);
      const knifeGeo = kit.extrude(kit.toShape([[-ARM, 25], [-ARM + 5, 21.6], [-ARM + 17, 21.6], [-ARM + 17, 28.4], [-ARM + 5, 28.4]]), 16, 0.15);
      const clipPts = []; for (let i = 0; i <= 24; i++) { const a = -PI * 0.5 + (PI * i) / 24; clipPts.push(new T.Vector3(-ARM - R0 - (R0 + 0.5) * cos(a), 26.6, (R0 + 0.5) * sin(a))); }
      const clip = new T.CatmullRomCurve3([new T.Vector3(-ARM + 13, 26.6, -8.6), new T.Vector3(-ARM, 26.6, -8.4), ...clipPts, new T.Vector3(-ARM, 26.6, 8.4), new T.Vector3(-ARM + 13, 26.6, 8.6)]);
      const clipGeo = new T.TubeGeometry(clip, 90, 0.45, 8);
      for (const [a, f] of [[armU, 0], [armL, 1]]) {
        const g = new T.Group(); if (f) g.rotation.x = PI; a.add(g);
        g.add(mesh(armGeo, anod), mesh(knifeGeo, 'steel'), mesh(clipGeo, 'steel'));
        for (const x of [-ARM + 12]) { const s = kit.capScrew({ d: 2.6, l: 3 }); s.position.set(x, 25, 8); g.add(s); const s2 = s.clone(); s2.rotation.y = PI; s2.position.z = -8; g.add(s2); }
        for (const x of [-3.6, 4.6]) { const s = kit.capScrew({ d: 2.6, l: 3 }); s.position.set(x, 8, 6.4); g.add(s); }
      }
      for (const z of [-3.6, 3.6]) { const f = mesh(new T.BoxGeometry(0.8, 14, 3.4), 'steel'); f.position.set(0.5, 0, z); extMove.add(f); }
      const cableMat = frameMat('rubber'), cable = mesh(new T.TubeGeometry(new T.CatmullRomCurve3([[6, -21, 0], [16, -23, 2], [23, -38, 10], [22, -70, 22], [24, -103, 28], [24, -118, 28]].map((p) => new T.Vector3(...p))), 60, 1.5, 10), cableMat);
      extMove.add(cable);
      const gland = mesh(up(kit.extrude(kit.disc(5, [kit.circle(2.2)]), 5, 0.6)), nutMat); gland.position.set(85.5, -104, 28); frame.add(gland);

      const drawExtensometer = (sep) => {
        const yu = Y(GL / 2) + sep, yl = Y(-GL / 2), h = (yu - yl) / 2, th = Math.asin(min(1, h / armR)) - arm0;
        armU.rotation.z = -th; armL.rotation.z = th;
        extMove.position.set(R(GL / 2) + ARM * cos(th) - (GL / 2) * sin(th), (yu + yl) / 2, 0);
      };

      /* ---------- put a test state on screen ---------- */
      let cur = null, chart = null;
      const SEP = 7;                        // how far the crosshead runs on after the break, mm
      const refresh = () => {
        const s = stateAt(m, strainAtProgress(m, progress)), broken = progress > BREAK + 1e-6;
        const sep = broken ? SEP * (1 - (1 - (progress - BREAK) / (1 - BREAK)) ** 3) : 0;
        field(s);
        const travel = Y(HE) - HE + sep;
        drawSpecimen(s, broken, sep); drawExtensometer(sep); moveHead(travel);
        const area = A0 / s.stretch;
        cur = { ...s, broken, travel, area, sigma: (s.S * A0) / area, load: (s.S * A0) / 1000, dia: 2 * Math.sqrt(area / PI) };
        cur.stage = broken ? 'Broken' : s.D > 0 ? 'Necking' : s.S >= m.Sy ? (m.brittle ? 'Past yield' : 'Strain hardening') : s.S > 0.85 * m.Sy ? 'Yielding' : s.e < 1e-7 ? 'Unloaded' : 'Elastic';
        write(); chart?.now();
      };
      const moveHead = (d) => {
        for (const g of lift) g.position.y = d;
        for (const s of screws) s.rotation.y = (-2 * PI * d) / PITCH; // right-hand thread: one turn lifts one pitch
      };
      const f0 = (x) => x.toFixed(0), f1 = (x) => x.toFixed(1), pct = (e) => (e * 100).toFixed(e < 0.02 ? 2 : 1) + '%';
      const write = () => {
        if (!ctl.write || !cur) return;
        const b = cur.broken, u = m.brittle ? f1 : f0;
        ctl.write('s', b ? `0, broke at ${u(m.Sf)} MPa` : `${u(cur.S)} MPa`);
        ctl.write('t', b ? `0, broke at ${u(m.trueF)} MPa` : `${u(cur.sigma)} MPa`);
        ctl.write('e', b ? `${pct(m.ef)} at break` : pct(cur.e));
        ctl.write('f', b ? '0 kN' : `${cur.load.toFixed(cur.load < 10 ? 2 : 1)} kN`);
        ctl.write('d', `${cur.dia.toFixed(2)} mm`);
      };

      const setMaterial = (id) => {
        stage.highlight?.(null);
        m = MATS[id];
        base0.set(m.color); metal.roughness = m.rough; fracMetal.color.set(m.color).multiplyScalar(0.9);
        for (const h of halves) {
          h.skin.material = h.end.material = m.brittle ? acrylic : metal;
          h.cap.material = m.brittle ? fracAcrylic : fracMetal;
          h.skin.castShadow = h.end.castShadow = !m.brittle;
          h.skin.receiveShadow = !m.brittle;
          h.skin.renderOrder = m.brittle ? 2 : 0;
        }
        dirtyCap = true; makeCut();
      };
      setMaterial('steel');

      /* fade the specimen out and in while a new one is loaded */
      const fade = (a) => {
        spec.visible = a > 0.01;
        for (const x of [metal, markMat]) { const t = a < 1; if (x.transparent !== t) { x.transparent = t; x.needsUpdate = true; } x.opacity = a; }
        acrylic.opacity = 0.5 * a;
      };
      const PULL = 12, HOLD = 2.6, SWAP = 1.7;
      const toPull = (p) => { phase = 'pull'; clock = 0; progress = p; fade(1); };
      const showProgress = () => stage.set?.progress?.(progress, false);

      const ctl = {
        parts: [
          { name: 'Load cell', note: 'Strain gauges inside read the pull', qty: 1, nodes: cell, explode: [0, 74, 0], phase: [0, 0.35], anchorNode: cellMove, anchor: [-46, 125, 6], side: 'left' },
          { name: 'Lock ring', note: 'Preloads the thread, takes out backlash', qty: 2, nodes: rings, explode: (n) => [0, n.userData.top ? 63 : -63, 0], phase: [0, 0.35], anchorNode: rings[0].children[0], anchor: [25, 100, 4], side: 'right' },
          { name: 'Wedge grip body', note: 'Alloy steel, 12° pocket', qty: 2, nodes: bodies, explode: (n) => [0, n.userData.top ? 51 : -51, 0], phase: [0.35, 0.7], anchorNode: bodies[0].children[0], anchor: [-44, 72, 20], side: 'left' },
          { name: 'Serrated jaw', note: 'Hardened; grips harder as load rises', qty: 4, nodes: [jaws[0], jaws[1], jaws[2], jaws[3]], explode: (n) => [n.userData.side * 44, 0, 0], phase: [0.62, 1], anchorNode: jaws[0].children[0], anchor: [24, 60, 20], side: 'right' },
          { name: 'Specimen', note: '12.5 mm round, 50 mm gauge length', qty: 1, nodes: spec, anchor: [-6, -14, 2], side: 'left' },
          { name: 'Extensometer', note: 'Knife edges read strain directly', qty: 1, nodes: ext, explode: [42, 0, 0], phase: [0, 0.4], anchor: [66, 20, 6], side: 'right' },
        ],
        controls: [
          { type: 'seg', id: 'material', label: 'Specimen material', options: [['steel', '1018 steel'], ['al', '6061-T6'], ['brass', 'C360 brass'], ['pmma', 'PMMA']], value: 'steel',
            on: (v) => { setMaterial(v); if (phase !== 'pull') toPull(0); refresh(); chart?.frame(); props(); showProgress(); } },
          { type: 'range', id: 'progress', label: 'Test progress', min: 0, max: 1, step: 0.002, value: progress, format: () => cur?.stage || '',
            on: (v) => { stage.setPlaying?.(false); toPull(v); refresh(); showProgress(); } },
          { type: 'button', id: 'restart', label: 'Load a new specimen', on: () => { toPull(0); refresh(); showProgress(); stage.setPlaying?.(true); } },
          { type: 'seg', id: 'view', label: 'View', options: [['machine', 'Grips and load cell'], ['neck', 'Neck, close up']], value: 'machine', on: (v) => setNear(v === 'neck' ? 1 : 0) },
        ],
        readouts: [
          { id: 's', label: 'Engineering stress' }, { id: 't', label: 'True stress' }, { id: 'e', label: 'Strain over 50 mm' },
          { id: 'f', label: 'Load' }, { id: 'd', label: 'Smallest diameter' }],
        onReady: () => write(),
        update(dt) {
          if (phase === 'pull') {
            progress = min(1, progress + dt / PULL);
            if (progress >= 1) { phase = 'hold'; clock = 0; }
            refresh(); showProgress();
          } else if (phase === 'hold') {
            if ((clock += dt) > HOLD) { phase = 'swap'; clock = 0; }
          } else {                          // specimen out, crosshead back down, new specimen in
            clock += dt;
            const t = clock / SWAP, top = cur.travel;
            if (t >= 1) { toPull(0); refresh(); showProgress(); return; }
            if (t < 0.25) fade(1 - t / 0.25);
            else if (t < 0.75) {
              fade(0);
              const d = top * (1 - LG.smooth((t - 0.25) / 0.5));
              moveHead(d);
              field({ u: 0, D: 0 }); drawExtensometer(d);
            } else {
              if (progress) { progress = 0; refresh(); cur.travel = 0; showProgress(); }
              fade((t - 0.75) / 0.25);
            }
          }
        },
        onExplode(k) { explodeK = k; layout(); },
        panel,
      };

      /* ---------- placement: exploded stack, whole machine, or the neck from close by ---------- */
      function layout() {
        const S = LG.smooth, k = explodeK, tall = stage.w ? max(1, (1.02 * stage.h) / stage.w) : 1; // tall views show more height
        /* the bodies are open at the front: they slide back off the jaws, lift clear, then come forward again */
        const back = -60 * S((k - 0.12) / 0.22) * (1 - S((k - 0.7) / 0.28));
        for (const g of slide) g.position.z = back;
        const a = 1 - S(k / 0.3);
        frame.visible = cable.visible = a > 0.01;
        for (const x of fading) { const t = a < 1; if (x.transparent !== t) { x.transparent = t; x.needsUpdate = true; } x.opacity = a; }
        /* step back so the taller stack fits, step in for the close view */
        const n = S(near) * (1 - S(k)), z = LG.lerp(0.0216, min(0.0154, 0.0112 * tall), S(k / 0.6)) * pow(2.35, n);
        world.scale.setScalar(z);
        world.position.y = 0.62 - z * LG.lerp(LG.lerp(28, 24, S(k / 0.6)), 4, n);
        api.invalidate();
      }
      const setNear = (v) => {
        nearTo = v;
        if (api.reduced) { near = v; layout(); return; }
        let last = performance.now();
        const step = (now) => {
          const d = max(0, min(0.05, (now - last) / 1000)) / 0.8; last = now;
          near = v > near ? min(v, near + d) : max(v, near - d);
          layout();
          if (nearTo === v && near !== v) requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
      };
      /* ---------- panel: the live chart, the color key and the property table ---------- */
      let key = null, props = () => {};
      function panel(el) {
        const { h } = LG, NS = 'http://www.w3.org/2000/svg';
        const sv = (t, a = {}, txt) => { const e = document.createElementNS(NS, t); for (const k in a) e.setAttribute(k, a[k]); if (txt != null) e.textContent = txt; return e; };
        el.append(h('style', {}, `
          .panel .tensile-x { margin-bottom: 26px; position: relative; }
          .tensile-x h4 { margin: 0 0 2px; }
          .tensile-key { display: flex; align-items: center; gap: 8px; font-size: 0.86rem; line-height: 1.4; color: var(--mut); margin: 0; }
          .tensile-key b { color: var(--fg); font-weight: 600; }
          .tensile-key i { width: 18px; height: 2px; background: var(--roe); flex: none; border-radius: 1px; }
          .tensile-plot { position: relative; margin-top: 8px; }
          .tensile-plot svg { display: block; width: 100%; touch-action: pan-y; cursor: crosshair; }
          .tensile-plot text { font: 400 13px var(--font); fill: var(--mut); font-variant-numeric: tabular-nums; }
          .tensile-plot text.ink { fill: var(--fg); font-weight: 560; }
          .tensile-plot text.halo { paint-order: stroke; stroke: var(--g); stroke-width: 4px; stroke-linejoin: round; }
          .tensile-tip { position: absolute; left: 0; top: 0; pointer-events: none; background: var(--fill); color: var(--onfill); border-radius: 3px; padding: 7px 10px; font-size: 13px; line-height: 1.45; white-space: nowrap; font-variant-numeric: tabular-nums; }
          .tensile-tip div { display: flex; justify-content: space-between; gap: 14px; }
          .tensile-tip b { font-weight: 640; }
          .tensile-tip .oth { opacity: 0.78; }
          .tensile-x .act { margin-top: 12px; }
          .tensile-ramp { margin-top: 16px; font-size: 0.86rem; color: var(--mut); }
          .tensile-ramp i { display: block; height: 8px; border-radius: 2px; margin-bottom: 4px; }
          .tensile-ramp div { display: flex; justify-content: space-between; gap: 10px; }
          .tensile-x + .controls { margin-top: 0; }
          .tensile-props table { width: 100%; border-collapse: collapse; font-size: 0.95rem; font-variant-numeric: tabular-nums; }
          .tensile-props th { text-align: left; font-weight: 400; color: var(--mut); }
          .tensile-props td { text-align: right; }
          .tensile-props th, .tensile-props td { padding: 6px 0; border-bottom: 1px solid var(--ln); }
          .tensile-props p, .tensile-x p.fine { font-size: 0.86rem; line-height: 1.45; color: var(--mut); margin-top: 10px; }`));

        /* the chart is the point of the panel, so it goes first */
        el.classList.add('tensile-x');
        el.parentElement.prepend(el);
        const name = h('b', {}), svg = sv('svg', { tabindex: 0, role: 'img' }), tip = h('div', { class: 'tensile-tip', hidden: true });
        const plot = h('div', { class: 'tensile-plot' }, svg, tip);
        const zoomBtn = h('button', { type: 'button', class: 'act', 'aria-pressed': 'false', onclick: () => { zoomed = !zoomed; hover(null); zoomBtn.setAttribute('aria-pressed', zoomed); frame(); } });
        key = h('div', { class: 'tensile-ramp' });
        el.append(h('h4', {}, 'Engineering stress and strain'), h('p', { class: 'tensile-key' }, h('i'), name, 'other materials in gray'), plot, zoomBtn, key);

        const pw = h('div', { class: 'tensile-props' });
        el.parentElement.querySelector('.readouts').after(pw);

        let zoomed = false, W = 348, H = 268, x, y, live, dot, cross, hov = null, xm, ym;
        const M = { l: 38, r: 10, t: 16, b: 40 };
        const path = (pts) => pts.map(([e, S], i) => (i ? 'L' : 'M') + x(e).toFixed(1) + ' ' + y(S).toFixed(1)).join('');

        function frame() {
          W = min(640, plot.clientWidth || 348);
          xm = zoomed ? (m.brittle ? 0.03 : 0.01) : 0.3; ym = zoomed && m.brittle ? 100 : 500;
          x = (e) => M.l + (e / xm) * (W - M.l - M.r); y = (S) => H - M.b - (S / ym) * (H - M.t - M.b);
          svg.replaceChildren(); svg.setAttribute('viewBox', `0 0 ${W} ${H}`); svg.style.maxWidth = W + 'px'; svg.style.height = H + 'px';
          svg.setAttribute('aria-label', `Engineering stress against strain for ${m.name}. Yield ${m.Sy} MPa, tensile strength ${m.Su} MPa, fracture at ${pct(m.ef)} strain. Arrow keys read values along the curve.`);
          name.textContent = m.name;
          zoomBtn.textContent = zoomed ? 'Show the whole curve' : `Zoom to the first ${m.brittle ? 3 : 1}% of strain`;
          const cid = 'tensile-clip';
          const clip = sv('clipPath', { id: cid }); clip.append(sv('rect', { x: M.l, y: M.t - 6, width: W - M.l - M.r, height: H - M.t - M.b + 7 })); svg.append(clip);
          const hair = { stroke: 'var(--ln)', 'stroke-width': 1 };
          for (let S = 0; S <= ym + 1; S += ym / 5) {
            svg.append(sv('line', { x1: M.l, x2: W - M.r, y1: y(S), y2: y(S), ...hair, ...(S ? {} : { stroke: 'var(--mut)' }) }), sv('text', { x: M.l - 7, y: y(S) + 4.5, 'text-anchor': 'end' }, S));
          }
          const nt = zoomed ? (m.brittle ? 3 : 5) : 6;
          for (let i = 0; i <= nt; i++) { const e = (xm * i) / nt; svg.append(sv('text', { x: x(e), y: H - M.b + 17, 'text-anchor': i === nt ? 'end' : 'middle' }, +(e * 100).toFixed(1))); }
          svg.append(sv('text', { x: W - M.r, y: H - 4, 'text-anchor': 'end' }, 'Strain, %'), sv('text', { x: 0, y: H - 4 }, 'Stress in MPa'));

          const plotG = sv('g', { 'clip-path': `url(#${cid})`, fill: 'none', 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }), labels = sv('g');
          svg.append(plotG, labels);
          const label = (t, X, Y, a = 'start', c = 'ink halo') => labels.append(sv('text', { x: X, y: Y, 'text-anchor': a, class: c }, t));
          const names = { steel: '1018', al: '6061', brass: 'C360', pmma: 'PMMA' };
          for (const [id, o] of Object.entries(MATS)) {
            if (o === m) continue;
            plotG.append(sv('path', { d: path(o.curve), stroke: 'var(--mut)', 'stroke-width': 1.5, opacity: 0.42 }));
            if (!zoomed) { const near = id === 'brass'; label(names[id], x(o.ef) + (near ? 0 : 5), y(o.Sf) + (near ? 17 : 5), near ? 'middle' : 'start', 'halo'); }
            else if (!m.brittle) label(names[id], W - M.r - 2, y(stateAt(o, xm).S) - 6, 'end', 'halo');
            else if (id === 'brass') label('Metals', x(0) + 26, y(ym) + 12, 'start', 'halo');
          }
          plotG.append(sv('path', { d: path(m.curve), stroke: 'var(--fg)', 'stroke-width': 1, opacity: 0.55 }));
          /* 0.2% offset construction */
          const top = m.Sy * (zoomed ? 1.12 : 1);
          plotG.append(sv('line', { x1: x(0.002), y1: y(0), x2: x(0.002 + top / m.E), y2: y(top), stroke: 'var(--fg)', 'stroke-width': 1.5, 'stroke-dasharray': '6 4', opacity: zoomed ? 0.8 : 0 }));
          live = sv('path', { stroke: 'var(--roe)', 'stroke-width': 2.5 }); plotG.append(live);
          const pt = (e, S) => svg.append(sv('circle', { cx: x(e), cy: y(S), r: 3.5, fill: 'var(--fg)', stroke: 'var(--g)', 'stroke-width': 1.5 }));
          pt(m.ey, m.Sy);
          if (zoomed) {
            label(`Yield ${m.Sy} MPa`, x(m.ey) + 8, y(m.Sy) + 18);
            label('0.2% offset line,', x(0.002 + (0.3 * m.Sy) / m.E) + 9, y(0.3 * m.Sy) + 0);
            label(`slope E = ${m.E / 1000} GPa`, x(0.002 + (0.3 * m.Sy) / m.E) + 9, y(0.3 * m.Sy) + 17);
          } else {
            label(`Yield ${m.Sy} MPa`, x(m.ey) + 8, y(m.Sy) + (m.brittle ? 16 : 18));
            pt(m.eu, m.Su);
            if (m.brittle) label(`UTS and fracture ${m.Su} MPa, ${pct(m.ef)}`, x(m.eu) + 10, y(m.Su) + 1);
            else {
              label(`UTS ${m.Su} MPa`, x(m.eu), y(m.Su) - 10, 'middle');
              pt(m.ef, m.Sf);
              const end = x(m.ef) + 100 > W; label(`Fracture ${pct(m.ef)}`, end ? W - M.r : x(m.ef) + 2, y(m.Sf) + 19, end ? 'end' : 'middle');
            }
          }
          cross = sv('line', { y1: M.t - 4, y2: H - M.b, stroke: 'var(--fg)', 'stroke-width': 1, opacity: 0.5, visibility: 'hidden' });
          dot = sv('circle', { r: 6, fill: 'var(--roe)', stroke: 'var(--g)', 'stroke-width': 2 });
          svg.append(cross, dot);
          if (hov != null) hover(hov);
          now();
          ramp();
        }
        function now() {
          if (!cur || !live) return;
          const pts = m.curve.filter(([e]) => e < cur.e); pts.push([cur.e, cur.S]);
          live.setAttribute('d', path(pts));
          const off = cur.e > xm * 1.0001;
          dot.setAttribute('visibility', off ? 'hidden' : 'visible');
          dot.setAttribute('cx', x(cur.e)); dot.setAttribute('cy', y(cur.S));
        }
        function hover(e) {
          hov = e == null ? null : LG.clamp(e, 0, min(xm, m.ef));
          tip.hidden = hov == null; cross.setAttribute('visibility', hov == null ? 'hidden' : 'visible');
          if (hov == null) return;
          const X = x(hov); cross.setAttribute('x1', X); cross.setAttribute('x2', X);
          const row = (o, c) => h('div', { class: c }, h('b', {}, hov > o.ef ? 'broken' : f0(stateAt(o, hov).S) + ' MPa'), h('span', {}, o.short));
          tip.replaceChildren(h('div', {}, h('span', {}, 'At ' + (hov * 100).toFixed(2) + '% strain')), row(m, ''), ...Object.values(MATS).filter((o) => o !== m).map((o) => row(o, 'oth')));
          const w = tip.offsetWidth; tip.style.transform = `translate(${X + 12 + w > W ? X - w - 12 : X + 12}px, ${y(ym * 0.62)}px)`;
        }
        const pick = (ev) => { const b = svg.getBoundingClientRect(); hover((((ev.clientX - b.left) * (W / b.width) - M.l) / (W - M.l - M.r)) * xm); };
        svg.addEventListener('pointermove', pick); svg.addEventListener('pointerdown', pick);
        svg.addEventListener('pointerleave', () => hover(null)); svg.addEventListener('blur', () => hover(null));
        svg.addEventListener('keydown', (ev) => {
          const d = { ArrowLeft: -1, ArrowRight: 1 }[ev.key]; if (!d) return;
          ev.preventDefault(); hover((hov ?? cur.e) + (d * xm) / 60);
        });

        const css = (c) => '#' + c.getHexString();
        function ramp() {
          const st = Array.from({ length: 9 }, (_, i) => css(stressColor(new T.Color(m.color), heat(i / 8))));
          key.replaceChildren(h('i', { style: `background:linear-gradient(90deg,${st})` }), h('div', {}, h('span', {}, '0'), h('span', {}, 'True stress on the specimen'), h('span', {}, f0(m.trueF) + ' MPa')));
        }
        props = () => {
          const r = (a, b) => h('tr', {}, h('th', { scope: 'row' }, a), h('td', {}, b));
          pw.replaceChildren(h('h4', {}, 'Typical handbook values'), h('table', {}, h('tbody', {},
            r('Young’s modulus, E', m.E / 1000 + ' GPa'), r('Yield, 0.2% offset', m.Sy + ' MPa'), r('Tensile strength (UTS)', m.Su + ' MPa'),
            r('Elongation at break', pct(m.el).replace('.0', '')), r('Reduction of area', m.brittle ? 'about 0' : f0(m.ra * 100) + '%'), r('Ramberg-Osgood n', m.n))),
            h('p', {}, m.brittle
              ? 'Not measured data. The curve is Ramberg-Osgood up to a brittle break, for cast rod at room temperature and a slow pull. The offset yield is an estimate.'
              : 'Not measured data. The curve is Ramberg-Osgood up to UTS. After that the neck goes on hardening while its area shrinks, and the load falls as a result. n is fitted to a typical uniform strain.'),
            h('p', {}, 'Load is stress times the original 122.7 mm² area. The specimen’s stretch and necking are drawn at true scale, with no exaggeration.'));
        };
        props();
        chart = { frame, now };
        frame();
        let lastW = 0;
        new ResizeObserver(() => { if (abs(plot.clientWidth - lastW) > 1) { lastW = plot.clientWidth; frame(); layout(); } }).observe(plot);
      }

      refresh();
      return ctl;
    },
  });
})();

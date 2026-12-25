/* Vibration-driven burrowing capsule: a generic concept model.
   Everything is modeled in millimeters with +Z along the body axis (up) and z = 0 at the shoulder where the
   nose meets the shell. One group ("rig") scales that to scene units and stands it on world Y. */
LG.demo('burrower', {
  camera: { pos: [4.7, 2.65, 10.7], target: [0, -0.1, 0], fov: 26, aspect: 0.78 },
  shadowSize: 4.2, env: 0.85, maxPolar: Math.PI * 0.7,

  build(api) {
    const { T, root, kit, camera, controls, view } = api, { mat, mesh, extrude, circle, disc, lathe, cyl, capScrew, bearing } = kit;
    const { clamp, lerp, smooth } = LG, PI = Math.PI, TAU = PI * 2, deg = PI / 180;

    /* ---------- dimensions, mm ---------- */
    const R = 30, BORE = 26, COLLAR = 22.5;          // shell outside radius, bore, thick collar at the top
    const NOSE = 70, SHELL = 136, CAPTOP = 142;      // ogive length, shell length, top face of the cap flange
    const SLOT_W = 3.1, SLOT_R = 28, FIN_T = 3;      // fins sit in 2 mm deep slots
    const FIN_MID = 60;                              // fins stay centered on this height
    const TIP = -NOSE + 0.7;                         // the point is blunted slightly
    const BODY = CAPTOP - TIP;
    const POST = 19.4;                               // radius of the three standoff columns
    const ECC = { R: 16, hub: 7, bore: 3.7, t: 16, rho: 17.0 };   // rho in g/cm3, typical tungsten heavy alloy
    const FRONT = -44 * deg, HALF = 52 * deg;        // the cutaway removes FRONT +/- HALF, facing the home camera
    const SLOW = 60;                                 // animation runs at 1/60 of the set speed

    const LEN = [32, 104], TALL = [4, 24];           // slider ranges for the fins
    const s = { cut: true, n: 6, len: 92, h: 11, rpm: 3000 };

    /* ---------- lighting: upright strip lights, so round parts pick up long clean highlights ---------- */
    {
      const env = new T.Scene(), box = (w, h, x, y, z, c, i) => { const m = new T.Mesh(new T.PlaneGeometry(w, h), new T.MeshBasicMaterial({ color: new T.Color(c).multiplyScalar(i), side: T.DoubleSide })); m.position.set(x, y, z); m.lookAt(0, 0, 0); env.add(m); };
      env.background = new T.Color(0x6f6c67);
      box(3, 14, -8, 1, 5.5, 0xffffff, 7); box(1.3, 14, 9, 1, 3, 0xfff2e6, 9); box(9, 9, 0, 10, 0, 0xffffff, 3.2);
      box(5, 12, 5, 1, -9, 0xf3f6ff, 3); box(7, 10, 3.5, 2, 10, 0xffffff, 1.5); box(20, 20, 0, -10, 0, 0xe6e4df, 0.55);
      const pm = new T.PMREMGenerator(api.renderer), old = api.scene.environment;
      api.scene.environment = pm.fromScene(env, 0.02).texture;
      pm.dispose(); old?.dispose();
      api.rim.color.set(0xffffff);
      env.traverse((o) => { o.geometry?.dispose(); o.material?.dispose(); });
    }

    /* ---------- materials ---------- */
    const std = (o) => new T.MeshStandardMaterial(o);
    /* cut faces carry 45 degree section lining, reversed between neighboring parts as on a drawing */
    const hatched = (dir) => {
      const m = std({ color: 0xcfcac1, metalness: 0.1, roughness: 0.7 });
      m.customProgramCacheKey = () => 'burrower-hatch' + dir;
      m.onBeforeCompile = (sh) => {
        sh.vertexShader = 'varying vec2 vCut;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvCut = vec2(length(position.xy), position.z);');
        sh.fragmentShader = 'varying vec2 vCut;\n' + sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
          float u = (vCut.y + ${dir.toFixed(1)} * vCut.x) / 3.2, w = fwidth(u);
          float d = abs(fract(u) - 0.5);
          float ln = 1.0 - smoothstep(0.07, 0.07 + w * 1.2, d);
          diffuseColor.rgb *= mix(1.0, 0.36, mix(0.2, ln, clamp(1.7 - w * 3.0, 0.0, 1.0)));   // fades to an even tone before it can shimmer`);
      };
      return m;
    };
    const M = {
      shell: std({ color: 0x3a3836, metalness: 0.5, roughness: 0.42 }),
      bore: std({ color: 0x9a9da0, metalness: 0.7, roughness: 0.5 }),
      cutFace: hatched(1), cutFace2: hatched(-1),
      fin: std({ color: 0xea4b0a, metalness: 0, roughness: 0.6, envMapIntensity: 0.7 }),
      bell: std({ color: 0x46474a, metalness: 0.85, roughness: 0.34 }),
      brass: std({ color: 0xdcb56a, metalness: 1, roughness: 0.34 }),
      hole: std({ color: 0x0d0d0d, metalness: 0, roughness: 1 }),
      tungsten: std({ color: 0xa39f99, metalness: 1, roughness: 0.32 }),
    };

    /* extrusions come out faceted: average normals across neighboring faces that differ by less than 20 degrees */
    const soften = (g) => {
      const f = g.index ? g.toNonIndexed() : g, p = f.attributes.position, n = f.attributes.normal, at = new Map(), out = new Float32Array(n.array.length);
      const fn = new Float32Array(n.array.length), a = new T.Vector3(), b = new T.Vector3(), c = new T.Vector3();
      for (let i = 0; i < p.count; i += 3) {
        a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, i + 1).sub(a); c.fromBufferAttribute(p, i + 2).sub(a);
        b.cross(c).normalize();
        for (let k = i; k < i + 3; k++) { b.toArray(fn, k * 3); const id = Math.round(p.getX(k) * 1e3) + ',' + Math.round(p.getY(k) * 1e3) + ',' + Math.round(p.getZ(k) * 1e3); at.has(id) ? at.get(id).push(k) : at.set(id, [k]); }
      }
      for (const ks of at.values()) for (const k of ks) {
        let x = 0, y = 0, z = 0; const X = fn[k * 3], Y = fn[k * 3 + 1], Z = fn[k * 3 + 2];
        for (const j of ks) { const u = fn[j * 3], v = fn[j * 3 + 1], w = fn[j * 3 + 2]; if (u * X + v * Y + w * Z > 0.94) { x += u; y += v; z += w; } }
        const l = Math.hypot(x, y, z) || 1; out.set([x / l, y / l, z / l], k * 3);
      }
      f.setAttribute('normal', new T.BufferAttribute(out, 3));
      return f;
    };

    /* ---------- small solid builder: surfaces of revolution with crisp edges, optional cut sector ---------- */
    const solidBuilder = () => {
      const P = [], N = [];
      const tri = (m, a, b, c, na, nb, nc) => { (P[m] = P[m] || []).push(...a, ...b, ...c); (N[m] = N[m] || []).push(...na, ...nb, ...nc); };
      const at = (r, t, z) => [r * Math.cos(t), r * Math.sin(t), z];
      const B = {
        tri,
        quad(m, a, b, c, d, na, nb = na, nc = nb, nd = na) { tri(m, a, b, c, na, nb, nc); tri(m, a, c, d, na, nc, nd); },
        /* pts: closed [r, z, material?] outline, counter-clockwise with r to the right and z up */
        revolve(pts, { a0 = 0, a1 = TAU, m = 0, seg = 96 } = {}) {
          const n = pts.length, steps = Math.max(2, Math.round((seg * (a1 - a0)) / TAU));
          const nor = pts.map((p, i) => { const q = pts[(i + 1) % n], l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1; return [(q[1] - p[1]) / l, -(q[0] - p[0]) / l]; });
          const blend = (u, v) => { if (u[0] * v[0] + u[1] * v[1] < 0.9) return u; const x = u[0] + v[0], y = u[1] + v[1], l = Math.hypot(x, y); return [x / l, y / l]; };
          for (let i = 0; i < n; i++) {
            const p = pts[i], q = pts[(i + 1) % n];
            if (p[0] < 1e-6 && q[0] < 1e-6) continue;
            const np = blend(nor[i], nor[(i + n - 1) % n]), nq = blend(nor[i], nor[(i + 1) % n]), mi = p[2] ?? m;
            for (let k = 0; k < steps; k++) {
              const t = a0 + ((a1 - a0) * k) / steps, u = a0 + ((a1 - a0) * (k + 1)) / steps;
              B.quad(mi, at(p[0], t, p[1]), at(p[0], u, p[1]), at(q[0], u, q[1]), at(q[0], t, q[1]), at(np[0], t, np[1]), at(np[0], u, np[1]), at(nq[0], u, nq[1]), at(nq[0], t, nq[1]));
            }
          }
          if (a1 - a0 < TAU - 1e-6) { B.face(pts, a0, false); B.face(pts, a1, true); }
          return B;
        },
        /* flat section face through the outline at angle t */
        face(pts, t, end, m = 1) {
          const c = pts.map((p) => new T.Vector2(p[0], p[1])), v = pts.map((p) => at(p[0], t, p[1]));
          const nn = end ? [-Math.sin(t), Math.cos(t), 0] : [Math.sin(t), -Math.cos(t), 0];
          for (const [i, j, k] of T.ShapeUtils.triangulateShape(c, [])) end ? tri(m, v[i], v[k], v[j], nn, nn, nn) : tri(m, v[i], v[j], v[k], nn, nn, nn);
        },
        /* add an existing three.js geometry, moved by (x, y, z) and turned about Z */
        add(g, m = 0, x = 0, y = 0, z = 0, rz = 0) {
          const f = g.type === 'ExtrudeGeometry' ? soften(g) : g.index ? g.toNonIndexed() : g;
          f.applyMatrix4(new T.Matrix4().makeRotationZ(rz).setPosition(x, y, z));
          const p = f.attributes.position.array, q = f.attributes.normal.array;
          P[m] = P[m] || []; N[m] = N[m] || [];
          for (let i = 0; i < p.length; i++) { P[m].push(p[i]); N[m].push(q[i]); }
          g.dispose(); f.dispose();
          return B;
        },
        geometry() {
          const g = new T.BufferGeometry(), pos = [], nor = [];
          P.forEach((p, m) => { g.addGroup(pos.length / 3, p.length / 3, m); for (let i = 0; i < p.length; i++) { pos.push(p[i]); nor.push(N[m][i]); } });
          g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
          g.setAttribute('normal', new T.Float32BufferAttribute(nor, 3));
          return g;
        },
        at,
      };
      return B;
    };
    const polar = (r, t) => [r * Math.cos(t), r * Math.sin(t)];
    const hexShape = (af, hole) => { const p = new T.Shape(); for (let i = 0; i < 6; i++) p[i ? 'lineTo' : 'moveTo'](...polar(af / Math.sqrt(3), i * 60 * deg)); p.closePath(); if (hole) p.holes.push(circle(hole)); return p; };
    const sector = (r0, r1, half, C = T.Shape) => { const p = new C(); p.absarc(0, 0, r1, -half, half, false); p.absarc(0, 0, r0, half, -half, true); p.closePath(); return p; };
    const three = (f) => [0, 1, 2].map((i) => f(FRONT + PI + i * 120 * deg));     // the standoff columns, clear of the opening

    /* ---------- groups ---------- */
    const rig = new T.Group(), wob = new T.Group(), colA = new T.Group(), colB = new T.Group();
    rig.rotation.x = -PI / 2;                        // local +Z becomes world +Y
    root.add(rig); rig.add(wob); wob.add(colA, colB);
    const movers = [];                               // {node, z0, z1, off}: axial travel and extent of each part
    const part = (col, z0, z1, off, ...kids) => { const g = new T.Group(); g.add(...kids); col.add(g); movers.push({ g, z0, z1, off, cart: col === colB }); return g; };
    const solid = (b, ...mats) => mesh(b.geometry(), mats.length > 1 ? mats : mats[0]);

    /* ---------- nose: tangent ogive with a threaded, sealed spigot and a pocket for the ballast ---------- */
    const rho = (R * R + NOSE * NOSE) / (2 * R), ogive = (z) => Math.sqrt(rho * rho - z * z) + R - rho;
    const nosePts = [[0, TIP], [0.95, TIP + 0.22]];
    for (let i = 0; i <= 30; i++) { const z = lerp(-NOSE + 1.5, -0.7, i / 30); nosePts.push([ogive(z), z]); }
    nosePts.push([29.3, 0], [25.3, 0], [25.3, 1], [25.85, 1.5], [25.85, 2.1], [24, 2.1], [24, 4.9], [25.85, 4.9], [25.85, 6]);
    for (let z = 6.6; z < 14; z += 1.5) nosePts.push([25.85, z], [25.85, z + 0.25], [25.05, z + 0.75], [25.05, z + 0.95]);
    nosePts.push([25.1, 15.4], [24.5, 16], [19.8, 16], [19, 15.2], [19, -22], [8, -45], [0, -45]);
    const ringPts = (rr, z, c) => Array.from({ length: 16 }, (_, i) => [rr + c * Math.cos((i * TAU) / 16), z + c * Math.sin((i * TAU) / 16)]);
    const cutArc = () => (s.cut ? { a0: FRONT + HALF, a1: FRONT - HALF + TAU } : {});
    const noseMesh = mesh(new T.BufferGeometry(), [mat('steel'), M.cutFace2]);
    const seal2 = mesh(new T.BufferGeometry(), [mat('rubber'), mat('rubber')]);

    /* ---------- shell: turned ends plus a slotted middle that follows the fins ---------- */
    const shellMesh = mesh(new T.BufferGeometry(), [M.shell, M.cutFace, M.bore, M.hole]);
    const screwAt = Array.from({ length: 6 }, (_, i) => FRONT + 30 * deg + i * 60 * deg), SCREW_R = 26.3;
    const inCut = (t) => Math.cos(t - FRONT) > Math.cos(HALF);
    const finPhase = () => ({ 3: 60, 4: 0, 6: 30, 8: 22.5 })[s.n] * deg;          // keeps fins off the section faces
    const finAt = (i) => FRONT + finPhase() + (i * TAU) / s.n;

    const buildShell = () => {
      const b = solidBuilder(), z0 = FIN_MID - s.len / 2, z1 = FIN_MID + s.len / 2, arc = s.cut ? cutArc() : { a0: finAt(0) + PI / s.n, a1: finAt(0) + PI / s.n + TAU };
      b.revolve([[26.6, 0], [29.3, 0], [R, 0.7], [R, z0], [BORE, z0, 2], [BORE, 0.8, 2]], arc);
      b.revolve([[BORE, z1], [R, z1], [R, 119.4], [29.3, 119.9], [29.3, 121.1], [R, 121.6], [R, SHELL - 0.7], [29.3, SHELL], [23.3, SHELL], [COLLAR, SHELL - 0.8, 2], [COLLAR, 121.5, 2], [BORE, 117.5, 2]], arc);
      /* slotted length: outer surface broken by fin slots, plain bore, section faces */
      const { a0, a1 } = arc, half = Math.asin(SLOT_W / 2 / R), cell = (a1 - a0) / Math.round((96 * (a1 - a0)) / TAU);
      const facet = (r, t) => (r * Math.cos(cell / 2)) / Math.cos(((t - a0) % cell) - cell / 2);   // stay on the same facets as the turned ends, so no pinholes at the joints
      const strip = (r, t0, t1, sign, m) => {
        const cuts = [t0];
        for (let k = Math.floor((t0 - a0) / cell + 1.0001); a0 + k * cell < t1 - 1e-4; k++) cuts.push(a0 + k * cell);
        cuts.push(t1);
        for (let i = 0; i < cuts.length - 1; i++) {
          let t = cuts[i], u = cuts[i + 1];
          const mid = (t + u) / 2, rt = facet(r, lerp(mid, t, 0.9999)), ru = facet(r, lerp(mid, u, 0.9999)), R0 = sign < 0 ? ru : rt, R1 = sign < 0 ? rt : ru;
          if (sign < 0) [t, u] = [u, t];
          const nt = b.at(sign, t, 0), nu = b.at(sign, u, 0);
          b.quad(m, b.at(R0, t, z0), b.at(R1, u, z0), b.at(R1, u, z1), b.at(R0, t, z1), nt, nu, nu, nt);
        }
      };
      strip(BORE, a0, a1, -1, 2);
      const slots = Array.from({ length: s.n }, (_, i) => finAt(i)).map((t) => a0 + ((((t - a0) % TAU) + TAU) % TAU)).filter((t) => t < a1).sort((x, y) => x - y);
      let from = a0;
      for (const t of slots) {
        strip(R, from, t - half, 1, 0);
        const c = Math.cos(t), n = Math.sin(t), loc = (x, y, z) => [x * c - y * n, x * n + y * c, z], w = SLOT_W / 2, xo = R * Math.cos(half);
        const wall = (xa, ya, xb, yb, nx, ny) => b.quad(0, loc(xa, ya, z0), loc(xb, yb, z0), loc(xb, yb, z1), loc(xa, ya, z1), loc(nx, ny, 0));
        wall(xo, -w, SLOT_R, -w, 0, 1); wall(SLOT_R, -w, SLOT_R, w, 1, 0); wall(SLOT_R, w, xo, w, 0, -1);
        from = t + half;
      }
      strip(R, from, a1, 1, 0);
      if (s.cut) { const box = [[BORE, z0], [R, z0], [R, z1], [BORE, z1]]; b.face(box, a0, false); b.face(box, a1, true); }
      /* tapped holes in the collar for the cap screws */
      for (const t of screwAt) if (!s.cut || !inCut(t)) b.add(new T.CircleGeometry(1.35, 20), 3, ...polar(SCREW_R, t), SHELL + 0.04);
      shellMesh.geometry.dispose(); shellMesh.geometry = b.geometry();
    };
    const buildNose = () => {
      noseMesh.geometry.dispose(); noseMesh.geometry = solidBuilder().revolve(nosePts, cutArc()).geometry();
      seal2.geometry.dispose(); seal2.geometry = solidBuilder().revolve(ringPts(24.95, 3.5, 0.95), cutArc()).geometry();
    };

    /* ---------- fins ---------- */
    const finOutline = ({ len, h } = s) => {
      const z0 = -len / 2, z1 = len / 2, rake = Math.min(h * 1.35, len * 0.32), tail = h * 0.45, tip = R + h, c = Math.min(2.4, h * 0.3);
      const pts = [[SLOT_R + 0.1, z0 + 0.1], [R, z0 + 0.1], [tip, z0 + rake], [tip, z1 - tail], [R, z1 - 0.1], [SLOT_R + 0.1, z1 - 0.1]];
      const p = new T.Shape(), to = (a, b, d) => { const l = Math.hypot(b[0] - a[0], b[1] - a[1]); return [a[0] + ((b[0] - a[0]) * d) / l, a[1] + ((b[1] - a[1]) * d) / l]; };
      p.moveTo(...pts[0]); p.lineTo(...pts[1]);
      for (const i of [2, 3]) { p.lineTo(...to(pts[i], pts[i - 1], c)); p.quadraticCurveTo(...pts[i], ...to(pts[i], pts[i + 1], c)); }   // rounded tip corners
      p.lineTo(...pts[4]); p.lineTo(...pts[5]); p.closePath();
      return p;
    };
    /* one exposed face, clipped at the shell surface: its area (mm2) and the first moment of that area about the
       body axis (mm3). Sand pressing evenly on the fins resists a twist in proportion to that moment. */
    const finFace = (shape) => {
      const p = shape.getPoints(12), q = [];
      p.forEach((a, i) => { const b = p[(i + 1) % p.length], ina = a.x >= R, inb = b.x >= R; if (ina) q.push(a); if (ina !== inb) q.push(a.clone().lerp(b, (R - a.x) / (b.x - a.x))); });
      let A = 0, X = 0;
      q.forEach((a, i) => { const b = q[(i + 1) % q.length], c = a.x * b.y - b.x * a.y; A += c / 2; X += ((a.x + b.x) * c) / 6; });
      return { area: Math.abs(A), twist: Math.abs(X) };
    };
    const compare = (o) => { const f = finFace(finOutline(o)); return { twist: f.twist * o.n, area: f.area * o.n }; };
    const first = compare(s), most = compare({ n: 8, len: LEN[1], h: TALL[1] });      // the fins it starts with, and the largest
    const fins = new T.Group(), finMeshes = Array.from({ length: 8 }, () => {
      const f = new T.Group(), m = mesh(new T.BufferGeometry(), M.fin);
      f.add(m); fins.add(f); return m;
    });
    fins.position.z = FIN_MID;
    let faceArea = 0;
    const buildFins = () => {
      const shape = finOutline(), g = soften(extrude(shape, FIN_T, 0.75, 10));
      faceArea = finFace(shape).area;
      g.rotateX(PI / 2);                             // outline axes (x, y) become (radial, axial)
      finMeshes[0].geometry.dispose();
      finMeshes.forEach((m, i) => { m.geometry = g; m.parent.rotation.z = finAt(i); m.visible = i < s.n && !(s.cut && inCut(finAt(i))); });
    };

    /* ---------- top cap, seals, screws, gland ---------- */
    const capB = solidBuilder()
      .add(extrude(disc(R, [circle(6), ...screwAt.map((t) => circle(1.7, ...polar(SCREW_R, t)))]), 6, 0.7, 64), 0, 0, 0, SHELL + 3)
      .revolve([[3.4, 122], [21.6, 122], [22.4, 122.8], [22.4, 127.6], [20.3, 127.6], [20.3, 130.4], [22.4, 130.4], [22.4, 136.2], [3.4, 136.2]])
      .revolve([[6, 141.8], [12.6, 141.8], [12.6, 142.2], [12, 142.8], [12, 145.3], [11.3, 146], [6, 146]]);
    const seal1 = mesh(solidBuilder().revolve(ringPts(21.4, 129, 1.02)).geometry(), 'rubber');
    const screws = screwAt.map((t) => { const c = capScrew({ d: 3, l: 13 }); c.position.set(...polar(SCREW_R, t), CAPTOP); return c; });

    const boot = [[2.5, 164], [5, 164]];
    for (let i = 0; i < 7; i++) { const z = 165 + i * 2.3, r = 4.9 - i * 0.24; boot.push([r, z], [r, z + 1.2], [r - 0.75, z + 1.45], [r - 0.75, z + 2.1]); }
    boot.push([3.1, 181.4], [2.5, 181.8]);
    const glandB = solidBuilder()
      .add(extrude(hexShape(19), 5, 0.5), 0, 0, 0, 148.6)
      .revolve([[2.5, 137.5], [5.2, 137.5], [5.8, 138.2], [5.8, 153.5], [2.5, 153.5]])
      .add(extrude(hexShape(17), 6.5, 0.5), 0, 0, 0, 155.6, 30 * deg)
      .revolve([[2.5, 158.6], [8.3, 158.6], [8.3, 160], [7.6, 162.2], [6.3, 163.8], [5, 164.6], [2.5, 164.6]]);
    const cablePath = new T.CatmullRomCurve3([[0, 0, 138], [0, 0, 168], [0, 0, 180], [1.6, 0.6, 189], [5, 2, 197]].map((p) => new T.Vector3(...p)));
    const cable = mesh(new T.TubeGeometry(cablePath, 40, 2.35, 18), 'rubber');
    const cableEnd = new T.Group(), endDir = cablePath.getTangent(1);
    cableEnd.position.copy(cablePath.getPoint(1)); cableEnd.quaternion.setFromUnitVectors(new T.Vector3(0, 0, 1), endDir);
    cableEnd.add(mesh(new T.CircleGeometry(2.35, 24), 'graphite'));
    [['copper', 0], ['copper', 1], ['copper', 2], ['copper', 3]].forEach(([m, i]) => {
      const p = polar(1.05, i * 90 * deg), j = mesh(cyl(0.72, 2.2, 14), i % 2 ? 'bone' : 'graphite'), w = mesh(cyl(0.42, 2.6, 12), m);
      j.position.set(...p, 1.1); w.position.set(...p, 3.2); cableEnd.add(j, w);
    });

    /* ---------- cartridge: ballast, plates, standoffs ---------- */
    const ballast = mesh(solidBuilder().revolve([[0, -44.5], [7.2, -44.5], [7.9, -44], [18.7, -21.8], [18.7, 6.6], [17.9, 7.1], [17.9, 8.6], [18.7, 9.1], [18.7, 15], [17.8, 15.95], [2.5, 15.95], [2.5, 4], [0, 2.8]]).geometry(), M.brass);
    const postHoles = (r) => three((t) => circle(r, ...polar(POST, t)));
    const WIRE = FRONT + 152 * deg, WIRE_R = 18.5;
    const motorPlate = mesh(soften(extrude(disc(22.2, [circle(2.7), ...postHoles(1.3)]), 4, 0.4, 48)), 'aluminum'); motorPlate.position.z = 18;
    /* bearing plate: lightened disc with a bearing pocket open toward +Z (up = 1) or -Z (up = -1), centered on z */
    const bearingPlate = (z, up) => {
      const slots = three((t) => { const p = sector(12.6, 16.8, 27 * deg, T.Path); return new T.Path(p.getPoints(16).map((v) => v.rotateAround(new T.Vector2(), t + 60 * deg))); });
      const slotsOk = slots.map((p) => new T.Path(p.getPoints().reverse()));
      const g = solidBuilder().add(extrude(disc(22.2, [circle(10), ...postHoles(1.3), circle(2.7, ...polar(WIRE_R, WIRE)), ...slotsOk]), 5, 0.4, 48));
      const hub = [[5.6, -3], [10.3, -3], [10.9, -2.4], [10.9, 2.4], [10.3, 3], [8.4, 3], [8.05, 2.65], [8.05, -2], [5.6, -2]];
      g.revolve(up > 0 ? hub : hub.map(([r, zz]) => [r, -zz]).reverse());
      const m = mesh(g.geometry(), 'aluminum'); m.position.z = z; return m;
    };
    const posts = (z0, z1) => three((t) => { const m = mesh(extrude(hexShape(4.5), z1 - z0, 0.3), M.brass); m.position.set(...polar(POST, t), (z0 + z1) / 2); return m; });

    /* ---------- outrunner motor: 12-slot stator inside a 14-magnet bell ---------- */
    const statorB = solidBuilder()
      .add(extrude(disc(12.4, [circle(2.4), ...[45, 135, 225, 315].map((a) => circle(1.25, ...polar(9.6, a * deg)))]), 3, 0.4, 48), 0, 0, 0, 21.5)
      .revolve([[2.4, 22.9], [6.4, 22.9], [4.6, 25], [4.6, 40.4], [4.2, 40.8], [2.4, 40.8]]);
    const lam = [];                                  // lamination outline: twelve T-shaped teeth on a core ring
    for (let i = 0; i < 12; i++) {
      const c = i * 30 * deg, w = 0.95, q = (x, y) => lam.push([x * Math.cos(c) - y * Math.sin(c), x * Math.sin(c) + y * Math.cos(c)]);
      q(6.9 * Math.cos(-15 * deg), 6.9 * Math.sin(-15 * deg)); q(6.85, -w); q(10.9, -w); q(11.35, -11.6 * Math.sin(12 * deg));
      for (let k = -4; k <= 4; k++) q(...polar(12.4, k * 3 * deg));
      q(11.35, 11.6 * Math.sin(12 * deg)); q(10.9, w); q(6.85, w);
    }
    const lamShape = kit.toShape(lam); lamShape.holes.push(circle(4.6));
    statorB.add(extrude(lamShape, 12, 0.15, 8), 1, 0, 0, 32.5);
    const stator = solid(statorB, mat('aluminum'), mat('darkSteel'));
    /* each coil is four rounded loops that widen with radius */
    const loopShape = (w, l, r) => { const p = new T.Shape(); p.moveTo(-w + r, -l); p.lineTo(w - r, -l); p.quadraticCurveTo(w, -l, w, -l + r); p.lineTo(w, l - r); p.quadraticCurveTo(w, l, w - r, l); p.lineTo(-w + r, l); p.quadraticCurveTo(-w, l, -w, l - r); p.lineTo(-w, -l + r); p.quadraticCurveTo(-w, -l, -w + r, -l); return p; };
    const coilB = solidBuilder();
    for (let j = 0; j < 4; j++) {
      const g = extrude(loopShape(1.5 + j * 0.24, 7.2 + j * 0.12, 1), 0.92, 0.3, 5);
      g.rotateX(PI / 2); g.rotateZ(PI / 2);          // loop stands on the tooth: wide = tangential, long = axial
      coilB.add(g, 0, 7.5 + j * 0.94, 0, 0);
    }
    const coils = new T.InstancedMesh(coilB.geometry(), mat('copper'), 12);
    for (let i = 0; i < 12; i++) coils.setMatrixAt(i, new T.Matrix4().makeRotationZ(i * 30 * deg).setPosition(0, 0, 32.5));

    const windows = Array.from({ length: 6 }, (_, i) => new T.Path(sector(6.4, 12.6, 21 * deg, T.Path).getPoints(12).map((v) => v.rotateAround(new T.Vector2(), i * 60 * deg)).reverse()));
    const bellB = solidBuilder()
      .revolve([[14.25, 24.2], [15.1, 24.2], [15.5, 24.6], [15.5, 26.6], [15.2, 26.9], [15.2, 27.5], [15.5, 27.8], [15.5, 41.2], [14.25, 41.2]])
      .add(extrude(disc(15.5, [circle(2), ...windows]), 2, 0.5, 64), 0, 0, 0, 42)
      .revolve([[1.9, 40.9], [4.4, 40.9], [4.4, 43.2], [4, 43.6], [1.9, 43.6]])
      .add(cyl(2, 28, 32), 1, 0, 0, 35);
    for (let i = 0; i < 14; i++) bellB.add(extrude(sector(12.95, 14.3, 11 * deg), 14, 0.15, 6), 2 + (i % 2), 0, 0, 32.6, (i * 360 * deg) / 14);
    const bell = solid(bellB, M.bell, mat('steel'), mat('steel'), M.bore);
    const bellSpin = new T.Group(); bellSpin.add(bell);

    /* three phase leads; the straight run shortens as the cartridge comes apart */
    const leads = new T.Group(), leadRun = new T.Group();
    [-1.75, 0, 1.75].forEach((o, i) => {
      const m = ['graphite', 'bone', 'graphite'][i], pts = [[11, 25 - 0.9], [14, 24.4], [17.4, 24.4], [WIRE_R, 26.5]].map(([r, z]) => new T.Vector3(r, o * (r / WIRE_R), z));
      pts[0].z = pts[1].z = 23.9 + 0.1;
      leads.add(mesh(new T.TubeGeometry(new T.CatmullRomCurve3(pts), 20, 0.62, 10), m));
      const run = mesh(cyl(0.62, 82.5, 10), m); run.position.set(WIRE_R, o, 41.25); leadRun.add(run);
    });
    leadRun.position.z = 26.5; leads.add(leadRun); leads.rotation.z = WIRE;

    /* ---------- jaw coupling: two hubs and an elastomer spider ---------- */
    const coupB = solidBuilder()
      .revolve([[2, 44.2], [7.4, 44.2], [8, 44.8], [8, 49.6], [2, 49.6]]).revolve([[2.5, 54.4], [8, 54.4], [8, 59.2], [7.4, 59.8], [2.5, 59.8]]);
    for (let i = 0; i < 3; i++) {
      coupB.add(extrude(sector(3.6, 8, 21 * deg), 4.4, 0.2, 10), 0, 0, 0, 51.7, i * 120 * deg);
      coupB.add(extrude(sector(3.6, 8, 21 * deg), 4.4, 0.2, 10), 0, 0, 0, 52.3, (i * 120 + 60) * deg);
      for (const a of [i * 120 + 30, i * 120 + 90]) coupB.add(extrude(sector(3.4, 7.7, 8 * deg), 3.6, 0.2, 6), 1, 0, 0, 52, a * deg);
    }
    coupB.add(new T.CircleGeometry(1.1, 6).rotateX(PI / 2), 2, 0, -8.03, 46.9).add(new T.CircleGeometry(1.1, 6).rotateX(PI / 2), 2, 0, -8.03, 57);
    const coupler = new T.Group(); coupler.add(solid(coupB, mat('aluminum'), mat('graphite'), M.hole));

    /* ---------- eccentric shaft and mass ---------- */
    const shaft = new T.Group();
    shaft.add(mesh(solidBuilder().revolve([[0, 54.8], [2.1, 54.8], [2.5, 55.2], [2.5, 68.1], [3.7, 68.1], [3.7, 93.9], [2.5, 93.9], [2.5, 101.3], [2.1, 101.7], [0, 101.7]], { seg: 48 }).geometry(), 'steel'));
    const eccShape = new T.Shape(), eccFlat = Math.sqrt(ECC.hub * ECC.hub - 1);     // half disc on +X joined to a round hub
    eccShape.absarc(0, 0, ECC.R, -PI / 2 + 0.06, PI / 2 - 0.06, false);
    eccShape.absarc(0, 0, ECC.hub, Math.atan2(eccFlat, 1), TAU - Math.atan2(eccFlat, 1), false);
    eccShape.closePath(); eccShape.holes.push(circle(ECC.bore));
    const ECC_Z = 81, ecc = new T.Group();
    const eccB = solidBuilder().add(extrude(eccShape, ECC.t, 0.6, 48), 0, 0, 0, ECC_Z);
    eccB.add(new T.CircleGeometry(1.7, 24).rotateY(-PI / 2), 1, -ECC.hub - 0.03, 0, ECC_Z).add(new T.RingGeometry(1.7, 2.1, 24).rotateY(-PI / 2), 0, -ECC.hub - 0.02, 0, ECC_Z);
    eccB.add(extrude(sector(15, ECC.R + 0.05, 6 * deg), ECC.t - 1.3, 0.02, 4), 2, 0, 0, ECC_Z);      // a stripe of paint, to follow the turning by eye
    ecc.add(solid(eccB, M.tungsten, M.hole, M.fin));
    /* mass and centroid offset straight from the outline (Green's theorem) */
    const { mass: eccM, r: eccR } = (() => {
      const p = eccShape.getPoints(96); let A = 0, X = 0;
      p.forEach((a, i) => { const b = p[(i + 1) % p.length], c = a.x * b.y - b.x * a.y; A += c / 2; X += ((a.x + b.x) * c) / 6; });
      const net = A - PI * ECC.bore * ECC.bore;      // the bore is centered, so it only removes area
      return { mass: (net * ECC.t * ECC.rho) / 1000, r: X / net };
    })();
    const force = (rpm) => (eccM / 1000) * (eccR / 1000) * ((rpm * TAU) / 60) ** 2;

    const brg = () => bearing({ ri: 2.5, ro: 8, w: 5, balls: 8 }), b1 = brg(), b2 = brg();
    b1.position.z = 65.5; b2.position.z = 96.5;

    /* ---------- driver board ---------- */
    const pcbB = solidBuilder().add(extrude(disc(22, [circle(3.6), ...postHoles(1.3)]), 1.6, 0.15, 48), 0, 0, 0, 109.8);
    const chip = (w, d, h, x, y, m, rz = 0) => pcbB.add(extrude(loopShape(w / 2, d / 2, 0.3), h, 0.15, 2), m, x, y, 110.6 + h / 2, rz);
    const onBoard = (r, a) => polar(r, FRONT + a * deg);
    chip(8, 8, 1.4, ...onBoard(11.5, 0), 1, FRONT);
    for (const a of [-95, -78, -61, 61, 78, 95]) chip(3.6, 4.6, 1.3, ...onBoard(14.6, a), 1, FRONT + a * deg);
    chip(9, 4.4, 5.4, ...onBoard(16, 150), 2, FRONT + 60 * deg);
    for (const a of [-24, 24, -36, 36]) chip(1.3, 2.2, 0.8, ...onBoard(16.5, a), 2, FRONT + a * deg);
    for (const a of [-140, -115]) pcbB.add(cyl(2.9, 7.6, 28), 3, ...onBoard(13.5, a), 114.4);
    const pcb = solid(pcbB, mat('pcb'), mat('graphite'), mat('bone'), M.bore);

    /* ---------- assembly, with travel for the exploded view ---------- */
    const P = {
      gland: part(colA, 137.5, 200, 72, solid(glandB, mat('graphite')), mesh(solidBuilder().revolve(boot).geometry(), 'rubber'), cable, cableEnd),
      cap: part(colA, 122, 146, 60, solid(capB, mat('aluminum'))),
      seal1: part(colA, 128, 130, 46, seal1),
      shell: part(colA, 0, 136, 30, shellMesh), fins: part(colA, 8, 112, 30, fins),
      seal2: part(colA, 2.5, 4.5, 18, seal2),
      nose: part(colA, TIP, 16, -4, noseMesh),
      pcb: part(colB, 109, 122, 140, pcb), post4: part(colB, 110.6, 122, 140, ...posts(110.6, 122)),
      post3: part(colB, 100, 109, 134, ...posts(100, 109)), plateU: part(colB, 94, 100, 134, bearingPlate(97, -1)),
      b2: part(colB, 94, 99, 124, b2), ecc: part(colB, 73, 89, 122, ecc), shaft: part(colB, 55, 102, 88, shaft),
      b1: part(colB, 63, 68, 74, b1), post2: part(colB, 68, 94, 60, ...posts(68, 94)), plateL: part(colB, 62, 68, 60, bearingPlate(65, 1)),
      coupler: part(colB, 44, 60, 55, coupler), bell: part(colB, 21, 49, 46, bellSpin), stator: part(colB, 20, 41, 21, stator, coils, leads),
      post1: part(colB, 20, 62, -17, ...posts(20, 62)), mplate: part(colB, 16, 20, -17, motorPlate),
      ballast: part(colB, -44.5, 16, -28, ballast),
    };
    const screwNodes = screws.map((c) => part(colA, 129, 145, 76, c));

    /* Taking it apart follows a real order: the cap lifts off, the cartridge is drawn up out of the shell,
       set down beside it, and only then separated. q is the eased progress of that sequence. */
    let q = 0, qTo = 0, raf = 0, lastT = 0;
    const DRAW = 186, right = new T.Vector2(1, 0);
    const pose = () => {
      const lift = smooth(q / 0.4), aside = smooth((q - 0.38) / 0.26), apart = smooth((q - 0.58) / 0.42);
      let lo = 0, hi = SHELL;
      for (const m of movers) {
        const up = m.cart ? DRAW * lift : m.z0 > 120 ? (DRAW + 12) * lift : 0;
        const z = lerp(up, m.off, apart);
        m.g.position.z = z;
        lo = Math.min(lo, m.z0 + z); hi = Math.max(hi, m.z1 + z);
      }
      finMeshes.forEach((f) => { f.position.x = 13 * apart; });
      leadRun.scale.z = lerp(1, 0.16, smooth((q - 0.4) / 0.3));
      /* the two columns always sit left and right of each other as the camera sees them */
      const d = camera.position, l = Math.hypot(d.x, d.z) || 1;
      right.set(d.z / l, d.x / l);                   // camera right in the local (x, y) plane
      const gap = camera.aspect > 1 ? 118 : 100, a = (gap / 2 - 16) * aside, b = (gap / 2 + 16) * aside;
      colA.position.set(-right.x * a, -right.y * a, 0); colB.position.set(right.x * b, right.y * b, 0);
      const k = 4.9 / (hi - lo);
      rig.scale.setScalar(k); rig.position.y = (-(hi + lo) / 2) * k;
      const st = api.stage;
      if (st.tags) st.tags.style.visibility = st.svg.style.visibility = q > 0.86 ? '' : 'hidden';
    };
    const step = (t) => {
      const dt = Math.min(0.05, (t - lastT) / 1000 || 0); lastT = t;
      q = qTo > q ? Math.min(qTo, q + dt * 0.55) : Math.max(qTo, q - dt * 0.55);
      pose(); api.invalidate();
      raf = q === qTo ? 0 : requestAnimationFrame(step);
    };

    /* ---------- dimension lines over the assembled view ---------- */
    const NS = 'http://www.w3.org/2000/svg', el = (t, a) => { const e = document.createElementNS(NS, t); for (const k in a) e.setAttribute(k, a[k]); return e; };
    const svg = el('svg', { class: 'burrower-dims', 'aria-hidden': 'true' });
    const dims = [0, 1, 2].map(() => { const g = el('g', {}), d = { g, line: el('path', {}), fill: el('path', { class: 'fill' }), text: el('text', {}) }; g.append(d.line, d.fill, d.text); svg.append(g); return d; });   // body, fin length, fin height
    view.append(svg);
    let hot = 0, cool = 0;                           // the fin dimension being changed right now, 0 for none
    const show = (i) => {
      hot = i; dims.forEach((d, j) => d.g.classList.toggle('hot', i > 0 && j === i));
      M.fin.emissive.set(i ? 0xff5a1f : 0); M.fin.emissiveIntensity = 0.35;
      clearTimeout(cool); if (i) cool = setTimeout(() => { show(0); api.invalidate(); }, 1800);
    };
    const v3 = new T.Vector3();
    let dimKey = '';
    const drawDims = () => {
      const e = camera.matrixWorld.elements, pr = camera.projectionMatrix.elements;
      const key = [q, s.n, s.len, s.h, hot, view.clientWidth, view.clientHeight, pr[0], pr[5], e[12], e[13], e[14]].join();
      if (key === dimKey) return;
      dimKey = key;
      const o = 1 - smooth(q * 12), w = view.clientWidth, H = view.clientHeight;
      svg.style.opacity = o; svg.style.display = o > 0 ? '' : 'none';
      if (o <= 0 || !w) return;
      rig.updateWorldMatrix(true, false); camera.updateMatrixWorld();
      const at = (x, z) => { v3.set(right.x * x, right.y * x, z).applyMatrix4(rig.matrixWorld).project(camera); return [(v3.x * 0.5 + 0.5) * w, (-v3.y * 0.5 + 0.5) * H]; };
      const line = (a, b) => `M${a[0].toFixed(1)} ${a[1].toFixed(1)}L${b[0].toFixed(1)} ${b[1].toFixed(1)}`;
      const head = (p, d, n = 9) => { const l = Math.hypot(d[0], d[1]) || 1, x = d[0] / l, y = d[1] / l, m = n * 0.31; return `M${p[0]} ${p[1]}L${p[0] - x * n - y * m} ${p[1] - y * n + x * m}L${p[0] - x * n + y * m} ${p[1] - y * n - x * m}Z`; };
      const sub = (a, b) => [a[0] - b[0], a[1] - b[1]], tip = R + s.h, z0 = FIN_MID - s.len / 2, z1 = FIN_MID + s.len / 2, small = w < 440;
      const put = (i, d, f, p, txt, anchor) => { const o = dims[i]; o.line.setAttribute('d', d); o.fill.setAttribute('d', f); o.text.setAttribute('x', p[0]); o.text.setAttribute('y', p[1] + 5); o.text.setAttribute('text-anchor', anchor); if (o.text.textContent !== txt) o.text.textContent = txt; };
      const linear = (i, x, za, zb, xa, xb, txt) => {
        const a = at(x, za), b = at(x, zb), sg = Math.sign(x);
        put(i, line(a, b) + line(at(xa, za), at(x + sg * 3, za)) + line(at(xb, zb), at(x + sg * 3, zb)), head(a, sub(a, b)) + head(b, sub(b, a)), [(a[0] + b[0]) / 2 + sg * 9, (a[1] + b[1]) / 2], txt, sg < 0 ? 'end' : 'start');
      };
      linear(0, -tip - 15, TIP, CAPTOP, -4, -R - 3, BODY.toFixed(0) + (small ? ' mm' : ' mm body'));
      linear(1, tip + 13, z0, z1, R + 3, R + 3, small ? s.len + ' mm' : 'Fin length ' + s.len + ' mm');
      /* fin height: from the shell surface out to the tip, drawn just below the fin */
      const zd = z0 - 13, zf = z0 + Math.min(s.h * 1.35, s.len * 0.32) - 3, a = at(R, zd), b = at(tip, zd), out = at(tip + 13, zd), n = Math.min(9, Math.hypot(...sub(a, b)) * 0.42);
      put(2, line(a, out) + line(at(R, z0 - 3), at(R, zd - 3)) + line(at(tip, zf), at(tip, zd - 3)), head(a, sub(a, b), n) + head(b, sub(b, a), n), [out[0] + 6, out[1]], small ? s.h + ' mm' : 'Fin height ' + s.h + ' mm', 'start');
    };
    api.scene.onBeforeRender = drawDims;             // covers orbit, zoom, resize and the controls in one place
    controls.addEventListener('change', pose);
    new ResizeObserver(() => requestAnimationFrame(() => { pose(); api.invalidate(); })).observe(view);

    /* ---------- schematic section through the body and the surrounding grains ---------- */
    let cv, cx, cw = 0, grains = [], phi = 0.9;
    const CH = 236, PX = 2.05;                       // canvas height, pixels per mm
    const gapToBody = (x, y) => {                    // distance in mm from a point to the shell or the nearest fin
      let g = Math.hypot(x, y) - R;
      for (let i = 0; i < s.n; i++) { const t = finAt(i), a = x * Math.cos(t) + y * Math.sin(t), b = -x * Math.sin(t) + y * Math.cos(t); g = Math.min(g, Math.hypot(Math.max(0, R - a, a - R - s.h), Math.max(0, Math.abs(b) - FIN_T / 2))); }
      return g;
    };
    const seedGrains = () => {
      if (!cw) return;
      let n = 7; const rnd = () => ((n = (n * 16807) % 2147483647) / 2147483647);
      grains = [];
      const hw = cw / 2 / PX + 4, hh = CH / 2 / PX + 4, p = 4.9;
      for (let y = -hh, row = 0; y < hh; y += p * 0.87, row++) for (let x = -hw + (row % 2) * p * 0.5; x < hw; x += p) {
        const gx = x + (rnd() - 0.5) * 1.5, gy = y + (rnd() - 0.5) * 1.5, r = 1.45 + rnd() * 0.95, a = rnd() * TAU, b = rnd() * TAU, g = gapToBody(gx, gy) - r;
        if (g > 0.75) grains.push([gx, gy, r, Math.exp(-Math.max(0, g - 1) / 5.5), a, b]);
      }
    };
    let ink = {};
    const drawPlan = () => {
      if (!cx || !cw) return;
      cx.setTransform(cv.width / cw, 0, 0, cv.height / CH, 0, 0);
      cx.clearRect(0, 0, cw, CH);
      cx.translate(cw / 2, CH / 2); cx.scale(PX, -PX);                  // y up, seen from above
      for (const [x, y, r, near, a, b] of grains) {
        const m = near * 1.15;
        cx.globalAlpha = 1; cx.fillStyle = near > 0.3 ? ink.pop : ink.mut;
        cx.globalAlpha = near > 0.3 ? 0.35 + near * 0.65 : 0.34;
        cx.beginPath(); cx.arc(x + m * Math.cos(phi + a), y + m * Math.sin(phi + b), r, 0, TAU); cx.fill();
      }
      cx.globalAlpha = 1;
      cx.save(); cx.translate(-Math.cos(phi) * 1.1, -Math.sin(phi) * 1.1);   // the body swings opposite the mass
      cx.fillStyle = ink.fg; cx.beginPath(); cx.arc(0, 0, R, 0, TAU); cx.arc(0, 0, BORE, 0, TAU, true); cx.fill();
      for (let i = 0; i < s.n; i++) { cx.save(); cx.rotate(finAt(i)); cx.fillRect(R - 0.5, -FIN_T / 2, s.h + 0.5, FIN_T); cx.restore(); }
      cx.save(); cx.rotate(phi); cx.fillStyle = ink.mut;
      cx.beginPath(); cx.arc(0, 0, ECC.R, -PI / 2, PI / 2); cx.arc(0, 0, ECC.hub, PI / 2, PI * 1.5); cx.fill();
      cx.fillStyle = ink.g; cx.beginPath(); cx.arc(0, 0, ECC.bore, 0, TAU); cx.fill();
      /* force on the body, drawn to scale between speeds */
      const len = 6 + (22 * force(s.rpm)) / force(6000) + ECC.R;
      cx.fillStyle = cx.strokeStyle = ink.pop; cx.lineWidth = 1.7;
      cx.beginPath(); cx.moveTo(0, 0); cx.lineTo(len, 0); cx.stroke();
      cx.beginPath(); cx.moveTo(len + 5, 0); cx.lineTo(len - 1.5, 3.4); cx.lineTo(len - 1.5, -3.4); cx.fill();
      cx.restore(); cx.restore();
    };

    /* ---------- controls ---------- */
    const ctl = {};
    const ups = {};                                  // the two comparison bars
    const report = () => {
      const now = compare(s), top = Math.max(most.twist / first.twist, most.area / first.area);
      for (const k in ups) { const v = now[k] / first[k]; ups[k].b.textContent = v.toFixed(1) + '\u00d7'; ups[k].i.style.width = (v / top) * 100 + '%'; }
      ctl.write?.('area', ((faceArea * 2 * s.n) / 100).toFixed(0) + ' cm\u00b2');
      ctl.write?.('span', 2 * (R + s.h) + ' mm');
      ctl.write?.('slender', (BODY / (2 * R)).toFixed(2));
      ctl.write?.('ecc', eccM.toFixed(0) + ' g at ' + eccR.toFixed(1) + ' mm');
      ctl.write?.('force', force(s.rpm).toFixed(0) + ' N');
    };
    const refit = () => { buildShell(); buildFins(); pose(); seedGrains(); drawPlan(); report(); if (P.finPart?.row) P.finPart.row.querySelector('.q').textContent = '\u00d7' + s.n; };
    buildNose(); buildShell(); buildFins();

    const turn = () => {
      bellSpin.rotation.z = coupler.rotation.z = shaft.rotation.z = ecc.rotation.z = phi;
      for (const b of [b1, b2]) { b.userData.inner.rotation.z = phi; b.userData.orbit.rotation.z = phi * 0.348; }   // cage rate for a fixed outer race: (1 - d/D) / 2
      /* the body reacts opposite the mass; drawn larger than life, pivoting low in the nose */
      const A = 0.75 * (1 - smooth(q * 8)), wy = (-Math.cos(phi) * A) / 141, wx = (Math.sin(phi) * A) / 141;
      wob.rotation.set(wx, wy, 0); wob.position.set(60 * wy, -60 * wx, 0);
    };

    const item = (name, note, nodes, side, anchor, extra = {}) => ({ name, note, nodes: [].concat(nodes), side, anchor, ...extra });
    const near = (r, z, a = 0) => [...polar(r, FRONT + a * deg), z];
    ctl.parts = [
      item('Cable gland and tether', 'Power in, strain relieved at the boot', P.gland, 'left', near(8, 156, -60), { explode: [0, 0, 0] }),   // the zero offset switches on the slider; pose() does the moving
      item('Cap screws', 'M3, into the shell collar', screwNodes, 'left', [0, 0, 1.5], { qty: 6, anchorNode: screws[4] }),
      item('Top cap', 'Aluminum, clamps the cartridge down', P.cap, 'left', near(30, 139, -60)),
      item('O-rings', 'Seal cap and nose', [P.seal1, P.seal2], 'left', near(22.4, 129, -60), { qty: 2 }),
      item('Shell', 'Anodised tube, thicker collar on top', P.shell, 'left', near(30, 113, -62)),
      item('Fins', 'Printed, in slots; resist body spin', P.fins, 'left', near(36, 40, -90)),
      item('Ogive nose', 'Steel, threads into the shell', P.nose, 'left', near(24, -34, -60)),
      item('Driver board', 'Generic motor controller', [P.pcb], 'right', near(22, 110, 60)),
      item('Bearing plates', 'Aluminum, one pocket each', [P.plateU, P.plateL], 'right', near(22, 97, 60), { qty: 2 }),
      item('Ball bearings', '5 × 16 × 5 mm, carry the shaking load', [P.b2, P.b1], 'right', near(8, 97, 50), { qty: 2 }),
      item('Eccentric mass', 'Tungsten alloy half disc', P.ecc, 'right', [0, 0, 81]),
      item('Eccentric shaft', 'Steel, shouldered between bearings', P.shaft, 'right', near(3, 84, 60)),
      item('Jaw coupling', 'Elastomer spider takes up misalignment', P.coupler, 'right', near(8, 57, 60)),
      item('Motor bell', '14 magnets, turns with its shaft', P.bell, 'right', near(15.5, 34, 60)),
      item('Motor stator', '12 wound teeth, fixed to the plate', P.stator, 'right', near(12.4, 32, 60)),
      item('Standoffs', 'Brass hex, tie the cartridge together', [P.post1, P.post2, P.post3, P.post4], 'right', [...polar(POST, FRONT + 60 * deg), 34], { qty: 12 }),
      item('Motor plate', 'Aluminum', P.mplate, 'right', near(22, 18, 40)),
      item('Ballast slug', 'Brass, bolted under the motor plate', P.ballast, 'right', near(18.7, -8, 60)),
    ];
    P.finPart = ctl.parts[5]; P.finPart.qty = s.n;

    ctl.controls = [
      { type: 'seg', id: 'view', label: 'Shell', options: [['cut', 'Cutaway'], ['whole', 'Whole']], value: 'cut', on(v) { s.cut = v === 'cut'; buildNose(); refit(); } },
      { type: 'seg', id: 'fins', label: 'Number of fins', options: [3, 4, 6, 8], value: s.n, on(v) { s.n = +v; refit(); } },
      { type: 'range', id: 'length', label: 'Fin length, along the body', min: LEN[0], max: LEN[1], step: 4, value: s.len, unit: ' mm', on(v) { s.len = v; show(1); refit(); } },
      { type: 'range', id: 'height', label: 'Fin height, out from the body', min: TALL[0], max: TALL[1], step: 1, value: s.h, unit: ' mm', on(v) { s.h = v; show(2); refit(); } },
      { type: 'range', id: 'speed', label: 'Motor speed', min: 600, max: 6000, step: 100, value: s.rpm, unit: ' rpm', on(v) { s.rpm = v; report(); drawPlan(); } },
    ];
    ctl.readouts = [
      { id: 'area', label: 'Fin side area, both faces' }, { id: 'span', label: 'Diameter over fin tips' }, { id: 'slender', label: 'Body length to diameter' },
      { id: 'ecc', label: 'Example eccentric mass' }, { id: 'force', label: 'Its rotating force, m\u00b7r\u00b7\u03c9\u00b2' },
    ];
    ctl.onReady = report;

    ctl.onExplode = (k) => {
      const st = api.stage, jump = LG.reduced || (k === st.kTo && Math.abs(k - qTo) > 0.3);   // an instant set, not a drag
      qTo = k;
      if (jump) { cancelAnimationFrame(raf); raf = 0; q = k; }
      if (!raf && q !== qTo) { lastT = performance.now(); raf = requestAnimationFrame(step); }
      pose(); turn();
    };

    ctl.update = (dt) => {
      phi = (phi + (dt * s.rpm * TAU) / 60 / SLOW) % (TAU * 1000);
      turn(); drawPlan();
    };

    ctl.panel = (box) => {
      const css = document.createElement('style');
      css.textContent = `
        .burrower-dims { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; z-index: 1; }
        .burrower-dims path { fill: none; stroke: var(--fg); stroke-width: 1; opacity: 0.7; }
        .burrower-dims path.fill { fill: var(--fg); stroke: none; opacity: 0.85; }
        .burrower-dims text { font: 500 14px var(--font); fill: var(--fg); font-variant-numeric: tabular-nums; }
        .burrower-dims .hot path { stroke: var(--roe); stroke-width: 2.5; opacity: 1; }
        .burrower-dims .hot path.fill { fill: var(--roe); stroke: none; }
        .burrower-dims .hot text { font-size: 17px; font-weight: 640; }
        .burrower-fins p { font-size: 0.9rem; line-height: 1.45; color: var(--mut); margin-top: 12px; }
        .burrower-fins .bars i { background: var(--roe); }
        .burrower-plan { margin-top: 26px; }
        .burrower-plan h4 { margin-top: 0; }
        .burrower-plan canvas { display: block; width: 100%; height: ${CH}px; }
        .burrower-plan p { font-size: 0.9rem; line-height: 1.45; color: var(--mut); margin-top: 10px; }`;
      cv = LG.h('canvas', { role: 'img', 'aria-label': 'Schematic section looking down the shaft: the eccentric mass turns, the body swings the opposite way, and the grains touching it shake loose.' });
      box.append(css, LG.h('div', { class: 'burrower-plan' }, LG.h('h4', {}, 'Looking down the shaft'), cv,
        LG.h('p', {}, 'The spinning mass pulls the body round in small circles. Grains touching it, in orange, loosen and stop holding it up, so it settles under its own weight. The fins resist the motor turning the body. Fin height shows here; fin length runs into the page.'),
        LG.h('p', {}, `Schematic, not a simulation. Motion is shown at 1/${SLOW} of the set speed, with the wobble enlarged. The example mass assumes ${ECC.rho} g/cm³ tungsten alloy.`)));
      const bar = (k, label) => { ups[k] = { b: LG.h('b'), i: LG.h('i') }; return LG.h('div', {}, LG.h('span', {}, label), ups[k].b, ups[k].i); };
      api.panel.querySelector('#burrower-height').closest('.field').after(LG.h('div', { class: 'burrower-fins' }, LG.h('div', { class: 'bars' }, bar('twist', 'Grip against spinning'), bar('area', 'Fin surface rubbing on sand')),
        LG.h('p', {}, 'Compared with the fins it starts with. Longer or taller fins hold the body steadier against the motor, but give the sand more surface to drag on. Estimated from fin shape alone.')));
      report();
      cx = cv.getContext('2d');
      new ResizeObserver(() => {
        const w = cv.clientWidth, c = getComputedStyle(cv), pr = Math.min(2, devicePixelRatio || 1);
        if (!w) return;
        cw = w; cv.width = w * pr; cv.height = CH * pr;
        ink = { fg: c.getPropertyValue('--fg'), mut: c.getPropertyValue('--mut'), pop: '#ff5a1f', g: c.getPropertyValue('--g') };
        seedGrains(); drawPlan();
      }).observe(cv);
    };
    return ctl;
  },
});

/* Nineteen of my SolidWorks frames for the burrowing robot, grouped by the month I saved them. */
(() => {
  const LG = window.LG, { h, clamp, smooth } = LG;

  // key, name, note
  const SETS = [
    ['September: first shapes', [
      ['p2', 'Straight fins', 'Four flat fins on a 9 mm hub, closed by a cup-shaped cap.'],
      ['p3', 'Pointed nose', 'The same fins with a 7.5 mm cone added at the tip.'],
      ['p3v', 'Tapered fins', 'Fins cut back toward the nose, taking surface area from 36.9 down to 28.5 cm².'],
    ]],
    ['September: one cross-section, four outlines', [
      ['csa1', 'Round body', 'The baseline for four outlines that each enclose 168 mm², or 122 mm² of material around the bore.'],
      ['csa2', 'Shallow flutes', 'The same 168 mm² outline area, pressed in on four sides.'],
      ['csa3', 'Deep flutes', 'The same area again, with the corners drawn out further.'],
      ['csa4', 'Four-point star', 'Still the same area, now with 68% more surface than the round body.'],
    ]],
    ['October: new ways to close it', [
      ['lock0', 'Twist-lock cap', 'A tab on the cap drops into a slot, then turns in a ring groove inside the frame.'],
      ['split', 'Split shell', 'Two halves with interlocking teeth, so the body opens lengthwise.'],
    ]],
    ['October: fin count, with the twist-lock', [
      ['lock3', 'Three fins', 'Three long fins, reaching 21.6 mm from the axis.'],
      ['lock4', 'Four fins', 'Four fins, reaching 20.0 mm from the axis.'],
      ['lock6', 'Six fins', 'Six shorter fins, reaching 17.5 mm from the axis.'],
      ['lock8', 'Eight fins', 'Eight fins, reaching 16.3 mm from the axis.'],
    ]],
    ['November: fin count, slim hub', [
      ['slim3', 'Three fins, slim hub', 'Back to the 9 mm hub, with three fins.'],
      ['slim6', 'Six fins, slim hub', 'Six fins on the 9 mm hub.'],
      ['slim8', 'Eight fins, slim hub', 'Eight fins on the 9 mm hub.'],
    ]],
    ['December: the three I tested', [
      ['short', 'Short fin', '3.75 mm thick and 20 mm across. All three test fins keep thickness × span at 75 mm².'],
      ['regular', 'Regular fin', '2.5 mm thick and 30 mm across. All three test fins keep thickness × span at 75 mm².'],
      ['long', 'Long fin', '1.875 mm thick and 40 mm across. All three test fins keep thickness × span at 75 mm².'],
    ]],
  ];

  LG.demo('frames', {
    needs: ['js/cad/frames.js'],
    camera: { pos: [6.8, 5.8, 11.1], target: [0, 2.3, 0], fov: 27, aspect: 1.15 },
    floor: -0.01, floorOpacity: 0.5, shadowSize: 4.5, env: 0.62, maxPolar: Math.PI * 0.6,
    build(api) {
      const { T, root } = api, table = new T.Group(), rig = new T.Group();
      root.scale.setScalar(0.1);
      root.add(rig); rig.add(table);

      const cache = {};
      let cur = null, curKey = '', open = 0, openTo = 0, turn = 0.5, kick = 0, grow = 1;
      const place = () => cur.userData.pose(open);

      const title = h('strong', {}), note = h('span', {}), cap = h('p', { class: 'spec' }, title, note);
      api.view.append(cap);
      const btns = {};
      let ctl;
      const pick = (key) => {
        const row = SETS.flatMap((s) => s[1]).find((r) => r[0] === key);
        if (cur) rig.remove(cur);
        const still = LG.reduced || !api.stage.playing;   // paused: jump straight to the result
        if (still) open = openTo;
        cur = cache[key] ??= LG.frame(key);
        cur.position.y = -cur.userData.info.o[1];       // stand every frame on the table
        curKey = key;
        rig.add(cur); place();
        title.textContent = row[1]; note.textContent = row[2];
        for (const [k, b] of Object.entries(btns)) b.setAttribute('aria-pressed', k === key);
        const i = cur.userData.info;
        ctl?.write?.('area', i.area.toFixed(1) + ' cm²');
        ctl?.write?.('size', `${i.size[0].toFixed(0)} × ${i.size[2].toFixed(0)} × ${i.size[1].toFixed(1)} mm`);
        const inp = api.panel.querySelector('#frames-open');
        if (inp) { inp.disabled = !cur.userData.opens; inp.closest('.field').classList.toggle('off', inp.disabled); }
        grow = still ? 1 : 0.9; kick = still ? 0 : 1.6; rig.scale.setScalar(grow);
        api.invalidate();
      };

      /* little pictures for the picker, drawn once from the same models */
      const shots = () => {
        const box = document.createElement('div'), r = LG.makeRenderer(T, box, { preserveDrawingBuffer: true });
        r.shadowMap.enabled = false; r.setPixelRatio(1); r.setSize(176, 152, false);
        const s = new T.Scene(), l = new T.DirectionalLight(0xffffff, 2.6), c = new T.PerspectiveCamera(24, 176 / 152, 1, 900);
        l.position.set(3, 6, 5); s.add(l, new T.HemisphereLight(0xffffff, 0x8a7f75, 1.5));
        c.position.set(66, 62, 92); c.lookAt(0, 13, 0);
        for (const [key, img] of Object.entries(imgs)) {
          const m = LG.frame(key, { cap: false });     // the pictures show the bare frame; the big view adds the cap
          m.rotation.y = 0.35; s.add(m); r.render(s, c); s.remove(m);
          img.src = r.domElement.toDataURL();
        }
        r.dispose(); r.forceContextLoss();
      };
      const imgs = {};
      const tray = h('div', { class: 'tray' });
      for (const [label, rows] of SETS) {
        tray.append(h('p', {}, label), h('div', {}, ...rows.map(([key, name]) => (btns[key] = h('button', { type: 'button', 'aria-label': name, title: name, 'aria-pressed': false, onclick: () => pick(key) }, (imgs[key] = h('img', { alt: '', width: 88, height: 76 })))))));
      }

      root.updateMatrixWorld();
      pick('p3');
      ctl = {
        controls: [{ id: 'open', type: 'range', label: 'Open it up', min: 0, max: 1, step: 0.01, value: 0, format: (v) => (v < 0.02 ? 'closed' : v > 0.98 ? 'open' : Math.round(v * 100) + '%'), on: (v) => { openTo = v; if (LG.reduced || !api.stage.playing) { open = v; place(); } } }],
        readouts: [{ id: 'area', label: 'Surface area' }, { id: 'size', label: 'Width × depth × height' }],
        onReady: () => pick('p3'),
        panel: () => { api.panel.prepend(tray); shots(); },
        update(dt) {
          kick *= Math.exp(-dt * 3.2);
          turn += dt * (0.28 + kick * 2.6);
          rig.rotation.y = turn;
          grow += (1 - grow) * Math.min(1, dt * 9);
          rig.scale.setScalar(grow);
          if (Math.abs(openTo - open) > 0.001) { open += (openTo - open) * Math.min(1, dt * 7); place(); }
        },
      };
      api.stage.pick = pick;
      return ctl;
    },
  });
})();

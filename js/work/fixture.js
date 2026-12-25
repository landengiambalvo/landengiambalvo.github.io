/* Sample extraction fixture from the polymer nanocomposites work. */
(() => {
  const LG = window.LG;
  LG.demo('fixture', {
    bare: true,
    needs: ['js/cad/fixture.js'],
    alt: 'SolidWorks model of a sample extraction fixture: a flat plate with a raised, round-ended tongue.',
    camera: { pos: [5.2, 5.4, 9.4], target: [0, 0.35, 0], fov: 24, aspect: 1.5 },
    floor: -0.01, floorOpacity: 0.5, shadowSize: 7, env: 0.62, maxPolar: Math.PI * 0.48,
    build(api) {
      const { T, root } = api, p = LG.part('fixture'), g = new T.Group();
      p.rotation.x = -Math.PI / 2; p.position.set(-40, 0, 15);
      g.add(p); root.add(g); root.scale.setScalar(0.085);
      g.rotation.y = -0.5;
      return { update(dt) { g.rotation.y += dt * 0.22; } };
    },
  });
})();

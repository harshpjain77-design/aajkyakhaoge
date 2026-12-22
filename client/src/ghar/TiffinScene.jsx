import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { gsap, reducedMotion } from './motion';

const mulberry = (a) => () => {
  a = (a + 0x6d2b79f5) | 0;
  let t = Math.imul(a ^ (a >>> 15), 1 | a);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

const TIER_H = 0.55; // slightly less than a tin's height, so closed tins nest
const R = 1;

function buildTiffin(rand) {
  const root = new THREE.Group();
  const steel = new THREE.MeshStandardMaterial({ color: '#dfe4e3', metalness: 1, roughness: 0.2, side: THREE.DoubleSide });
  const brass = new THREE.MeshStandardMaterial({ color: '#e0a63a', metalness: 1, roughness: 0.28 });
  const v = (x, y) => new THREE.Vector2(x, y);

  // One tin: outer wall with a rolled lip and pressed bands, then the inside wall.
  const tin = new THREE.LatheGeometry([
    v(0, 0), v(0.86, 0), v(0.95, 0.03), v(R, 0.1), v(R, 0.2), v(R + 0.02, 0.22), v(R, 0.24), v(R, 0.5),
    v(R + 0.045, 0.53), v(R + 0.055, 0.57), v(R + 0.02, 0.6), v(0.95, 0.58), v(0.95, 0.12), v(0, 0.1),
  ], 96);

  const matte = (color, roughness = 0.75) => new THREE.MeshStandardMaterial({ color, roughness, envMapIntensity: 0.35 });
  const foods = [
    () => { // rice: many small grains over a mound
      const g = new THREE.Group();
      const mound = new THREE.Mesh(new THREE.SphereGeometry(0.93, 40, 16, 0, Math.PI * 2, 0, Math.PI / 2), matte('#efe6cf'));
      mound.scale.y = 0.2;
      g.add(mound);
      const grains = new THREE.InstancedMesh(new THREE.CapsuleGeometry(0.014, 0.06, 2, 6), matte('#efe6d2', 0.7), 1500);
      const o = new THREE.Object3D();
      for (let i = 0; i < 1500; i += 1) {
        const r = Math.sqrt(rand()) * 0.9;
        const a = rand() * Math.PI * 2;
        o.position.set(Math.cos(a) * r, 0.2 * Math.sqrt(Math.max(0, 0.87 - r * r)) + 0.01, Math.sin(a) * r);
        o.rotation.set(rand() * 3, rand() * 3, 1.2 + rand());
        o.updateMatrix();
        grains.setMatrixAt(i, o.matrix);
      }
      g.add(grains);
      return g;
    },
    () => { // sabzi: chunks with peas
      const g = new THREE.Group();
      const kinds = [['#d9962a', new THREE.DodecahedronGeometry(0.12), 60], ['#c4470f', new THREE.BoxGeometry(0.15, 0.12, 0.13), 42], ['#3f7d1f', new THREE.SphereGeometry(0.065, 12, 10), 90]];
      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.93, 0.93, 0.05, 48), matte('#8a3f16'));
      g.add(base);
      const o = new THREE.Object3D();
      for (const [color, geo, n] of kinds) {
        const m = new THREE.InstancedMesh(geo, matte(color, 0.42), n);
        for (let i = 0; i < n; i += 1) {
          const r = Math.sqrt(rand()) * 0.82;
          const a = rand() * Math.PI * 2;
          o.position.set(Math.cos(a) * r, 0.05 + rand() * 0.09 * (1.2 - r), Math.sin(a) * r);
          o.rotation.set(rand() * 3, rand() * 3, rand() * 3);
          o.scale.setScalar(0.8 + rand() * 0.4);
          o.updateMatrix();
          m.setMatrixAt(i, o.matrix);
        }
        g.add(m);
      }
      return g;
    },
    () => { // dal, with a tempering of red chilli and curry leaf
      const g = new THREE.Group();
      g.add(new THREE.Mesh(new THREE.CylinderGeometry(0.94, 0.94, 0.05, 64), matte('#d98308', 0.62)));
      for (let i = 0; i < 26; i += 1) {
        const leaf = i % 3 !== 0;
        const m = new THREE.Mesh(leaf ? new THREE.SphereGeometry(0.075, 10, 6) : new THREE.CapsuleGeometry(0.024, 0.2, 4, 8), matte(leaf ? '#2f6b2c' : '#a81f16', 0.35));
        if (leaf) m.scale.set(1, 0.12, 0.45);
        else m.rotation.z = Math.PI / 2;
        const r = Math.sqrt(rand()) * 0.78;
        const a = rand() * Math.PI * 2;
        m.position.set(Math.cos(a) * r, 0.035, Math.sin(a) * r);
        m.rotation.y = rand() * 6;
        g.add(m);
      }
      return g;
    },
  ];

  const tiers = foods.map((food, i) => {
    const g = new THREE.Group();
    g.add(new THREE.Mesh(tin, steel));
    const f = food();
    f.position.y = 0.42;
    g.add(f);
    for (const side of [-1, 1]) { // lugs the frame slides through
      const lug = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.16, 0.3), steel);
      lug.position.set(side * (R + 0.05), 0.34, 0);
      g.add(lug);
    }
    g.position.y = i * TIER_H;
    root.add(g);
    return g;
  });

  const lid = new THREE.Group();
  lid.add(new THREE.Mesh(new THREE.LatheGeometry([
    v(0, 0.24), v(0.3, 0.23), v(0.7, 0.17), v(0.94, 0.08), v(1.06, 0.04), v(1.07, -0.06), v(1.03, -0.07),
  ], 96), steel));
  const knob = new THREE.Mesh(new THREE.SphereGeometry(0.1, 24, 16), brass);
  knob.position.y = 0.31;
  lid.add(knob);
  lid.position.y = 3 * TIER_H + 0.1;
  root.add(lid);

  const frame = new THREE.Group();
  for (const side of [-1, 1]) {
    const bar = new THREE.Mesh(new THREE.BoxGeometry(0.045, 2.75, 0.17), steel);
    bar.position.set(side * (R + 0.13), 1.36, 0);
    frame.add(bar);
    const clip = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.1, 20), brass);
    clip.rotation.z = Math.PI / 2;
    clip.position.set(side * (R + 0.16), 2.35, 0);
    frame.add(clip);
  }
  const arch = new THREE.CatmullRomCurve3([[-1.13, 2.7], [-0.95, 2.98], [-0.5, 3.08], [0.5, 3.08], [0.95, 2.98], [1.13, 2.7]].map(([x, y]) => new THREE.Vector3(x, y, 0)));
  frame.add(new THREE.Mesh(new THREE.TubeGeometry(arch, 48, 0.065, 14), steel));
  frame.scale.y = 0.86;
  root.add(frame);

  return { root, tiers, lid, frame };
}

/** A hostel at night. More rooms light up as the story moves on. */
function buildHostel(rand) {
  const g = new THREE.Group();
  const wall = new THREE.Mesh(new THREE.PlaneGeometry(46, 20), new THREE.MeshStandardMaterial({ color: '#16352a', roughness: 0.95 }));
  wall.position.set(0, 8, -11);
  g.add(wall);
  const cols = 19;
  const rows = 6;
  const windows = new THREE.InstancedMesh(new THREE.PlaneGeometry(1.15, 1.5), new THREE.MeshBasicMaterial({ toneMapped: false }), cols * rows);
  const o = new THREE.Object3D();
  const threshold = [];
  for (let i = 0; i < cols * rows; i += 1) {
    o.position.set(((i % cols) - (cols - 1) / 2) * 2.1, Math.floor(i / cols) * 2.6 + 0.9, -10.95);
    o.updateMatrix();
    windows.setMatrixAt(i, o.matrix);
    threshold.push(rand());
    windows.setColorAt(i, new THREE.Color('#0e231b'));
  }
  g.add(windows);

  // Festival bulbs strung across the courtyard
  const bulbs = new THREE.InstancedMesh(new THREE.SphereGeometry(0.055, 10, 8), new THREE.MeshBasicMaterial({ color: '#ffcf70', toneMapped: false }), 6 * 26);
  let n = 0;
  for (let s = 0; s < 6; s += 1) {
    const pts = [];
    for (let k = 0; k < 26; k += 1) {
      const t = k / 25;
      const p = new THREE.Vector3((t - 0.5) * 24, 6 - Math.sin(t * Math.PI) * 1.5 + (s % 2) * 0.3, -8 + s * 2.1);
      pts.push(p);
      o.position.copy(p);
      o.updateMatrix();
      bulbs.setMatrixAt(n, o.matrix);
      n += 1;
    }
    g.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: '#29463a' })));
  }
  g.add(bulbs);

  const floor = new THREE.Mesh(new THREE.PlaneGeometry(60, 40), new THREE.MeshStandardMaterial({ color: '#1a3a2e', metalness: 0, roughness: 0.85 }));
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -0.02;
  g.add(floor);

  const lit = new THREE.Color('#f7bd58');
  const warm = new THREE.Color('#c97f2d');
  const dark = new THREE.Color('#0e231b');
  const c = new THREE.Color();
  let last = -1;
  const setLit = (amount) => {
    if (Math.abs(amount - last) < 0.004) return;
    last = amount;
    threshold.forEach((t, i) => {
      const on = THREE.MathUtils.smoothstep(amount, t - 0.05, t + 0.05);
      windows.setColorAt(i, c.copy(dark).lerp(i % 3 ? lit : warm, on * 0.8));
    });
    windows.instanceColor.needsUpdate = true;
  };
  return { group: g, setLit };
}

const clamp01 = THREE.MathUtils.clamp;
const phase = (p, a, b) => THREE.MathUtils.smootherstep(clamp01(p, 0, 1), a, b);

/** progress: a ref holding { value: 0..1 }. 0 is a closed tiffin, 1 is fully opened. */
export default function TiffinScene({ progress, onReady, side = 0.24 }) {
  const host = useRef(null);

  useEffect(() => {
    const el = host.current;
    let renderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    } catch {
      return undefined; // no WebGL: the night gradient behind the canvas stays
    }
    const rand = mulberry(7);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75));
    el.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#0c1f18');
    scene.fog = new THREE.Fog('#0c1f18', 9, 27);
    const pmrem = new THREE.PMREMGenerator(renderer);
    const env = pmrem.fromScene(new RoomEnvironment(), 0.03).texture;
    scene.environment = env;
    scene.environmentIntensity = 0.55;

    const key = new THREE.SpotLight('#ffd8a0', 120, 26, 0.55, 0.7);
    key.position.set(4.5, 8.5, 5);
    const rim = new THREE.PointLight('#fc8019', 30, 9);
    rim.position.set(-3.2, 3.6, -3.4);
    const top = new THREE.PointLight('#fff0cf', 9, 11);
    top.position.set(0, 6.4, 1.6);
    scene.add(key, key.target, rim, top);

    const tiffin = buildTiffin(rand);
    const hostel = buildHostel(rand);
    scene.add(tiffin.root, hostel.group);

    // Soft contact shadow, cheaper than a shadow map
    const sc = document.createElement('canvas');
    sc.width = 128; sc.height = 128;
    const cx = sc.getContext('2d');
    const grad = cx.createRadialGradient(64, 64, 8, 64, 64, 64);
    grad.addColorStop(0, 'rgba(0,0,0,.75)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    cx.fillStyle = grad;
    cx.fillRect(0, 0, 128, 128);
    const shadow = new THREE.Mesh(new THREE.PlaneGeometry(4.4, 4.4), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(sc), transparent: true, depthWrite: false }));
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.005;
    scene.add(shadow);

    const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 60);
    const resize = () => {
      const { clientWidth: w, clientHeight: h } = el;
      if (!w || !h) return;
      renderer.setSize(w, h);
      camera.aspect = w / h;
      const narrow = w < 760;
      // Slide the picture so the tiffin sits beside the words on wide screens and above them on phones.
      camera.setViewOffset(w, h, narrow ? 0 : -w * side, narrow ? h * 0.2 : 0, w, h);
      camera.userData.back = narrow ? 1.5 : 1;
      camera.updateProjectionMatrix();
    };
    const ro = new ResizeObserver(resize);
    ro.observe(el);
    resize();

    const still = reducedMotion();
    const mouse = { x: 0, y: 0 };
    const mx = gsap.quickTo(mouse, 'x', { duration: 1.1 });
    const my = gsap.quickTo(mouse, 'y', { duration: 1.1 });
    const onMove = (e) => {
      mx(e.clientX / window.innerWidth - 0.5);
      my(e.clientY / window.innerHeight - 0.5);
    };
    if (!still) window.addEventListener('pointermove', onMove);

    let visible = true;
    const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; });
    io.observe(el);

    let first = true;
    const draw = (t) => {
      if (!visible || document.hidden) return;
      const p = progress.current.value;
      const unlock = phase(p, 0.05, 0.3);
      const open = phase(p, 0.16, 0.62);
      tiffin.frame.position.y = unlock * 3.6;
      tiffin.frame.visible = unlock < 0.985;
      tiffin.lid.position.y = 3 * TIER_H + 0.1 + phase(p, 0.12, 0.5) * 1.55;
      tiffin.lid.rotation.z = phase(p, 0.2, 0.55) * 0.42;
      tiffin.lid.position.x = phase(p, 0.2, 0.6) * 0.5;
      tiffin.tiers.forEach((tier, i) => {
        tier.position.y = i * TIER_H + open * i * 0.74;
        tier.position.x = open * (i - 1) * 0.34;
        tier.rotation.x = open * 0.2;
        tier.rotation.y = open * i * 0.7;
      });
      const bob = still ? 0 : Math.sin(t * 1.1) * 0.03;
      tiffin.root.position.y = open * 0.34 + bob * open;
      tiffin.root.rotation.y = -0.5 + p * 1.9 + mouse.x * 0.35;
      shadow.material.opacity = 1 - open * 0.55;
      hostel.setLit(0.18 + p * 0.82);
      const back = camera.userData.back;
      camera.position.set(mouse.x * 0.8, 2.5 + open * 2.3 - mouse.y * 0.5, (8.6 + open * 1.5) * back);
      camera.lookAt(0, 1.45 + open * 0.55, 0);
      renderer.render(scene, camera);
      if (first) {
        first = false;
        onReady?.();
      }
    };
    gsap.ticker.add(draw);

    return () => {
      gsap.ticker.remove(draw);
      window.removeEventListener('pointermove', onMove);
      ro.disconnect();
      io.disconnect();
      scene.traverse((o) => {
        o.geometry?.dispose();
        for (const m of [o.material].flat()) if (m) { m.map?.dispose(); m.dispose(); }
        if (o.isInstancedMesh) o.dispose();
      });
      env.dispose();
      pmrem.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, [progress, onReady, side]);

  return <div className="gk-canvas" ref={host} aria-hidden="true" />;
}

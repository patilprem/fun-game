// The data center: a small 3D base whose buildings grow as they level up.
import * as THREE from 'three';

const METAL = new THREE.MeshStandardMaterial({ color: 0x7d90a6, metalness: 0.2, roughness: 0.55 });
const DARK = new THREE.MeshStandardMaterial({ color: 0x2a3746, metalness: 0.2, roughness: 0.7 });
const PAD = new THREE.MeshStandardMaterial({ color: 0x111a25, metalness: 0.3, roughness: 0.8 });
const lit = (hex, k = 1.7) => new THREE.MeshBasicMaterial({ color: new THREE.Color(hex).multiplyScalar(k) });

export const BUILDING_COLORS = { core: 0x4fe3ff, farm: 0x6aff9d, lab: 0xb78cff, link: 0xffc247 };
const SPOTS = { core: [0, 0], farm: [-1.3, 0.75], lab: [1.3, 0.75], link: [0, -1.35] };

const box = (w, h, d, mat, x = 0, y = 0, z = 0) => {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y + h / 2, z);
  return m;
};
const cyl = (rTop, rBottom, h, sides, mat, y = 0) => {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(rTop, rBottom, h, sides), mat);
  m.position.y = y + h / 2;
  return m;
};

const MODELS = {
  core(level, glow) {
    const g = new THREE.Group();
    const h = 0.45 + 0.17 * level;
    g.add(cyl(0.46, 0.52, 0.1, 6, DARK), cyl(0.2, 0.26, h, 6, METAL, 0.1));
    for (let i = 0; i < level; i++) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.27 - i * 0.008, 0.014, 8, 40), glow);
      ring.rotation.x = Math.PI / 2;
      ring.position.y = 0.22 + (i * (h - 0.16)) / Math.max(1, level - 1 || 1);
      g.add(ring);
    }
    const top = new THREE.Mesh(new THREE.OctahedronGeometry(0.1), glow);
    top.position.y = h + 0.26;
    top.name = 'spin';
    g.add(top);
    return { group: g, height: h + 0.4 };
  },
  farm(level, glow) {
    const g = new THREE.Group();
    g.add(box(1.0, 0.06, 0.8, DARK));
    const racks = 2 + level * 2;
    for (let i = 0; i < racks; i++) {
      const x = -0.36 + (i % 4) * 0.24;
      const z = -0.27 + Math.floor(i / 4) * 0.27;
      g.add(box(0.16, 0.3, 0.18, METAL, x, 0.06, z), box(0.12, 0.02, 0.005, glow, x, 0.14, z + 0.092), box(0.12, 0.02, 0.005, glow, x, 0.24, z + 0.092));
    }
    return { group: g, height: 0.5 };
  },
  lab(level, glow) {
    const g = new THREE.Group();
    g.add(cyl(0.5, 0.54, 0.06, 24, DARK));
    const dome = new THREE.Mesh(new THREE.SphereGeometry(0.3, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2), METAL);
    dome.position.y = 0.06;
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.31, 0.014, 8, 48), glow);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.08;
    g.add(dome, ring);
    for (let i = 0; i < level; i++) {
      const a = (i / 5) * Math.PI * 2 + 0.6;
      const pod = cyl(0.06, 0.07, 0.16, 12, METAL, 0.06);
      pod.position.x = Math.cos(a) * 0.41;
      pod.position.z = Math.sin(a) * 0.41;
      const cap = new THREE.Mesh(new THREE.SphereGeometry(0.035, 12, 8), glow);
      cap.position.set(pod.position.x, 0.25, pod.position.z);
      g.add(pod, cap);
    }
    return { group: g, height: 0.55 };
  },
  link(level, glow) {
    const g = new THREE.Group();
    const h = 0.35 + 0.2 * level;
    g.add(box(0.6, 0.06, 0.6, DARK), cyl(0.025, 0.05, h, 8, METAL, 0.06));
    for (let i = 0; i < level; i++) {
      const dish = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.07, 20, 1, true), METAL);
      dish.material = METAL.clone();
      dish.material.side = THREE.DoubleSide;
      dish.position.set(0.09 * (i % 2 ? -1 : 1), 0.28 + i * 0.19, 0);
      dish.rotation.z = (i % 2 ? -1 : 1) * 1.15;
      g.add(dish);
    }
    const tip = new THREE.Mesh(new THREE.SphereGeometry(0.04, 12, 8), glow);
    tip.position.y = h + 0.08;
    g.add(tip);
    return { group: g, height: h + 0.2 };
  },
};

export class Base {
  constructor({ backdrop = [] } = {}) {
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(40, 1, 0.1, 300);
    this.target = new THREE.Vector3(0, 0.35, 0);
    backdrop.forEach((o) => this.scene.add(o));

    this.scene.add(new THREE.AmbientLight(0xb8d0ff, 1.5));
    const sun = new THREE.DirectionalLight(0xffffff, 3);
    sun.position.set(3, 5, 4);
    const fill = new THREE.PointLight(0x4fe3ff, 6, 6);
    fill.position.set(0, 1.6, 0);
    this.scene.add(sun, fill);

    const pad = cyl(2.35, 2.5, 0.16, 64, PAD, -0.16);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(2.35, 0.012, 8, 96), lit(0x4fe3ff, 1.15));
    rim.rotation.x = Math.PI / 2;
    const grid = new THREE.PolarGridHelper(2.3, 12, 5, 64, 0x1f4660, 0x16324a);
    grid.position.y = 0.002;
    this.scene.add(pad, rim, grid);

    this.selectRing = new THREE.Mesh(
      new THREE.RingGeometry(0.64, 0.665, 48),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffffff).multiplyScalar(1.05), transparent: true, side: THREE.DoubleSide }),
    );
    this.selectRing.rotation.x = -Math.PI / 2;
    this.selectRing.position.y = 0.006;
    this.selectRing.visible = false;
    this.scene.add(this.selectRing);

    this.buildings = {};
    for (const id of Object.keys(SPOTS)) {
      const holder = new THREE.Group();
      holder.position.set(SPOTS[id][0], 0, SPOTS[id][1]);
      const scaffold = new THREE.LineSegments(
        new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1)),
        new THREE.LineBasicMaterial({ color: new THREE.Color(0xffc247).multiplyScalar(2), transparent: true }),
      );
      scaffold.visible = false;
      holder.add(scaffold);
      this.scene.add(holder);
      this.buildings[id] = { holder, scaffold, model: null, level: 0, height: 0.6, screen: new THREE.Vector2(), top: new THREE.Vector3() };
    }
  }

  /** Match the models to the saved levels and animate. */
  update(meta, now, selected) {
    const progress = meta.upgradeProgress();
    for (const [id, b] of Object.entries(this.buildings)) {
      const level = meta.level[id];
      if (level !== b.level) {
        if (b.model) b.holder.remove(b.model);
        const made = MODELS[id](level, lit(BUILDING_COLORS[id]));
        b.model = made.group;
        b.height = made.height;
        b.level = level;
        b.holder.add(b.model);
        b.scaffold.scale.set(1.15, made.height + 0.1, 1.0);
        b.scaffold.position.y = (made.height + 0.1) / 2;
      }
      const building = progress?.id === id;
      b.scaffold.visible = building;
      if (building) b.scaffold.material.opacity = 0.45 + 0.45 * Math.sin(now * 0.008);
      b.model.traverse((o) => o.name === 'spin' && (o.rotation.y = now * 0.0015));
      b.top.set(b.holder.position.x, b.height + 0.12, b.holder.position.z);
    }
    const sel = this.buildings[selected];
    this.selectRing.visible = !!sel;
    if (sel) {
      this.selectRing.position.x = sel.holder.position.x;
      this.selectRing.position.z = sel.holder.position.z;
      this.selectRing.material.opacity = 0.6 + 0.3 * Math.sin(now * 0.005);
    }
  }

  resize(aspect) {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }

  /** Slow orbit around the base; the distance adapts so a tall phone screen still fits the pad. */
  frame(now, yaw) {
    const dist = Math.max(7.6, 6.4 / this.camera.aspect);
    const a = yaw + Math.sin(now * 0.00012) * 0.12;
    this.camera.position.set(Math.sin(a) * dist * 0.82, dist * 0.52, Math.cos(a) * dist * 0.82);
    this.camera.lookAt(this.target);
  }

  /** Screen position of the point above each building, for labels and taps. */
  project(width, height) {
    const v = new THREE.Vector3();
    for (const b of Object.values(this.buildings)) {
      v.copy(b.top).project(this.camera);
      b.screen.set((v.x * 0.5 + 0.5) * width, (-v.y * 0.5 + 0.5) * height);
    }
  }

  pick(x, y, width, height) {
    const v = new THREE.Vector3();
    let best = null;
    for (const [id, b] of Object.entries(this.buildings)) {
      // Aim at the middle of the building, not its label.
      v.set(b.holder.position.x, b.height * 0.45, b.holder.position.z).project(this.camera);
      const d = Math.hypot((v.x * 0.5 + 0.5) * width - x, (-v.y * 0.5 + 0.5) * height - y);
      if (d < 70 && (!best || d < best.d)) best = { id, d };
    }
    return best?.id ?? null;
  }
}

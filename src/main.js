import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { Line2 } from 'three/addons/lines/Line2.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { LineGeometry } from 'three/addons/lines/LineGeometry.js';
import { Game } from './game.js';

const RAD = Math.PI / 180;
const GOOD = new THREE.Color(0x4fe3ff);
const BAD = new THREE.Color(0xff4d5e);
const WARN = new THREE.Color(0xffc247);
const IDLE_LINK = new THREE.Color(0x3a8fb0);
const GLOW = 2.6; // colours above 1.0 are what the bloom pass picks up

const $ = (id) => document.getElementById(id);
const canvas = $('scene');

// ---------- scene ----------
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 200);
const controls = new OrbitControls(camera, canvas);
controls.enablePan = false;
controls.enableDamping = true;
controls.minDistance = 1.6;
controls.maxDistance = 10;

const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.7, 0.5, 0.9);
composer.addPass(bloom);
composer.addPass(new OutputPass());

const loader = new THREE.TextureLoader();
const tex = (file) => {
  const t = loader.load(`./textures/${file}`);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
};

const sunDir = new THREE.Vector3(1, 0.25, 0.4).normalize();

const earth = new THREE.Mesh(
  new THREE.SphereGeometry(1, 128, 96),
  new THREE.ShaderMaterial({
    uniforms: {
      dayMap: { value: tex('earth-blue-marble.jpg') },
      nightMap: { value: tex('earth-night.jpg') },
      waterMap: { value: tex('earth-water.png') },
      sunDir: { value: sunDir },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vNormalW;
      varying vec3 vPosW;
      void main() {
        vUv = uv;
        vNormalW = normalize(mat3(modelMatrix) * normal);
        vec4 p = modelMatrix * vec4(position, 1.0);
        vPosW = p.xyz;
        gl_Position = projectionMatrix * viewMatrix * p;
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D dayMap;
      uniform sampler2D nightMap;
      uniform sampler2D waterMap;
      uniform vec3 sunDir;
      varying vec2 vUv;
      varying vec3 vNormalW;
      varying vec3 vPosW;
      void main() {
        vec3 n = normalize(vNormalW);
        vec3 v = normalize(cameraPosition - vPosW);
        float d = dot(n, sunDir);
        float dayAmount = smoothstep(-0.12, 0.28, d);
        vec3 day = texture2D(dayMap, vUv).rgb * (0.1 + 0.78 * max(d, 0.0));
        vec3 night = texture2D(nightMap, vUv).rgb * 1.25;
        float spec = pow(max(dot(n, normalize(v + sunDir)), 0.0), 140.0) * texture2D(waterMap, vUv).r * 0.2;
        vec3 col = mix(night, min(day + spec, vec3(0.86)), dayAmount); // stay under the bloom threshold
        float rim = pow(1.0 - max(dot(n, v), 0.0), 3.0);
        col += vec3(0.22, 0.48, 1.0) * rim * (0.18 + 0.55 * dayAmount);
        gl_FragColor = vec4(col, 1.0);
        #include <colorspace_fragment>
      }`,
  }),
);
scene.add(earth);

const atmosphere = new THREE.Mesh(
  new THREE.SphereGeometry(1.09, 96, 64),
  new THREE.ShaderMaterial({
    uniforms: { sunDir: { value: sunDir } },
    side: THREE.BackSide,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      varying vec3 vNormalW;
      varying vec3 vPosW;
      void main() {
        vNormalW = normalize(mat3(modelMatrix) * normal);
        vec4 p = modelMatrix * vec4(position, 1.0);
        vPosW = p.xyz;
        gl_Position = projectionMatrix * viewMatrix * p;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 sunDir;
      varying vec3 vNormalW;
      varying vec3 vPosW;
      void main() {
        vec3 n = normalize(vNormalW);
        vec3 v = normalize(cameraPosition - vPosW);
        // Back faces: 0 at the outer silhouette, strongest where the shell meets the planet's limb.
        float edge = pow(smoothstep(0.0, 0.42, -dot(n, v)), 2.0);
        float lit = 0.25 + 0.75 * smoothstep(-0.4, 0.5, dot(n, sunDir));
        gl_FragColor = vec4(vec3(0.25, 0.55, 1.0) * edge * lit * 0.9, 1.0);
        #include <colorspace_fragment>
      }`,
  }),
);
scene.add(atmosphere);

scene.add(
  new THREE.Mesh(
    new THREE.SphereGeometry(80, 32, 32),
    new THREE.MeshBasicMaterial({ map: tex('night-sky.png'), side: THREE.BackSide, color: 0x9aa4b4 }),
  ),
);

// ---------- helpers ----------
function toVec3(lat, lon, r = 1) {
  const phi = (90 - lat) * RAD;
  const theta = (lon + 180) * RAD;
  return new THREE.Vector3(-r * Math.sin(phi) * Math.cos(theta), r * Math.cos(phi), r * Math.sin(phi) * Math.sin(theta));
}

/** Point on the arc between two unit vectors, lifted off the surface in the middle. */
function arcPoint(a, b, t, lift, base = 0.012) {
  const angle = a.angleTo(b);
  const s = Math.sin(angle) || 1;
  return a
    .clone()
    .multiplyScalar(Math.sin((1 - t) * angle) / s)
    .addScaledVector(b, Math.sin(t * angle) / s)
    .normalize()
    .multiplyScalar(1 + base + lift * Math.sin(Math.PI * t));
}

const UP = new THREE.Vector3(0, 1, 0);
const glow = (color, k = GLOW) => color.clone().multiplyScalar(k);

// ---------- world objects ----------
const world = new THREE.Group();
scene.add(world);
let game;
let view; // three.js objects for the current game

function buildView() {
  world.clear();
  $('labels').replaceChildren();

  const cities = game.cities.map((c) => {
    const dir = toVec3(c.lat, c.lon);
    const core = new THREE.Mesh(new THREE.SphereGeometry(0.011, 16, 12), new THREE.MeshBasicMaterial());
    core.position.copy(dir).multiplyScalar(1.006);
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.021, 0.026, 40),
      new THREE.MeshBasicMaterial({ transparent: true, side: THREE.DoubleSide, depthWrite: false }),
    );
    ring.position.copy(dir).multiplyScalar(1.004);
    ring.lookAt(dir.clone().multiplyScalar(2));
    const pulse = new THREE.Mesh(new THREE.SphereGeometry(0.012, 12, 10), new THREE.MeshBasicMaterial({ color: glow(BAD, 3.2) }));
    pulse.visible = false;
    world.add(core, ring, pulse);
    const label = document.createElement('div');
    label.className = 'label';
    label.textContent = c.name;
    $('labels').append(label);
    return { dir, core, ring, pulse, label, screen: new THREE.Vector2(), front: false };
  });

  const links = game.links.map((l) => {
    const a = cities[l.a].dir;
    const b = cities[l.b].dir;
    const lift = 0.1 * a.angleTo(b);
    const pts = [];
    for (let i = 0; i <= 48; i++) pts.push(...arcPoint(a, b, i / 48, lift).toArray());
    const material = new LineMaterial({ linewidth: 2, transparent: true, dashed: true, dashSize: 0.02, gapSize: 0, depthWrite: false });
    const line = new Line2(new LineGeometry().setPositions(pts), material);
    line.computeLineDistances();
    const mid = arcPoint(a, b, 0.5, lift);
    const handle = new THREE.Mesh(new THREE.OctahedronGeometry(0.012), new THREE.MeshBasicMaterial());
    handle.position.copy(mid);
    world.add(line, handle);
    return { a, b, lift, line, material, handle, mid, screen: new THREE.Vector2(), front: false };
  });

  const agent = new THREE.Group();
  const body = new THREE.Mesh(new THREE.OctahedronGeometry(0.022), new THREE.MeshBasicMaterial({ color: glow(new THREE.Color(0xbdf6ff), 1.35) }));
  body.scale.y = 1.7;
  body.position.y = 0.07;
  const halo = new THREE.Mesh(
    new THREE.RingGeometry(0.034, 0.04, 48),
    new THREE.MeshBasicMaterial({ color: glow(GOOD, 1.4), transparent: true, side: THREE.DoubleSide, depthWrite: false }),
  );
  halo.rotation.x = -Math.PI / 2;
  halo.position.y = 0.006;
  agent.add(body, halo);
  world.add(agent);

  view = { cities, links, agent, body, halo };
}

// ---------- game flow ----------
function newGame() {
  game = new Game();
  window.__game = game; // handy for debugging from the console
  buildView();
  $('lose-at').textContent = game.loseAt;
  // Face the worst of the outbreak.
  const focus = new THREE.Vector3();
  game.cities.forEach((c, i) => c.infected && focus.add(view.cities[i].dir));
  focus.add(view.cities[game.agent.city].dir).normalize();
  camera.position.copy(focus.lengthSq() ? focus : new THREE.Vector3(0, 0, 1)).multiplyScalar(cameraDistance());
  controls.update();
}

let running = false;
let notice = '';
let noticeUntil = 0;

function showOverlay(kind) {
  const card = $('overlay').querySelector('.card');
  card.className = `card ${kind}`;
  if (kind !== 'start') {
    const won = kind === 'won';
    $('overlay-title').textContent = won ? 'Planet secured' : 'Planet lost';
    $('overlay-text').textContent = won
      ? `You wiped out the worm in ${formatTime(game.time)}.`
      : `The worm took ${game.infectedCount} cities in ${formatTime(game.time)}. Block its links earlier next time.`;
    $('overlay-help').style.display = 'none';
    $('start').textContent = 'Play again';
  }
  $('overlay').classList.remove('hidden');
}

$('start').addEventListener('click', () => {
  if (game.status !== 'playing') newGame();
  $('overlay').classList.add('hidden');
  running = true;
});

const formatTime = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

// ---------- input ----------
let down = null;
canvas.addEventListener('pointerdown', (e) => (down = { x: e.clientX, y: e.clientY, t: performance.now() }));
canvas.addEventListener('pointerup', (e) => {
  if (!down) return;
  const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
  const quick = performance.now() - down.t < 600;
  down = null;
  if (moved > 8 || !quick || !running) return;
  const hit = pick(e.clientX, e.clientY, e.pointerType === 'mouse' ? 22 : 34);
  if (!hit) return;
  if (hit.type === 'city') game.sendAgent(hit.id);
  else if (!game.quarantine(hit.id)) {
    notice = game.charges < 1 ? 'No quarantine charges left — wait for one to recharge' : 'That link is already quarantined';
    noticeUntil = performance.now() + 2200;
  }
});
canvas.addEventListener('pointermove', (e) => {
  if (e.pointerType !== 'mouse' || e.buttons) return;
  canvas.style.cursor = running && pick(e.clientX, e.clientY, 22) ? 'pointer' : 'grab';
});

/** Nearest city or link handle to a screen point, ignoring anything behind the globe. */
function pick(x, y, radius) {
  let best = null;
  const consider = (type, id, o) => {
    if (!o.front) return;
    const d = Math.hypot(o.screen.x - x, o.screen.y - y);
    if (d < radius && (!best || d < best.d)) best = { type, id, d };
  };
  view.cities.forEach((c, i) => consider('city', i, c));
  view.links.forEach((l, i) => consider('link', i, l));
  return best;
}

// ---------- per-frame sync ----------
const tmp = new THREE.Vector3();
function project(point, out) {
  tmp.copy(point).project(camera);
  out.set((tmp.x * 0.5 + 0.5) * window.innerWidth, (-tmp.y * 0.5 + 0.5) * window.innerHeight);
  // A point near the surface is visible when it is on the camera's side of the horizon.
  return tmp.copy(point).normalize().dot(camera.position) > 1.0;
}

function sync(now) {
  const beat = 0.5 + 0.5 * Math.sin(now * 0.006);

  game.cities.forEach((c, i) => {
    const v = view.cities[i];
    const immune = game.isImmune(c);
    const color = c.infected ? BAD : GOOD;
    v.core.material.color.copy(glow(color, c.infected ? 2.2 + beat : immune ? 2.6 : 1.5));
    v.ring.material.color.copy(glow(color, c.infected ? 2.4 : 1.2));
    v.ring.material.opacity = c.infected ? 0.95 : immune ? 0.9 : 0.5;
    v.ring.scale.setScalar(c.infected ? 1.25 + 0.5 * beat : immune ? 1.5 : 1);
    v.front = project(v.core.position, v.screen);
    v.label.style.display = v.front ? '' : 'none';
    v.label.style.transform = `translate(${v.screen.x + 9}px, ${v.screen.y - 6}px)`;
    v.label.classList.toggle('infected', c.infected);

    v.pulse.visible = !!c.spread;
    if (c.spread) {
      const l = view.links[c.spread.link];
      const forward = game.links[c.spread.link].a === c.id;
      v.pulse.position.copy(arcPoint(l.a, l.b, forward ? c.spread.progress : 1 - c.spread.progress, l.lift));
      v.pulse.scale.setScalar(1 + 0.4 * beat);
    }
  });

  const carrying = new Set(game.cities.filter((c) => c.spread).map((c) => c.spread.link));
  game.links.forEach((l, i) => {
    const v = view.links[i];
    const blocked = game.isQuarantined(l);
    const hot = carrying.has(i);
    v.material.color.copy(blocked ? glow(WARN, 1.6) : hot ? glow(BAD, 1.8) : IDLE_LINK);
    v.material.opacity = blocked || hot ? 1 : 0.55;
    v.material.gapSize = blocked ? 0.014 : 0;
    v.handle.material.color.copy(blocked ? glow(WARN, 2.8) : game.charges > 0 ? glow(WARN, 0.75) : new THREE.Color(0x56606c));
    v.handle.scale.setScalar(blocked ? 1.5 : 1);
    v.handle.rotation.y = now * 0.001;
    v.front = project(v.mid, v.screen);
  });

  const a = game.agent;
  let pos;
  if (a.move) {
    const from = view.cities[a.move.from].dir;
    const to = view.cities[a.move.to].dir;
    const t = a.move.t * a.move.t * (3 - 2 * a.move.t);
    pos = arcPoint(from, to, t, 0.12 * from.angleTo(to), 0);
  } else pos = view.cities[a.city].dir.clone();
  view.agent.position.copy(pos);
  view.agent.quaternion.setFromUnitVectors(UP, tmp.copy(pos).normalize());
  view.body.rotation.y = now * 0.003;
  view.body.position.y = 0.07 + 0.008 * Math.sin(now * 0.004);
  view.halo.scale.setScalar(a.clean !== null ? 1 + 1.6 * a.clean : 1 + 0.08 * beat);
  view.halo.material.opacity = a.clean !== null ? 1 - 0.5 * a.clean : 0.9;
}

function syncHud(now) {
  const infected = game.infectedCount;
  $('infected').textContent = infected;
  $('meter-fill').style.width = `${Math.min(100, (100 * infected) / game.loseAt)}%`;
  $('time').textContent = formatTime(game.time);

  const max = game.rules.quarantineCharges;
  const box = $('charges');
  if (box.children.length !== max) box.innerHTML = '<div class="pip"><i></i></div>'.repeat(max);
  [...box.children].forEach((pip, i) => {
    const fill = i < game.charges ? 1 : i === game.charges ? game.recharge / game.rules.quarantineRecharge : 0;
    pip.firstChild.style.transform = `scaleY(${fill})`;
    pip.firstChild.style.opacity = fill === 1 ? 1 : 0.45;
  });

  const a = game.agent;
  const name = (id) => game.cities[id].name;
  let text;
  if (now < noticeUntil) text = notice;
  else if (a.move) text = `Agent travelling to ${name(a.move.to)}`;
  else if (a.clean !== null) text = `Cleaning ${name(a.city)} — ${Math.round(a.clean * 100)}%`;
  else text = `Agent idle in ${name(a.city)} — tap an infected city`;
  $('status').textContent = text;
}

// ---------- loop ----------
function cameraDistance() {
  return Math.max(3.7, 3.15 / camera.aspect);
}

function resize() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  renderer.setSize(w, h, false);
  composer.setSize(w, h);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  view?.links.forEach((l) => l.material.resolution.set(w, h));
}
window.addEventListener('resize', resize);

let last = performance.now();
function frame(now) {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;

  if (running) {
    game.update(dt);
    if (game.status !== 'playing') {
      running = false;
      showOverlay(game.status);
    }
  }

  // The day/night line drifts slowly so the whole planet gets its turn in the light.
  const sunAngle = now * 0.00003;
  sunDir.set(Math.cos(sunAngle), 0.25, Math.sin(sunAngle)).normalize();

  controls.rotateSpeed = 0.25 * camera.position.length();
  controls.update();
  sync(now);
  syncHud(now);
  composer.render();
  requestAnimationFrame(frame);
}

resize();
newGame();
resize();
showOverlay('start');
requestAnimationFrame(frame);

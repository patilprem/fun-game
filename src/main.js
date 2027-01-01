import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { Line2 } from 'three/addons/lines/Line2.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { LineGeometry } from 'three/addons/lines/LineGeometry.js';
import { Game, RULES } from './game.js';
import { Meta, BUILDINGS, AGENT_TYPES, ROSTER_MAX } from './meta.js';
import { Base, BUILDING_COLORS } from './base.js';

const RAD = Math.PI / 180;
const GOOD = new THREE.Color(0x4fe3ff);
const BAD = new THREE.Color(0xff4d5e);
const WARN = new THREE.Color(0xffc247);
const IDLE_LINK = new THREE.Color(0x3a8fb0);
const SHIELD = new THREE.Color(0xb78cff);
const TYPE_COLORS = { patcher: 0x4fe3ff, runner: 0x9dff6a, warden: 0xb78cff };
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
const renderPass = new RenderPass(scene, camera);
composer.addPass(renderPass);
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

const stars = () =>
  new THREE.Mesh(
    new THREE.SphereGeometry(120, 32, 32),
    new THREE.MeshBasicMaterial({ map: tex('night-sky.png'), side: THREE.BackSide, color: 0x9aa4b4 }),
  );
scene.add(stars());

// The data center floats in orbit, with the planet it defends in the sky behind it.
const farPlanet = new THREE.Group();
farPlanet.add(new THREE.Mesh(earth.geometry, earth.material), new THREE.Mesh(atmosphere.geometry, atmosphere.material));
farPlanet.position.set(-10, 3, -26);
farPlanet.scale.setScalar(8);
const base = new Base({ backdrop: [stars(), farPlanet] });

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

// ---------- lasting progress ----------
function safeStorage() {
  try {
    localStorage.getItem('probe');
    return localStorage;
  } catch {
    return null;
  }
}
const meta = new Meta({ storage: safeStorage() });
window.__meta = meta; // handy for debugging from the console

let mode = 'base'; // 'base' | 'mission'
let game = null;
let view = null; // three.js objects for the current mission
let running = false;
let threat = 1;
let selected = 0; // index of the agent that receives orders
let selectedBuilding = null;
let sheet = null; // { kind, id }
let baseYaw = 0.5;
let notice = '';
let noticeUntil = 0;

const formatTime = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const seconds = (s) => (s >= 60 ? `${Math.floor(s / 60)}m ${Math.round(s % 60)}s` : `${Math.ceil(s)}s`);
const css = (hex) => `#${hex.toString(16).padStart(6, '0')}`;

// ---------- mission objects ----------
const world = new THREE.Group();
scene.add(world);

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
    world.add(core, ring);
    const label = document.createElement('div');
    label.className = 'label';
    label.textContent = c.name;
    $('labels').append(label);
    return { dir, core, ring, label, screen: new THREE.Vector2(), front: false };
  });

  const links = game.links.map((l) => {
    const a = cities[l.a].dir;
    const b = cities[l.b].dir;
    const lift = 0.1 * a.angleTo(b);
    const pts = [];
    for (let i = 0; i <= 48; i++) pts.push(...arcPoint(a, b, i / 48, lift).toArray());
    const material = new LineMaterial({ linewidth: 2, transparent: true, dashed: true, dashSize: 0.02, gapSize: 0, depthWrite: false });
    material.resolution.set(window.innerWidth, window.innerHeight);
    const line = new Line2(new LineGeometry().setPositions(pts), material);
    line.computeLineDistances();
    const mid = arcPoint(a, b, 0.5, lift);
    const handle = new THREE.Mesh(new THREE.OctahedronGeometry(0.012), new THREE.MeshBasicMaterial());
    handle.position.copy(mid);
    const pulse = new THREE.Mesh(new THREE.SphereGeometry(0.012, 12, 10), new THREE.MeshBasicMaterial({ color: glow(BAD, 3.2) }));
    pulse.visible = false;
    world.add(line, handle, pulse);
    return { a, b, lift, line, material, handle, pulse, mid, screen: new THREE.Vector2(), front: false };
  });

  const agents = game.agents.map((a) => {
    const color = new THREE.Color(TYPE_COLORS[a.type]);
    const group = new THREE.Group();
    const body = new THREE.Mesh(new THREE.OctahedronGeometry(0.022), new THREE.MeshBasicMaterial({ color: glow(color.clone().lerp(new THREE.Color(0xffffff), 0.12), 1.25) }));
    body.scale.y = 1.7;
    const halo = new THREE.Mesh(
      new THREE.RingGeometry(0.034, 0.04, 48),
      new THREE.MeshBasicMaterial({ transparent: true, side: THREE.DoubleSide, depthWrite: false }),
    );
    halo.rotation.x = -Math.PI / 2;
    halo.position.y = 0.006;
    group.add(body, halo);
    world.add(group);
    return { group, body, halo, color };
  });

  view = { cities, links, agents };
}

// ---------- switching between the data center and a mission ----------
function setMode(next) {
  mode = next;
  $('base-ui').classList.toggle('hidden', mode !== 'base');
  $('mission-ui').classList.toggle('hidden', mode !== 'mission');
  controls.enabled = mode === 'mission';
  renderPass.scene = mode === 'base' ? base.scene : scene;
  renderPass.camera = mode === 'base' ? base.camera : camera;
  canvas.style.cursor = 'grab';
  if (mode === 'base') {
    world.clear();
    game = null;
    view = null;
    buildBaseLabels();
  }
}

function startMission() {
  if (!meta.state.team.length) return;
  closeSheet();
  game = new Game({ rules: { ...RULES, ...meta.missionRules(threat) }, team: meta.teamLoadout() });
  window.__game = game;
  selected = 0;
  buildView();
  setMode('mission');
  $('lose-at').textContent = game.loseAt;
  $('threat').textContent = threat;
  $('chips').replaceChildren(
    ...game.agents.map((a, i) => {
      const chip = document.createElement('button');
      chip.className = 'chip';
      chip.dataset.action = 'select-agent';
      chip.dataset.id = i;
      chip.style.setProperty('--c', css(TYPE_COLORS[a.type]));
      chip.innerHTML = `${i + 1} · ${a.name}<small></small>`;
      return chip;
    }),
  );
  // Face the worst of the outbreak.
  const focus = new THREE.Vector3();
  game.cities.forEach((c, i) => c.infected && focus.add(view.cities[i].dir));
  focus.add(view.cities[game.agents[0].city].dir).normalize();
  camera.position.copy(focus.lengthSq() ? focus : new THREE.Vector3(0, 0, 1)).multiplyScalar(cameraDistance());
  controls.update();

  if (meta.state.seenHelp) running = true;
  else
    showOverlay({
      title: 'Worm outbreak',
      body: `<p>A hostile AI worm is spreading between cities along network links. Wipe it out before it holds half the planet.</p>
        <ul>
          <li><b>Tap a city</b> to send the selected agent. It cleans an infected city on arrival.</li>
          <li><b>Tap an agent's button</b> at the bottom to choose who moves next.</li>
          <li><b>Tap a diamond</b> on a link to quarantine it and stop the worm crossing.</li>
          <li><b>Drag</b> to rotate the globe, scroll or pinch to zoom.</li>
        </ul>`,
      button: 'Start',
      then: () => {
        meta.state.seenHelp = true;
        meta.save();
        running = true;
      },
    });
}

function endMission() {
  running = false;
  const won = game.status === 'won';
  const reward = meta.finishMission(threat, won);
  const unlocked = won && meta.maxThreat > threat;
  showOverlay({
    kind: won ? 'won' : 'lost',
    title: won ? 'Planet secured' : 'Planet lost',
    body: `<p>${
      won
        ? `You wiped out the worm in ${formatTime(game.time)}.`
        : `The worm held ${game.infectedCount} cities after ${formatTime(game.time)}. Upgrade your data center, train more agents, or block links earlier.`
    }</p>
      <div class="rows"><span>Compute earned</span><span><b>+${reward.compute}</b></span><span>Data earned</span><span><b>+${reward.data}</b></span></div>
      ${unlocked ? `<p>Threat level ${threat + 1} is now open.</p>` : ''}`,
    button: 'Back to data center',
    then: () => {
      if (unlocked) threat += 1;
      setMode('base');
    },
  });
}

let overlayThen = null;
function showOverlay({ kind = '', title, body, button, then }) {
  $('overlay').querySelector('.card').className = `card ${kind}`;
  $('overlay-title').textContent = title;
  $('overlay-body').innerHTML = body;
  $('overlay-button').textContent = button;
  overlayThen = then;
  $('overlay').classList.remove('hidden');
}
$('overlay-button').addEventListener('click', () => {
  $('overlay').classList.add('hidden');
  overlayThen?.();
});

// ---------- data center screens ----------
function buildBaseLabels() {
  $('labels').replaceChildren(
    ...Object.keys(BUILDINGS).map((id) => {
      const label = document.createElement('div');
      label.className = 'label building';
      label.dataset.id = id;
      return label;
    }),
  );
}

function openSheet(kind, id = null) {
  sheet = { kind, id };
  selectedBuilding = kind === 'building' ? id : null;
  lastSheetHtml = '';
  renderSheet();
}
function closeSheet() {
  sheet = null;
  selectedBuilding = null;
  $('sheet').classList.add('hidden');
}

const EFFECTS = {
  core: (l) => [['Highest level for other buildings', l]],
  farm: (l) => [
    ['Compute per minute', BUILDINGS.farm.rate[l]],
    ['Compute storage', BUILDINGS.farm.cap[l]],
  ],
  lab: (l) => [
    ['Highest agent level', l],
    ['Agent types', Object.values(AGENT_TYPES).filter((t) => t.lab <= l).map((t) => t.name).join(', ')],
  ],
  link: (l) => [['Agents per mission', l]],
};

function buildingSheet(id) {
  const b = BUILDINGS[id];
  const level = meta.level[id];
  const info = meta.upgradeInfo(id);
  const progress = meta.upgradeProgress();
  const now = EFFECTS[id](level);
  const next = info.maxed ? null : EFFECTS[id](level + 1);
  const rows = now.map(([label, value], i) => `<span>${label}</span><span>${value}${next && next[i][1] !== value ? ` → <b>${next[i][1]}</b>` : ''}</span>`).join('');
  let action;
  if (progress?.id === id) action = `<button class="btn" disabled>Upgrading…</button>`;
  else if (info.maxed) action = `<button class="btn" disabled>Highest level reached</button>`;
  else
    action = `<div class="rows"><span>Cost</span><span>${info.compute} compute${info.data ? ` + ${info.data} data` : ''}</span><span>Build time</span><span>${seconds(info.time)}</span></div>
      <button class="btn primary" data-action="upgrade" data-id="${id}" ${info.ok ? '' : 'disabled'}>Upgrade to level ${info.next}</button>
      ${info.ok ? '' : `<div class="why">${info.reason}</div>`}`;
  return `<h2>${b.name} · level ${level}</h2><p>${b.desc}</p><div class="rows">${rows}</div>${action}`;
}

function agentsSheet() {
  const s = meta.state;
  const owned = s.agents
    .map((a) => {
      const t = AGENT_TYPES[a.type];
      const st = meta.stats(a);
      const inTeam = s.team.includes(a.id);
      const up = meta.levelUpInfo(a.id);
      const full = !inTeam && s.team.length >= meta.teamSize;
      return `<div class="item"><i class="dot" style="background:${css(TYPE_COLORS[a.type])}"></i>
        <div class="grow">${t.name} · level ${a.level}<small>Cleans in ${st.cleanTime.toFixed(1)}s · ${t.role}</small></div>
        <div class="actions">
          <button class="btn small ${inTeam ? 'primary' : ''}" data-action="toggle-team" data-id="${a.id}" ${full ? 'disabled' : ''}>${inTeam ? 'In team' : full ? 'Team full' : 'Add to team'}</button>
          <button class="btn small" data-action="level-up" data-id="${a.id}" ${up.ok ? '' : 'disabled'} title="${up.reason ?? ''}">Level up · ${up.cost} data</button>
        </div></div>`;
    })
    .join('');
  const train = Object.entries(AGENT_TYPES)
    .map(([type, t]) => {
      const info = meta.trainInfo(type);
      return `<div class="item"><i class="dot" style="background:${css(TYPE_COLORS[type])}"></i>
        <div class="grow">${t.name}<small>${t.role}${info.ok ? '' : ` <span style="color:var(--warn)">${info.reason}.</span>`}</small></div>
        <div class="actions"><button class="btn small" data-action="train" data-id="${type}" ${info.ok ? '' : 'disabled'}>Train · ${t.cost}</button></div></div>`;
    })
    .join('');
  return `<h2>Agents</h2>
    <p>Team ${s.team.length} of ${meta.teamSize} · roster ${s.agents.length} of ${ROSTER_MAX}. Upgrade the Command link to send more agents, and the Training lab for new types and higher levels.</p>
    <h3>Your agents</h3>${owned}<h3>Train a new agent</h3>${train}`;
}

function missionsSheet() {
  threat = Math.min(threat, meta.maxThreat);
  const r = meta.missionRules(threat);
  const reward = meta.reward(threat, true);
  const team = meta.state.team.map((id) => meta.agent(id)).map((a) => `${AGENT_TYPES[a.type].name} L${a.level}`);
  return `<h2>Missions</h2>
    <p>Pick a threat level. Winning the highest one you have opens the next.</p>
    <div class="stepper">
      <button data-action="threat-down" ${threat <= 1 ? 'disabled' : ''}>−</button>
      <strong>${threat}</strong>
      <button data-action="threat-up" ${threat >= meta.maxThreat ? 'disabled' : ''}>+</button>
    </div>
    <div class="rows">
      <span>Cities infected at start</span><span>${r.startInfected}</span>
      <span>Worm crosses a link in</span><span>${r.spreadMin.toFixed(1)}–${r.spreadMax.toFixed(1)}s</span>
      <span>Links attacked per city</span><span>${r.spreadLinks}</span>
      <span>Cleaning takes</span><span>${Math.round(r.hardness * 100)}% of normal</span>
      <span>Reward for winning</span><span><b>${reward.compute}</b> compute · <b>${reward.data}</b> data</span>
      <span>Your team</span><span>${team.join(', ') || 'Nobody'}</span>
    </div>
    <button class="btn primary" data-action="deploy" ${team.length ? '' : 'disabled'}>Deploy team</button>
    ${team.length ? '' : '<div class="why">Add an agent to your team first</div>'}`;
}

let lastSheetHtml = '';
function renderSheet() {
  if (!sheet) return;
  const html =
    `<button class="close" data-action="close-sheet" aria-label="Close">×</button>` +
    (sheet.kind === 'building' ? buildingSheet(sheet.id) : sheet.kind === 'agents' ? agentsSheet() : missionsSheet());
  // Only touch the page when something changed, so a button is never replaced mid-tap.
  if (html !== lastSheetHtml) {
    $('sheet').innerHTML = html;
    lastSheetHtml = html;
  }
  $('sheet').classList.remove('hidden');
}

document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-action]');
  if (!el || el.disabled) return;
  const id = el.dataset.id;
  const actions = {
    'open-agents': () => openSheet('agents'),
    'open-missions': () => openSheet('missions'),
    'close-sheet': closeSheet,
    upgrade: () => meta.startUpgrade(id),
    train: () => meta.train(id),
    'level-up': () => meta.levelUp(Number(id)),
    'toggle-team': () => meta.toggleTeam(Number(id)),
    'threat-down': () => (threat = Math.max(1, threat - 1)),
    'threat-up': () => (threat = Math.min(meta.maxThreat, threat + 1)),
    deploy: startMission,
    'select-agent': () => (selected = Number(id)),
    retreat: () => {
      if (running) game.status = 'lost';
    },
  };
  actions[el.dataset.action]?.();
  renderSheet();
});

window.addEventListener('keydown', (e) => {
  const n = Number(e.key) - 1;
  if (mode === 'mission' && game?.agents[n]) selected = n;
});

// ---------- pointer input on the 3D view ----------
let down = null;
canvas.addEventListener('pointerdown', (e) => (down = { x: e.clientX, y: e.clientY, lastX: e.clientX, t: performance.now() }));
canvas.addEventListener('pointermove', (e) => {
  if (mode === 'base') {
    if (down && e.buttons) {
      baseYaw -= (e.clientX - down.lastX) * 0.006;
      down.lastX = e.clientX;
    } else if (e.pointerType === 'mouse')
      canvas.style.cursor = base.pick(e.clientX, e.clientY, window.innerWidth, window.innerHeight) ? 'pointer' : 'grab';
    return;
  }
  if (e.pointerType !== 'mouse' || e.buttons) return;
  canvas.style.cursor = running && pick(e.clientX, e.clientY, 22) ? 'pointer' : 'grab';
});
canvas.addEventListener('pointerup', (e) => {
  if (!down) return;
  const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
  const quick = performance.now() - down.t < 600;
  down = null;
  if (moved > 8 || !quick) return;

  if (mode === 'base') {
    const id = base.pick(e.clientX, e.clientY, window.innerWidth, window.innerHeight);
    if (id) openSheet('building', id);
    else closeSheet();
    return;
  }
  if (!running) return;
  const hit = pick(e.clientX, e.clientY, e.pointerType === 'mouse' ? 22 : 34);
  if (!hit) return;
  if (hit.type === 'city') {
    if (game.sendAgent(selected, hit.id)) {
      // Hand the next order to an agent that has nothing to do.
      const free = game.agents.findIndex((a, i) => i !== selected && !a.move && a.clean === null && !game.cities[a.city].infected);
      if (free >= 0) selected = free;
    }
  } else if (!game.quarantine(hit.id)) {
    notice = game.charges < 1 ? 'No quarantine charges left — wait for one to recharge' : 'That link is already quarantined';
    noticeUntil = performance.now() + 2200;
  }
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

// ---------- per-frame sync: mission ----------
const tmp = new THREE.Vector3();
const side = new THREE.Vector3();
function project(point, out) {
  tmp.copy(point).project(camera);
  out.set((tmp.x * 0.5 + 0.5) * window.innerWidth, (-tmp.y * 0.5 + 0.5) * window.innerHeight);
  // A point near the surface is visible when it is on the camera's side of the horizon.
  return tmp.copy(point).normalize().dot(camera.position) > 1.0;
}

function syncMission(now) {
  const beat = 0.5 + 0.5 * Math.sin(now * 0.006);

  game.cities.forEach((c, i) => {
    const v = view.cities[i];
    const immune = game.isImmune(c);
    const shielded = !c.infected && game.isShielded(c);
    const color = c.infected ? BAD : shielded ? SHIELD : GOOD;
    v.core.material.color.copy(glow(color, c.infected ? 2.2 + beat : immune || shielded ? 2.6 : 1.5));
    v.ring.material.color.copy(glow(color, c.infected ? 2.4 : shielded ? 2 : 1.2));
    v.ring.material.opacity = c.infected ? 0.95 : immune || shielded ? 0.9 : 0.5;
    v.ring.scale.setScalar(c.infected ? 1.25 + 0.5 * beat : immune || shielded ? 1.5 : 1);
    v.front = project(v.core.position, v.screen);
    v.label.style.display = v.front ? '' : 'none';
    v.label.style.transform = `translate(${v.screen.x + 9}px, ${v.screen.y - 6}px)`;
    v.label.classList.toggle('infected', c.infected);
  });

  const spreads = new Map(game.activeSpreads.map((s) => [s.link, s]));
  game.links.forEach((l, i) => {
    const v = view.links[i];
    const blocked = game.isQuarantined(l);
    const spread = spreads.get(i);
    v.material.color.copy(blocked ? glow(WARN, 1.6) : spread ? glow(BAD, 1.8) : IDLE_LINK);
    v.material.opacity = blocked || spread ? 1 : 0.55;
    v.material.gapSize = blocked ? 0.014 : 0;
    v.handle.material.color.copy(blocked ? glow(WARN, 2.8) : game.charges > 0 ? glow(WARN, 0.75) : new THREE.Color(0x56606c));
    v.handle.scale.setScalar(blocked ? 1.5 : 1);
    v.handle.rotation.y = now * 0.001;
    v.front = project(v.mid, v.screen);
    v.pulse.visible = !!spread;
    if (spread) {
      v.pulse.position.copy(arcPoint(v.a, v.b, l.a === spread.from ? spread.progress : 1 - spread.progress, v.lift));
      v.pulse.scale.setScalar(1 + 0.4 * beat);
    }
  });

  game.agents.forEach((a, i) => {
    const v = view.agents[i];
    let pos;
    if (a.move) {
      const from = view.cities[a.move.from].dir;
      const to = view.cities[a.move.to].dir;
      const t = a.move.t * a.move.t * (3 - 2 * a.move.t);
      pos = arcPoint(from, to, t, 0.12 * from.angleTo(to), 0);
    } else pos = view.cities[a.city].dir.clone();
    v.group.position.copy(pos);
    v.group.quaternion.setFromUnitVectors(UP, tmp.copy(pos).normalize());
    // Agents sharing a city stand side by side instead of inside each other.
    const sharing = game.agents.filter((o) => !o.move && !a.move && o.city === a.city);
    const slot = sharing.indexOf(a) - (sharing.length - 1) / 2;
    v.body.position.set(slot * 0.05, 0.07 + 0.008 * Math.sin(now * 0.004 + i), 0);
    v.body.rotation.y = now * 0.003;
    const chosen = i === selected;
    v.halo.material.color.copy(chosen ? glow(new THREE.Color(0xffffff), 2.2) : glow(v.color, 1.3));
    v.halo.scale.setScalar(a.clean !== null ? 1 + 1.6 * a.clean : chosen ? 1.25 + 0.15 * beat : 1);
    v.halo.material.opacity = a.clean !== null ? 1 - 0.5 * a.clean : 0.9;
  });
}

function syncMissionHud(now) {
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

  const name = (id) => game.cities[id].name;
  [...$('chips').children].forEach((chip, i) => {
    const a = game.agents[i];
    const text = a.move ? `To ${name(a.move.to)}` : a.clean !== null ? `Cleaning ${Math.round(a.clean * 100)}%` : `In ${name(a.city)}`;
    const small = chip.lastChild;
    if (small.textContent !== text) small.textContent = text;
    chip.classList.toggle('selected', i === selected);
  });
  $('status').textContent = now < noticeUntil ? notice : `Tap a city to send ${game.agents[selected].name}`;
}

// ---------- per-frame sync: data center ----------
function syncBase(now) {
  const finished = meta.tick();
  if (finished) meta.save();
  const s = meta.state;
  $('compute').textContent = Math.floor(s.compute);
  $('compute-cap').textContent = meta.computeCap;
  $('compute-rate').textContent = meta.computeRate;
  $('data').textContent = s.data;
  $('team-count').textContent = `${s.team.length}/${meta.teamSize}`;

  base.frame(now, baseYaw);
  base.update(meta, now, selectedBuilding);
  base.project(window.innerWidth, window.innerHeight);
  const progress = meta.upgradeProgress();
  for (const label of $('labels').children) {
    const id = label.dataset.id;
    const b = base.buildings[id];
    const building = progress?.id === id;
    const html = building
      ? `${BUILDINGS[id].name}<small>Upgrading · ${seconds(progress.secondsLeft)}</small><div class="bar"><i style="width:${Math.round(progress.fraction * 100)}%"></i></div>`
      : `${BUILDINGS[id].name} · L${meta.level[id]}`;
    if (label.dataset.html !== html) {
      label.innerHTML = html;
      label.dataset.html = html;
    }
    label.style.borderColor = css(BUILDING_COLORS[id]);
    label.style.transform = `translate(-50%, -100%) translate(${b.screen.x}px, ${b.screen.y}px)`;
  }
  $('base-hint').classList.toggle('hidden', !!sheet);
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
  base.resize(w / h);
  view?.links.forEach((l) => l.material.resolution.set(w, h));
}
window.addEventListener('resize', resize);

let last = performance.now();
let lastSlow = 0;
function frame(now) {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;

  // The day/night line drifts slowly so the whole planet gets its turn in the light.
  const sunAngle = now * 0.00003;
  sunDir.set(Math.cos(sunAngle), 0.25, Math.sin(sunAngle)).normalize();

  if (mode === 'mission') {
    if (running) {
      game.update(dt);
      if (game.status !== 'playing') endMission();
    }
    controls.rotateSpeed = 0.25 * camera.position.length();
    controls.update();
    syncMission(now);
    syncMissionHud(now);
  } else {
    syncBase(now);
    if (now - lastSlow > 500) {
      lastSlow = now;
      renderSheet();
    }
  }
  composer.render();
  requestAnimationFrame(frame);
}

window.addEventListener('pagehide', () => {
  meta.tick();
  meta.save();
});
setInterval(() => meta.save(), 10000);

resize();
setMode('base');
if (!meta.state.seenIntro)
  showOverlay({
    title: 'Your data center',
    body: `<p>Hostile AI agents are trying to take over the planet. This orbital data center is where you build the team that stops them.</p>
      <ul>
        <li><b>Tap a building</b> to upgrade it. Upgrades cost compute and take time.</li>
        <li><b>Agents</b> is where you train agents and pick your team.</li>
        <li><b>Missions</b> sends your team to Earth. Wins earn the data that bigger upgrades need.</li>
      </ul>`,
    button: 'Begin',
    then: () => {
      meta.state.seenIntro = true;
      meta.save();
    },
  });
requestAnimationFrame(frame);

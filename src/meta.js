// The player's lasting progress: data center buildings, resources, agents and team.
// Pure rules with an injected clock and storage, so the same code can move to a server later.

export const BUILDINGS = {
  core: {
    name: 'Core',
    desc: 'The heart of your data center. No other building can be a higher level than the Core.',
    max: 5,
    compute: [0, 0, 300, 800, 1600, 3000],
    data: [0, 0, 40, 120, 300, 600],
    time: [0, 0, 20, 45, 90, 180],
  },
  farm: {
    name: 'Server farm',
    desc: 'Produces compute all the time, even while you are away, and stores it.',
    max: 5,
    compute: [0, 0, 120, 300, 700, 1500],
    time: [0, 0, 10, 25, 50, 100],
    rate: [0, 60, 100, 160, 240, 340], // compute per minute
    cap: [0, 600, 1200, 2200, 3600, 6000],
  },
  lab: {
    name: 'Training lab',
    desc: 'Unlocks new agent types and sets the highest level your agents can reach.',
    max: 5,
    compute: [0, 0, 200, 450, 900, 1800],
    time: [0, 0, 15, 30, 60, 120],
  },
  link: {
    name: 'Command link',
    desc: 'Sets how many agents you can send on one mission.',
    max: 4,
    compute: [0, 0, 250, 600, 1300],
    time: [0, 0, 15, 40, 80],
  },
};

export const AGENT_TYPES = {
  patcher: { name: 'Patcher', role: 'Balanced cleaner.', cost: 100, lab: 1, cleanTime: 3, travel: 1, shield: false },
  runner: { name: 'Runner', role: 'Crosses the globe twice as fast, cleans slower.', cost: 180, lab: 2, cleanTime: 4, travel: 0.5, shield: false },
  warden: {
    name: 'Warden',
    role: 'The city it stands in cannot be infected. Cities it cleans stay immune twice as long. Slow to travel.',
    cost: 260,
    lab: 3,
    cleanTime: 3.5,
    travel: 1.3,
    shield: true,
  },
};

export const ROSTER_MAX = 6;
export const MAX_THREAT = 10;
const SAVE_KEY = 'guardian-save-v1';

const fresh = (now) => ({
  v: 1,
  compute: 150,
  data: 0,
  buildings: { core: 1, farm: 1, lab: 1, link: 1 },
  upgrade: null, // { id, startedAt, endsAt }
  agents: [{ id: 1, type: 'patcher', level: 1 }],
  team: [1],
  nextId: 2,
  threatWon: 0,
  seenIntro: false,
  seenHelp: false,
  lastTick: now,
});

export class Meta {
  constructor({ storage = null, now = Date.now } = {}) {
    this.storage = storage;
    this.now = now;
    this.state = this.load() ?? fresh(now());
    this.tick();
  }

  load() {
    try {
      const saved = JSON.parse(this.storage?.getItem(SAVE_KEY) ?? 'null');
      return saved?.v === 1 ? saved : null;
    } catch {
      return null;
    }
  }

  save() {
    try {
      this.storage?.setItem(SAVE_KEY, JSON.stringify(this.state));
    } catch {
      // Storage can be unavailable; the game still works for this visit.
    }
  }

  reset() {
    this.state = fresh(this.now());
    this.save();
  }

  // ----- resources -----
  get level() {
    return this.state.buildings;
  }
  get computeRate() {
    return BUILDINGS.farm.rate[this.level.farm];
  }
  get computeCap() {
    return BUILDINGS.farm.cap[this.level.farm];
  }
  get teamSize() {
    return this.level.link;
  }

  /** Advance the clock: produce compute for the time passed and finish a due upgrade. */
  tick() {
    const s = this.state;
    const now = this.now();
    // An upgrade that finished while away changes the farm's rate from that moment on.
    const done = s.upgrade && now >= s.upgrade.endsAt ? s.upgrade : null;
    const produce = (from, to) => {
      if (s.compute < this.computeCap)
        s.compute = Math.min(this.computeCap, s.compute + (this.computeRate * Math.max(0, to - from)) / 60000);
    };
    if (done) {
      produce(s.lastTick, done.endsAt);
      s.buildings[done.id] += 1;
      s.upgrade = null;
      produce(Math.max(s.lastTick, done.endsAt), now);
    } else produce(s.lastTick, now);
    s.lastTick = now;
    return done?.id ?? null;
  }

  // ----- buildings -----
  upgradeInfo(id) {
    const b = BUILDINGS[id];
    const s = this.state;
    const next = this.level[id] + 1;
    if (next > b.max) return { ok: false, reason: 'Highest level reached', maxed: true };
    const info = { next, compute: b.compute[next], data: b.data?.[next] ?? 0, time: b.time[next] };
    let reason = null;
    if (s.upgrade) reason = `Busy upgrading the ${BUILDINGS[s.upgrade.id].name}`;
    else if (id !== 'core' && next > this.level.core) reason = `Needs Core level ${next}`;
    else if (info.compute > this.computeCap && s.compute < info.compute) reason = 'Upgrade the Server farm to store enough compute';
    else if (s.compute < info.compute) reason = 'Not enough compute yet';
    else if (s.data < info.data) reason = 'Not enough data — win missions to earn it';
    return { ...info, ok: !reason, reason };
  }

  startUpgrade(id) {
    const info = this.upgradeInfo(id);
    if (!info.ok) return false;
    const s = this.state;
    const now = this.now();
    s.compute -= info.compute;
    s.data -= info.data;
    s.upgrade = { id, startedAt: now, endsAt: now + info.time * 1000 };
    this.save();
    return true;
  }

  upgradeProgress() {
    const u = this.state.upgrade;
    if (!u) return null;
    const now = this.now();
    return { id: u.id, fraction: Math.min(1, (now - u.startedAt) / (u.endsAt - u.startedAt)), secondsLeft: Math.max(0, (u.endsAt - now) / 1000) };
  }

  // ----- agents -----
  agent(id) {
    return this.state.agents.find((a) => a.id === id);
  }

  trainInfo(type) {
    const t = AGENT_TYPES[type];
    const s = this.state;
    let reason = null;
    if (this.level.lab < t.lab) reason = `Needs Training lab level ${t.lab}`;
    else if (s.agents.length >= ROSTER_MAX) reason = `Roster is full (${ROSTER_MAX} agents)`;
    else if (s.compute < t.cost) reason = 'Not enough compute yet';
    return { ok: !reason, reason, cost: t.cost, locked: this.level.lab < t.lab };
  }

  train(type) {
    if (!this.trainInfo(type).ok) return false;
    const s = this.state;
    s.compute -= AGENT_TYPES[type].cost;
    const id = s.nextId++;
    s.agents.push({ id, type, level: 1 });
    if (s.team.length < this.teamSize) s.team.push(id);
    this.save();
    return true;
  }

  levelUpInfo(id) {
    const a = this.agent(id);
    const cost = 30 * a.level;
    let reason = null;
    if (a.level >= this.level.lab) reason = a.level >= BUILDINGS.lab.max ? 'Highest level reached' : `Needs Training lab level ${a.level + 1}`;
    else if (this.state.data < cost) reason = 'Not enough data';
    return { ok: !reason, reason, cost };
  }

  levelUp(id) {
    const info = this.levelUpInfo(id);
    if (!info.ok) return false;
    this.state.data -= info.cost;
    this.agent(id).level += 1;
    this.save();
    return true;
  }

  /** Put an agent in the team or take it out. Fails when the team is full. */
  toggleTeam(id) {
    const team = this.state.team;
    const at = team.indexOf(id);
    if (at >= 0) team.splice(at, 1);
    else if (team.length < this.teamSize) team.push(id);
    else return false;
    this.save();
    return true;
  }

  /** Mission stats for one agent: each level cleans 12% faster and travels 6% faster. */
  stats(a) {
    const t = AGENT_TYPES[a.type];
    return {
      name: `${t.name} L${a.level}`,
      type: a.type,
      cleanTime: t.cleanTime * 0.88 ** (a.level - 1),
      travel: t.travel * 0.94 ** (a.level - 1),
      shield: t.shield,
    };
  }

  teamLoadout() {
    return this.state.team.map((id) => this.stats(this.agent(id)));
  }

  // ----- missions -----
  get maxThreat() {
    return Math.min(MAX_THREAT, this.state.threatWon + 1);
  }

  /** Higher threats start with more infected cities, spread faster and wider, and take longer to clean. */
  missionRules(threat) {
    const spreadMin = Math.max(2.2, 6.5 - 0.45 * threat);
    return {
      startInfected: Math.min(6, 3 + Math.floor((threat - 1) / 2)),
      spreadLinks: threat >= 5 ? 2 : 1,
      hardness: 1 + 0.12 * (threat - 1),
      spreadMin,
      spreadMax: spreadMin * 1.6,
    };
  }

  reward(threat, won) {
    return won ? { compute: 50 + 30 * threat, data: 25 + 15 * threat } : { compute: 10 * threat, data: 0 };
  }

  finishMission(threat, won) {
    const s = this.state;
    const r = this.reward(threat, won);
    // Loot can overfill storage; production just pauses until it is spent.
    s.compute += r.compute;
    s.data += r.data;
    if (won) s.threatWon = Math.max(s.threatWon, threat);
    this.save();
    return r;
  }
}

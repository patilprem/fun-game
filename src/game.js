// Pure game rules: no rendering, no browser APIs. The renderer reads this state every frame.

export const CITIES = [
  { name: 'New York', lat: 40.71, lon: -74.01 },
  { name: 'Los Angeles', lat: 34.05, lon: -118.24 },
  { name: 'Mexico City', lat: 19.43, lon: -99.13 },
  { name: 'São Paulo', lat: -23.55, lon: -46.63 },
  { name: 'Buenos Aires', lat: -34.6, lon: -58.38 },
  { name: 'London', lat: 51.51, lon: -0.13 },
  { name: 'Paris', lat: 48.86, lon: 2.35 },
  { name: 'Moscow', lat: 55.76, lon: 37.62 },
  { name: 'Istanbul', lat: 41.01, lon: 28.98 },
  { name: 'Cairo', lat: 30.04, lon: 31.24 },
  { name: 'Lagos', lat: 6.52, lon: 3.38 },
  { name: 'Nairobi', lat: -1.29, lon: 36.82 },
  { name: 'Johannesburg', lat: -26.2, lon: 28.05 },
  { name: 'Dubai', lat: 25.2, lon: 55.27 },
  { name: 'Mumbai', lat: 19.08, lon: 72.88 },
  { name: 'Delhi', lat: 28.61, lon: 77.21 },
  { name: 'Beijing', lat: 39.9, lon: 116.41 },
  { name: 'Tokyo', lat: 35.68, lon: 139.69 },
  { name: 'Singapore', lat: 1.35, lon: 103.82 },
  { name: 'Sydney', lat: -33.87, lon: 151.21 },
];

export const RULES = {
  spreadMin: 5, // seconds for the worm to cross a link
  spreadMax: 8,
  spreadPause: 1.5, // pause before an infected city picks its next target
  spreadLinks: 1, // how many links one infected city attacks at once
  hardness: 1, // multiplies how long every clean takes
  immuneTime: 8, // a cleaned city cannot be reinfected for this long
  travelBase: 1.2,
  travelPerHalfGlobe: 2.5,
  quarantineTime: 20,
  quarantineCharges: 3,
  quarantineRecharge: 10,
  startInfected: 4,
};

const RAD = Math.PI / 180;

/** Great-circle angle between two cities, in radians. */
export function angleBetween(a, b) {
  const s =
    Math.sin(a.lat * RAD) * Math.sin(b.lat * RAD) +
    Math.cos(a.lat * RAD) * Math.cos(b.lat * RAD) * Math.cos((a.lon - b.lon) * RAD);
  return Math.acos(Math.min(1, Math.max(-1, s)));
}

/** Each city links to its nearest neighbours; extra links are added until the network is connected. */
export function buildLinks(cities, k = 2) {
  const keys = new Set();
  const add = (a, b) => keys.add(a < b ? `${a}-${b}` : `${b}-${a}`);
  cities.forEach((c, i) => {
    cities
      .map((o, j) => ({ j, d: angleBetween(c, o) }))
      .filter((o) => o.j !== i)
      .sort((x, y) => x.d - y.d)
      .slice(0, k)
      .forEach((o) => add(i, o.j));
  });
  for (;;) {
    const group = components(cities.length, keys);
    if (new Set(group).size === 1) break;
    let best = null;
    for (let i = 0; i < cities.length; i++)
      for (let j = i + 1; j < cities.length; j++) {
        if (group[i] === group[j]) continue;
        const d = angleBetween(cities[i], cities[j]);
        if (!best || d < best.d) best = { i, j, d };
      }
    add(best.i, best.j);
  }
  return [...keys].map((key, id) => {
    const [a, b] = key.split('-').map(Number);
    return { id, a, b };
  });
}

function components(n, keys) {
  const group = Array.from({ length: n }, (_, i) => i);
  const find = (i) => (group[i] === i ? i : (group[i] = find(group[i])));
  for (const key of keys) {
    const [a, b] = key.split('-').map(Number);
    group[find(a)] = find(b);
  }
  return group.map((_, i) => find(i));
}

/** What an agent looks like to the mission rules. The data center decides these numbers. */
export const DEFAULT_AGENT = { name: 'Agent', type: 'patcher', cleanTime: 3, travel: 1, shield: false };

export class Game {
  constructor({ rng = Math.random, cities = CITIES, rules = RULES, team = [DEFAULT_AGENT] } = {}) {
    this.rng = rng;
    this.rules = rules;
    this.time = 0;
    this.status = 'playing';
    this.cities = cities.map((c, id) => ({
      ...c,
      id,
      infected: false,
      immuneUntil: 0,
      spreads: [], // each is { link, target, progress, duration }
      pause: 0,
    }));
    this.links = buildLinks(cities).map((l) => ({ ...l, quarantinedUntil: 0 }));
    this.loseAt = Math.ceil(this.cities.length / 2);
    this.charges = rules.quarantineCharges;
    this.recharge = 0;

    // Seed the worm, then start the agent as far from it as possible.
    const seeds = [];
    for (let tries = 0; seeds.length < rules.startInfected; tries++) {
      const c = this.cities[Math.floor(rng() * this.cities.length)];
      // Prefer seeds that are not neighbours, but give up on that if the map is too crowded.
      if (seeds.includes(c) || (tries < 400 && seeds.some((s) => this.linkBetween(s.id, c.id)))) continue;
      seeds.push(c);
    }
    seeds.forEach((c) => this.infect(c));
    const far = this.cities
      .filter((c) => !c.infected)
      .map((c) => ({ c, d: Math.min(...seeds.map((s) => angleBetween(c, s))) }))
      .sort((x, y) => y.d - x.d);
    this.agents = team.map((t, i) => ({
      ...DEFAULT_AGENT,
      ...t,
      city: far[i % far.length].c.id,
      move: null,
      queued: null,
      clean: null,
    }));
  }

  get infectedCount() {
    return this.cities.filter((c) => c.infected).length;
  }

  linkBetween(a, b) {
    return this.links.find((l) => (l.a === a && l.b === b) || (l.a === b && l.b === a));
  }

  linksOf(id) {
    return this.links.filter((l) => l.a === id || l.b === id);
  }

  isQuarantined(link) {
    return link.quarantinedUntil > this.time;
  }

  isImmune(city) {
    return city.immuneUntil > this.time;
  }

  /** A shielding agent that is standing still protects its city. */
  isShielded(city) {
    return this.agents.some((a) => a.shield && !a.move && a.city === city.id);
  }

  canBeInfected(city) {
    return !city.infected && !this.isImmune(city) && !this.isShielded(city);
  }

  infect(city) {
    city.infected = true;
    city.spreads = [];
    city.pause = this.rules.spreadPause;
  }

  /** Every crossing in progress, as { from, link, target, progress }. */
  get activeSpreads() {
    return this.cities.flatMap((c) => c.spreads.map((s) => ({ from: c.id, ...s })));
  }

  /** Player order: send one agent to a city. Orders given mid-flight run on arrival. */
  sendAgent(index, cityId) {
    const a = this.agents[index];
    if (this.status !== 'playing' || !a) return false;
    if (a.move) {
      a.queued = cityId;
      return true;
    }
    if (a.city === cityId) return false;
    const r = this.rules;
    const angle = angleBetween(this.cities[a.city], this.cities[cityId]);
    a.clean = null;
    a.move = {
      from: a.city,
      to: cityId,
      t: 0,
      duration: a.travel * (r.travelBase + (r.travelPerHalfGlobe * angle) / Math.PI),
    };
    return true;
  }

  /** Player order: block a link for a while. Costs one charge. */
  quarantine(linkId) {
    const link = this.links[linkId];
    if (this.status !== 'playing' || this.charges < 1 || this.isQuarantined(link)) return false;
    this.charges -= 1;
    link.quarantinedUntil = this.time + this.rules.quarantineTime;
    for (const c of this.cities) c.spreads = c.spreads.filter((s) => s.link !== linkId);
    return true;
  }

  update(dt) {
    if (this.status !== 'playing') return;
    const r = this.rules;
    this.time += dt;

    if (this.charges < r.quarantineCharges) {
      this.recharge += dt;
      if (this.recharge >= r.quarantineRecharge) {
        this.recharge = 0;
        this.charges += 1;
      }
    }

    this.agents.forEach((a, i) => this.updateAgent(a, i, dt));
    this.updateWorm(dt);

    const infected = this.infectedCount;
    if (infected === 0) this.status = 'won';
    else if (infected >= this.loseAt) this.status = 'lost';
  }

  updateAgent(a, index, dt) {
    if (a.move) {
      a.move.t += dt / a.move.duration;
      if (a.move.t < 1) return;
      a.city = a.move.to;
      a.move = null;
      if (a.queued !== null) {
        const next = a.queued;
        a.queued = null;
        if (this.sendAgent(index, next)) return;
      }
    }
    const here = this.cities[a.city];
    if (!here.infected) {
      a.clean = null;
      return;
    }
    // An agent standing on an infected city cleans it without being told.
    a.clean = (a.clean ?? 0) + dt / (a.cleanTime * this.rules.hardness);
    if (a.clean >= 1) {
      a.clean = null;
      here.infected = false;
      here.spreads = [];
      here.immuneUntil = this.time + this.rules.immuneTime * (a.shield ? 2 : 1);
    }
  }

  updateWorm(dt) {
    const r = this.rules;
    for (const c of this.cities) {
      if (!c.infected) continue;
      for (const s of c.spreads) {
        const target = this.cities[s.target];
        if (!this.canBeInfected(target)) {
          s.dead = true;
          continue;
        }
        s.progress += dt / s.duration;
        if (s.progress >= 1) {
          this.infect(target);
          s.dead = true;
        }
      }
      c.spreads = c.spreads.filter((s) => !s.dead);

      c.pause -= dt;
      if (c.pause > 0 || c.spreads.length >= r.spreadLinks) continue;
      const options = this.linksOf(c.id).filter((l) => {
        const other = this.cities[l.a === c.id ? l.b : l.a];
        return !this.isQuarantined(l) && this.canBeInfected(other) && !c.spreads.some((s) => s.link === l.id);
      });
      if (!options.length) continue;
      const link = options[Math.floor(this.rng() * options.length)];
      c.pause = r.spreadPause;
      c.spreads.push({
        link: link.id,
        target: link.a === c.id ? link.b : link.a,
        progress: 0,
        duration: r.spreadMin + this.rng() * (r.spreadMax - r.spreadMin),
      });
    }
  }
}

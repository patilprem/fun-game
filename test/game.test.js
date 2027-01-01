import test from 'node:test';
import assert from 'node:assert/strict';
import { Game, RULES, CITIES, DEFAULT_AGENT, buildLinks } from '../src/game.js';

const run = (g, seconds) => {
  for (let t = 0; t < seconds && g.status === 'playing'; t += 0.1) g.update(0.1);
};

test('the link network connects every city', () => {
  const links = buildLinks(CITIES);
  const seen = new Set([0]);
  for (let grew = true; grew; ) {
    grew = false;
    for (const l of links)
      if (seen.has(l.a) !== seen.has(l.b)) {
        seen.add(l.a).add(l.b);
        grew = true;
      }
  }
  assert.equal(seen.size, CITIES.length);
});

test('a new game starts with the configured outbreak and every agent on its own clean city', () => {
  const g = new Game({ team: [DEFAULT_AGENT, DEFAULT_AGENT, DEFAULT_AGENT] });
  assert.equal(g.infectedCount, g.rules.startInfected);
  assert.equal(g.agents.length, 3);
  assert.equal(new Set(g.agents.map((a) => a.city)).size, 3);
  assert.ok(g.agents.every((a) => !g.cities[a.city].infected));
});

test('an ignored worm takes half the planet', () => {
  const g = new Game();
  run(g, 600);
  assert.equal(g.status, 'lost');
  assert.ok(g.infectedCount >= g.loseAt);
});

test('an agent cleans the city it is sent to and leaves it immune', () => {
  const g = new Game();
  const target = g.cities.find((c) => c.infected);
  g.sendAgent(0, target.id);
  run(g, 7); // longest trip is 3.7s, cleaning is 3s
  assert.equal(g.agents[0].city, target.id);
  assert.equal(target.infected, false);
  assert.ok(g.isImmune(target));
});

test('a faster agent arrives sooner and a harder worm takes longer to clean', () => {
  const trip = (team, rules = RULES) => {
    // Same seeded dice for every run, so only the agent or rule under test differs.
    let seed = 7;
    const rng = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const g = new Game({ team, rules, rng });
    const target = g.cities.find((c) => c.infected);
    g.sendAgent(0, target.id);
    while (target.infected && g.time < 60) g.update(0.05);
    return g.time;
  };
  const normal = trip([DEFAULT_AGENT]);
  assert.ok(trip([{ ...DEFAULT_AGENT, travel: 0.5 }]) < normal);
  assert.ok(trip([DEFAULT_AGENT], { ...RULES, hardness: 2 }) > normal);
});

test('a quarantine stops the worm crossing and costs a charge', () => {
  const g = new Game();
  run(g, 2);
  const { link } = g.activeSpreads[0];
  assert.ok(g.quarantine(link));
  assert.equal(g.charges, g.rules.quarantineCharges - 1);
  assert.equal(g.quarantine(link), false, 'cannot quarantine the same link twice');
  run(g, 4);
  assert.ok(!g.activeSpreads.some((s) => s.link === link));
  assert.ok(g.isQuarantined(g.links[link]));
});

test('a shielding agent standing in a city keeps the worm out', () => {
  const g = new Game({ team: [{ ...DEFAULT_AGENT, shield: true }], rules: { ...RULES, spreadMin: 0.5, spreadMax: 0.6 } });
  const home = g.cities[g.agents[0].city];
  run(g, 120);
  assert.equal(home.infected, false);
});

test('a stronger worm attacks several links from one city at once', () => {
  const g = new Game({ rules: { ...RULES, startInfected: 1, spreadLinks: 2, spreadPause: 0.1, spreadMin: 50, spreadMax: 50 } });
  run(g, 3);
  assert.equal(g.activeSpreads.length, 2);
});

test('cleaning the last infected city wins', () => {
  const g = new Game({ rules: { ...RULES, startInfected: 1, spreadMin: 999, spreadMax: 999 } });
  g.sendAgent(0, g.cities.find((c) => c.infected).id);
  run(g, 10);
  assert.equal(g.status, 'won');
});

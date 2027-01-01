import test from 'node:test';
import assert from 'node:assert/strict';
import { Game, CITIES, buildLinks } from '../src/game.js';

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

test('a new game starts with the configured outbreak and the agent on a clean city', () => {
  const g = new Game();
  assert.equal(g.infectedCount, g.rules.startInfected);
  assert.equal(g.cities[g.agent.city].infected, false);
});

test('an ignored worm takes half the planet', () => {
  const g = new Game();
  run(g, 600);
  assert.equal(g.status, 'lost');
  assert.ok(g.infectedCount >= g.loseAt);
});

test('the agent cleans the city it is sent to and leaves it immune', () => {
  const g = new Game();
  const target = g.cities.find((c) => c.infected);
  g.sendAgent(target.id);
  run(g, 7); // longest trip is 3.7s, cleaning is 3s
  assert.equal(g.agent.city, target.id);
  assert.equal(target.infected, false);
  assert.ok(g.isImmune(target));
});

test('a quarantine stops the worm crossing and costs a charge', () => {
  const g = new Game();
  run(g, 2);
  const source = g.cities.find((c) => c.spread);
  const { link, target } = source.spread;
  assert.ok(g.quarantine(link));
  assert.equal(g.charges, g.rules.quarantineCharges - 1);
  assert.equal(source.spread?.link === link, false);
  assert.equal(g.quarantine(link), false, 'cannot quarantine the same link twice');
  run(g, 4);
  assert.ok(!g.cities.some((c) => c.spread && c.spread.link === link));
  assert.ok(g.isQuarantined(g.links[link]));
  void target;
});

test('cleaning the last infected city wins', () => {
  const g = new Game({ rules: { ...new Game().rules, startInfected: 1, spreadMin: 999, spreadMax: 999 } });
  g.sendAgent(g.cities.find((c) => c.infected).id);
  run(g, 10);
  assert.equal(g.status, 'won');
});

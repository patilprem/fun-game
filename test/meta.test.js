import test from 'node:test';
import assert from 'node:assert/strict';
import { Meta, BUILDINGS, AGENT_TYPES } from '../src/meta.js';

function setup() {
  let t = 1_000_000;
  const saved = new Map();
  const storage = { getItem: (k) => saved.get(k) ?? null, setItem: (k, v) => saved.set(k, v) };
  const make = () => new Meta({ storage, now: () => t });
  return { meta: make(), reload: make, wait: (s) => (t += s * 1000) };
}

test('a new player starts with one patcher in the team', () => {
  const { meta } = setup();
  assert.deepEqual(meta.state.team, [1]);
  assert.equal(meta.teamLoadout()[0].type, 'patcher');
});

test('the server farm produces compute over time and stops at its storage limit', () => {
  const { meta, wait } = setup();
  const before = meta.state.compute;
  wait(60);
  meta.tick();
  assert.equal(Math.round(meta.state.compute - before), BUILDINGS.farm.rate[1]);
  wait(3600 * 5);
  meta.tick();
  assert.equal(meta.state.compute, meta.computeCap);
});

test('an upgrade costs compute, takes time, and finishes even while away', () => {
  const { meta, wait, reload } = setup();
  meta.state.compute = 500;
  meta.state.data = 100;
  assert.ok(meta.startUpgrade('core'));
  assert.equal(meta.state.compute, 500 - BUILDINGS.core.compute[2]);
  assert.equal(meta.level.core, 1, 'not finished yet');
  assert.equal(meta.upgradeInfo('farm').ok, false, 'only one upgrade at a time');
  wait(BUILDINGS.core.time[2] + 1);
  const later = reload();
  assert.equal(later.level.core, 2);
  assert.equal(later.state.upgrade, null);
});

test('other buildings cannot pass the Core level', () => {
  const { meta } = setup();
  meta.state.compute = 600;
  const info = meta.upgradeInfo('farm');
  assert.equal(info.ok, false);
  assert.match(info.reason, /Core level 2/);
});

test('the Core needs data, which only missions give', () => {
  const { meta } = setup();
  meta.state.compute = 600;
  assert.equal(meta.upgradeInfo('core').ok, false);
  meta.finishMission(1, true);
  assert.ok(meta.state.data >= BUILDINGS.core.data[2]);
  assert.ok(meta.upgradeInfo('core').ok);
  assert.equal(meta.maxThreat, 2);
});

test('agent types unlock with the Training lab and the Command link sets team size', () => {
  const { meta } = setup();
  meta.state.compute = 600;
  assert.equal(meta.train('runner'), false, 'runner needs lab level 2');
  assert.ok(meta.train('patcher'));
  assert.equal(meta.state.agents.length, 2);
  assert.equal(meta.state.team.length, 1, 'team is full at Command link level 1');
  assert.equal(meta.toggleTeam(2), false);
  meta.state.buildings.link = 2;
  meta.state.buildings.lab = 2;
  assert.ok(meta.toggleTeam(2));
  assert.ok(meta.train('runner'));
  assert.equal(meta.teamLoadout().length, 2);
});

test('levelling an agent costs data, is capped by the lab, and makes it faster', () => {
  const { meta } = setup();
  const slow = meta.stats(meta.agent(1)).cleanTime;
  meta.state.data = 100;
  assert.equal(meta.levelUp(1), false, 'lab level 1 caps agents at level 1');
  meta.state.buildings.lab = 2;
  assert.ok(meta.levelUp(1));
  assert.equal(meta.state.data, 70);
  assert.ok(meta.stats(meta.agent(1)).cleanTime < slow);
  assert.equal(AGENT_TYPES.warden.shield, true);
});

test('progress survives a reload', () => {
  const { meta, reload } = setup();
  meta.finishMission(1, true);
  const again = reload();
  assert.equal(again.state.threatWon, 1);
  assert.equal(again.state.data, meta.state.data);
});

test('every building can afford its next level with the storage available at that point', () => {
  for (let core = 2; core <= BUILDINGS.core.max; core++) {
    const cap = BUILDINGS.farm.cap[core - 1];
    assert.ok(BUILDINGS.core.compute[core] <= cap, `Core level ${core}`);
  }
});

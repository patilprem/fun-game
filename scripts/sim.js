// Balance check: plays many missions with simple bots and prints win rates per threat level and team.
import { Game, RULES, angleBetween } from '../src/game.js';
import { Meta, MAX_THREAT } from '../src/meta.js';

const meta = new Meta();
const agent = (type, level = 1) => meta.stats({ type, level });
const TEAMS = {
  '1 patcher L1': [agent('patcher')],
  '2 patchers L1': [agent('patcher'), agent('patcher')],
  'patcher+runner L2': [agent('patcher', 2), agent('runner', 2)],
  'patcher+runner+warden L3': [agent('patcher', 3), agent('runner', 3), agent('warden', 3)],
  '4 mixed L4': [agent('patcher', 4), agent('runner', 4), agent('warden', 4), agent('patcher', 4)],
  '4 mixed L5': [agent('patcher', 5), agent('runner', 5), agent('warden', 5), agent('patcher', 5)],
};

// Each idle agent goes to the nearest infected city nobody else is heading for; the bot also blocks the most advanced spread.
function bot(g) {
  const taken = new Set(g.agents.map((a) => (a.move ? a.move.to : a.clean !== null ? a.city : -1)));
  g.agents.forEach((a, i) => {
    if (a.move || a.clean !== null) return;
    const here = g.cities[a.city];
    const next = g.cities
      .filter((c) => c.infected && !taken.has(c.id))
      .sort((x, y) => angleBetween(here, x) - angleBetween(here, y))[0];
    if (next && g.sendAgent(i, next.id)) taken.add(next.id);
  });
  const s = g.activeSpreads.sort((x, y) => y.progress - x.progress)[0];
  if (s && s.progress > 0.5) g.quarantine(s.link);
}

const runs = Number(process.argv[2] ?? 200);
console.log(`Win rate over ${runs} missions (bot reacts instantly, so people will do worse)\n`);
console.log('threat'.padEnd(8) + Object.keys(TEAMS).map((t) => t.padEnd(26)).join(''));
for (let threat = 1; threat <= MAX_THREAT; threat++) {
  const cells = Object.values(TEAMS).map((team) => {
    let wins = 0;
    let time = 0;
    for (let i = 0; i < runs; i++) {
      const g = new Game({ rules: { ...RULES, ...meta.missionRules(threat) }, team });
      while (g.status === 'playing' && g.time < 900) {
        bot(g);
        g.update(0.1);
      }
      if (g.status === 'won') {
        wins++;
        time += g.time;
      }
    }
    return `${Math.round((100 * wins) / runs)}%${wins ? ` (${Math.round(time / wins)}s)` : ''}`.padEnd(26);
  });
  console.log(String(threat).padEnd(8) + cells.join(''));
}

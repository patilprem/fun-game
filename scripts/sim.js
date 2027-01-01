// Balance check: plays many games with simple bots and prints how often each wins.
import { Game, angleBetween } from '../src/game.js';

function play(bot, maxTime = 600) {
  const g = new Game();
  while (g.status === 'playing' && g.time < maxTime) {
    bot(g);
    g.update(0.1);
  }
  return g;
}

const idle = () => {};
const chase = (g) => {
  const a = g.agent;
  if (a.move || a.clean !== null) return;
  const here = g.cities[a.city];
  const next = g.cities.filter((c) => c.infected).sort((x, y) => angleBetween(here, x) - angleBetween(here, y))[0];
  if (next) g.sendAgent(next.id);
};
const chaseAndBlock = (g) => {
  chase(g);
  const s = g.cities.filter((c) => c.spread).sort((x, y) => y.spread.progress - x.spread.progress)[0];
  if (s && s.spread.progress > 0.5) g.quarantine(s.spread.link);
};

for (const [name, bot] of Object.entries({ idle, chase, chaseAndBlock })) {
  const runs = Array.from({ length: 500 }, () => play(bot));
  const wins = runs.filter((g) => g.status === 'won');
  const avg = wins.reduce((s, g) => s + g.time, 0) / (wins.length || 1);
  console.log(`${name}: ${((100 * wins.length) / runs.length).toFixed(0)}% wins, average win ${avg.toFixed(0)}s`);
}

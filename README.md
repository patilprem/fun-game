# Guardian — data center and worm outbreak prototype

Hostile AI agents are trying to take over the planet. You build an orbital data center, train a team of defender agents, and send them to Earth to wipe out a worm that spreads between cities.

## How it plays

**Data center.** Four buildings, each upgraded with compute over real time, one upgrade at a time:

- **Core** caps the level of every other building. Its upgrades also cost data.
- **Server farm** produces compute all the time, including while you are away, and stores it.
- **Training lab** unlocks agent types and sets the highest level agents can reach.
- **Command link** sets how many agents go on one mission.

**Agents.** Train up to six and pick a team. Levelling an agent costs data.

- **Patcher** is a balanced cleaner.
- **Runner** crosses the globe twice as fast but cleans slower.
- **Warden** shields the city it stands in, and cities it cleans stay immune twice as long.

**Missions.** Ten threat levels. Tap an agent's button, then a city, to send it; it cleans an infected city on arrival. Tap a diamond on a link to quarantine it. You win when no city is infected and lose when the worm holds ten. Wins pay compute and data and open the next threat level.

Progress is saved in the browser's local storage, so it stays on one device for now.

## Run it

```bash
npm install
```

```bash
npm run dev
```

## Other commands

- `npm test` runs the rule tests.
- `npm run sim` plays missions with bots and prints win rates per threat level and team, for tuning difficulty.
- `npm run build` writes the hostable game to `dist/`.

## Layout

- `src/game.js` holds the mission rules. `src/meta.js` holds the data center, agents, costs and rewards. Neither has rendering code, so both can later run on a server.
- `src/main.js` draws the globe and the screens; `src/base.js` draws the 3D data center.
- `public/textures/` holds NASA-derived Earth imagery taken from the MIT-licensed `three-globe` package.
- `index.js` is the earlier quiz (`npm run quiz`).

# Guardian — worm outbreak prototype

A hostile AI worm spreads between cities along network links on a 3D Earth. You control one defender agent and must wipe the worm out before it holds half the planet.

- Tap a city to send the agent. It cleans an infected city on arrival.
- Tap a diamond on a link to quarantine it for 20 seconds. You hold up to three charges.
- Drag to rotate the globe, scroll or pinch to zoom.

## Run it

```bash
npm install
```

```bash
npm run dev
```

## Other commands

- `npm test` runs the rule tests.
- `npm run sim` plays 500 games with simple bots and prints their win rates, for tuning difficulty.
- `npm run build` writes the hostable game to `dist/`.

## Layout

- `src/game.js` holds the rules and the difficulty numbers (`RULES`). It has no rendering code, so it can later run on a server.
- `src/main.js` draws the globe and handles input with Three.js.
- `public/textures/` holds NASA-derived Earth imagery taken from the MIT-licensed `three-globe` package.
- `index.js` is the earlier quiz (`npm run quiz`).

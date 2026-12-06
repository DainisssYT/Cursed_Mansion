# The Mansion

A top-down 2D asymmetrical multiplayer horror game in development.

## Current state

The first playable milestone is a solo Explorer training run. Explore six connected rooms, sneak or sprint, use the flashlight, collect valuables, return them to the van, buy the sealed-wing key, and secure both relics before the timer expires.

This is not yet the full multiplayer MVP. Online rooms, the playable Entity role, health/downing/reviving, Dread upgrades, and the full 12-room map are planned next.

## Run locally

Requires Node.js 22 or newer.

1. Install dependencies with npm install.
2. Start the development server with npm run dev.
3. Open the local URL printed by Vite.

Create a production build with npm run build.

## Controls

- WASD / arrow keys: move.
- Shift: sneak.
- Ctrl: sprint.
- Mouse: aim flashlight.
- F: flashlight on/off.
- E: pick up or return an item.
- B: buy the gate key at the van.
- M: map.
- R: restart after the round ends.

## Assets

The included Kenney Roguelike Indoors, Roguelike Characters, RPG Audio, Particle Pack, and Generic Items assets are CC0. Asset sources and licence notes are kept beside the assets in public/assets/kenney.

## Deployment

The Vite build is configured for the /Cursed_Mansion/ GitHub Pages base path. A Pages workflow is included. This repository is currently private; GitHub Pages on a free personal account requires a public repository, so the workflow alone cannot make the game publicly accessible without changing hosting or visibility.

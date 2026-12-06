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
- C: sprint (hold).
- Mouse: aim flashlight.
- F: flashlight on/off.
- E: pick up or return an item.
- B: buy the gate key at the van.
- M: map.
- R: restart after the round ends.

## Assets

The included Kenney Roguelike Indoors, Roguelike Characters, RPG Audio, Particle Pack, and Generic Items assets are CC0. Asset sources and licence notes are kept beside the assets in public/assets/kenney.

## Deployment

The Vite build is configured for the /Cursed_Mansion/ GitHub Pages base path. The deployment workflow builds the app and then deploys its dist directory with GitHub Pages.

### One-time GitHub Pages setup

1. Open Settings → Pages for this repository.
2. Under Build and deployment, set Source to GitHub Actions.
3. Save, then open Actions and rerun the **Deploy The Mansion to GitHub Pages** workflow (or push another commit to main).

The workflow now runs actions/configure-pages before building, so missing Pages configuration is detected early. That action reads the existing Pages setup; it cannot create a Pages site using the default GITHUB_TOKEN.

**Repository plan requirement:** GitHub Free supports Pages only when the repository is public. GitHub Pro, Team, and Enterprise support Pages from private repositories. Making this repository public is not required on an eligible paid plan. Do not change visibility merely to fix the workflow unless you are comfortable publishing the source code.

**Site visibility:** a GitHub Pages site published from a private repository is still public on the internet by default (private Pages publishing requires GitHub Enterprise Cloud). The game itself is intended to be public to anyone with its link.

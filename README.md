# The Mansion

A top-down 2D asymmetrical multiplayer horror game in development.

## Current state

The solo Explorer training run covers a 12-room, 4×3 mansion floor. Explore nine front-wing rooms, sell valuables at the van, unlock the three-room sealed wing, and recover both relics before time expires. Wall-clipped flashlight vision, fog, room discovery, stamina, item carrying/drop, and restart are implemented.

Online rooms support up to three Explorers and one Entity. Each new host lobby starts with a fresh random mansion seed; the host can press **S**, type a uint32 number, and press **Enter** to choose a repeatable layout. Every joining player receives the same seed. The 12-room floor graph, closed doors, corridors, T-junctions and locked room are generated from it. Explorers open ordinary doors with **E**. Explorers share host-authoritative movement, pickups/drops, van sales, gate purchases, health, downing, revives, and round results. At 0 HP an Explorer is downed for 40 seconds and can crawl; a teammate can hold R with a medkit for 4 seconds to revive them at 40 HP with 3 seconds of protection. If they bleed out, they return to the van after a 20-second delay at 50 HP. Bandages heal 30 HP over 2.5 seconds; medkits heal 60 HP. The Entity sees an overhead room map with noise traces, Echo Pulse marks, Influence, spendable and lifetime Dread, the noise-following Wisp, and haunted-furniture charges—but never live Explorer positions or inventory. Dread can be spent on one-time, match-only sidegrades: Lingering Echo (30 Dread, +50% noise lifetime), Wisp Haste (40 Dread, +30 Wisp speed), and Haunt Reach (35 Dread, +80 furniture charge length). It can also buy passive upgrades: Stronger Influence Flow (50 / 90 / 140 Dread for three levels, +1 Influence regeneration per second per level) and Deeper Reserves (60 / 110 Dread for two levels, +25 maximum Influence per level). All five upgrades reset when the match ends.

## Run locally

Requires Node.js 22 or newer.

1. Install dependencies with npm install.
2. Start the development server with npm run dev.
3. Open the local URL printed by Vite.

Run regression tests with npm test. Create a production build with npm run build.

## Online play (experimental)

1. Open the game in one browser and choose **Create Online Room**.
2. Share the four-letter code shown in the lobby.
3. In another browser or device, choose **Join Lobby**, type the code, and press Enter. There is only one join option; players do not choose their roles.
4. The host assigns one connected guest as the Entity; all other guests become Explorers. Every guest must press **Ready** before the host can start. If the host presses Start without assigning an Entity, the game asks for confirmation before randomly choosing a connected guest. The host remains an Explorer and authoritative for the match. Rooms entered by any Explorer appear on the shared team map for every Explorer (press M).

Online Explorer interactions are host-authoritative: press E to pick up or deposit, G to drop, B to buy the gate key, 1 to buy a $30 bandage, and 2 to buy a $90 medkit at the van. Hold H to channel a 30-HP bandage; press J to use a 60-HP medkit on yourself or a nearby injured teammate. Hold R near a downed teammate to revive with a medkit. The Entity uses Space / Echo Pulse (30 Influence) to mark the loudest recent noise, Q / Summon Wisp (40 Influence, unlocked at 80 Dread) to send a noise-following Wisp into the mansion, F / Haunted Furniture (30 Influence, unlocked at 60 Dread) to telegraph a 1.2-second lane before a 30-damage charge, B / Barricade (20 Influence, unlocked at 60 Dread) to block a nearby open passage temporarily, and R / Rearrange Rooms (60 Influence, unlocked at 200 lifetime Dread) to swap two unoccupied rooms. Open the Entity upgrade panel with U; press 1, 2, or 3 (or click a row) to buy Lingering Echo (30 Dread), Wisp Haste (40 Dread), or Haunt Reach (35 Dread). Each upgrade can be purchased once per match; spendable Dread decreases, but lifetime Dread earned still counts toward ability unlocks. Press 4 or 5 (or click a row) to buy Stronger Influence Flow or Deeper Reserves; these have three and two levels respectively. Stronger Influence Flow increases Influence regeneration, while Deeper Reserves increases the Influence cap. Noise traces and Echo marks are not live player markers. Peer-to-peer connections use PeerJS Cloud for signaling and may be blocked by some school, mobile, or corporate networks.

## Controls

- WASD / arrow keys: move.
- Shift: sneak.
- C: sprint (hold). Sprinting leaves short dust puffs and uses a punchier, varied footstep.
- V: toggle the quiet mansion ambience.
- Mouse: aim flashlight.
- F: flashlight on/off (Explorer).
- E: pick up an item or return it to the van.
- G: drop the item you are carrying.
- B: buy the gate key at the van.
- M: map (Explorer).
- H: hold to bandage (30 HP over 2.5 seconds).
- J: use medkit (60 HP).
- R: hold near a downed teammate to revive (medkit required).
- 1 / 2: buy bandage / medkit at the van.
- Space: Echo Pulse (Entity).
- Q: Summon Wisp (Entity; 80 Dread unlock, 40 Influence).
- F: Haunted Furniture (Entity; 60 Dread unlock, 30 Influence, 25-second cooldown).
- U: open/close the Entity upgrade shop; 1 / 2 / 3 buy its three once-per-match Dread sidegrades; 4 / 5 buy Stronger Influence Flow / Deeper Reserves.
- B: Barricade a nearby open passage (Entity; 60 Dread unlock, 20 Influence, 25-second cooldown).
- R: Rearrange two unoccupied rooms (Entity; 200 Dread unlock, 60 Influence, 90-second cooldown).
- S in the host lobby: edit the mansion seed; type digits and press Enter to save.
- R: restart after the round ends.

## Assets

The included Kenney Roguelike Indoors, Roguelike Characters, RPG Audio, Particle Pack, and Generic Items assets are CC0. Asset sources and licence notes are kept beside the assets in public/assets/kenney. Original relic icons, ground auras and sprint dust are in [public/assets/effects](./public/assets/effects); small synthesized audio cues and a quiet ambient drone are generated in [src/client/audio/gameAudio.ts](./src/client/audio/gameAudio.ts). See [the CC0 asset shortlist and polish gap audit](./docs/ASSET_RESEARCH.md) for optional third-party CC0 packs.

## Deployment

The Vite build is configured for the /Cursed_Mansion/ GitHub Pages base path. The deployment workflow builds the app and then deploys its dist directory with GitHub Pages.

### One-time GitHub Pages setup

1. Open Settings → Pages for this repository.
2. Under Build and deployment, set Source to GitHub Actions.
3. Save, then open Actions and rerun the **Deploy The Mansion to GitHub Pages** workflow (or push another commit to main).

The workflow now runs actions/configure-pages before building, so missing Pages configuration is detected early. That action reads the existing Pages setup; it cannot create a Pages site using the default GITHUB_TOKEN.

**Repository plan requirement:** GitHub Free supports Pages only when the repository is public. GitHub Pro, Team, and Enterprise support Pages from private repositories. Making this repository public is not required on an eligible paid plan. Do not change visibility merely to fix the workflow unless you are comfortable publishing the source code.

**Site visibility:** a GitHub Pages site published from a private repository is still public on the internet by default (private Pages publishing requires GitHub Enterprise Cloud). The game itself is intended to be public to anyone with its link.


### Procedural mansion seeds

Online hosts can change the numeric floor seed in the lobby with **S**, enter digits, then press **Enter** to save it. Guests receive the host's seed automatically and generate the same mansion. Different seeds change the door network and room types while retaining the two relic locations and a solvable route through the mansion.

The Entity can also use **B** to barricade an open passage near recent Explorer noise after earning 60 Dread. It costs 20 Influence, has a 25-second cooldown, and blocks an unoccupied doorway for 12 seconds.

The Entity's **R — Rearrange Rooms** ability unlocks at 200 lifetime Dread, costs 60 Influence, and has a 90-second cooldown. The host swaps two rooms that contain no Explorers; their room styling and uncollected loot move with them. Affected rooms show **?** on the Explorer map until someone re-enters.

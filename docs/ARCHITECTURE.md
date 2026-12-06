# Architecture

## Planned stack

- Vite + TypeScript.
- Phaser 3 for top-down 2D rendering, input, cameras, audio, and Arcade Physics.
- PeerJS/WebRTC for peer-to-peer multiplayer.
- GitHub Pages for static hosting.

Vite's base path is /Cursed_Mansion/ because the Pages project URL includes the repository name.

## Folder layout

- src/game/: shared simulation rules, movement, health, noise, items, abilities, and win checks.
- src/net/: PeerJS room creation, connections, message schema, authority, and role-filtered snapshots.
- src/client/: Phaser scenes and role-specific UI.
- src/data/: room layouts and balance/configuration data.
- public/assets/: art and audio.
- docs/: design, architecture, and working rules.

The current code uses src/client/scenes for the menu and Explorer prototype, with balance and loot definitions in src/data/gameData.ts. Simulation and networking modules are intentionally next steps; avoid putting netcode directly in scenes when they are added.

## Authority and privacy model for online play

The host browser will run the authoritative simulation. Remote clients send inputs; the host sends snapshots at approximately 15–20 Hz. Do not broadcast a single unrestricted world state.

Explorer snapshots may contain their own team information, discovered map data, and visible threats. Entity snapshots may contain the mansion layout, red noise dots, and temporary spotted positions. Entity snapshots must not contain live Explorer coordinates or hidden player state. The host should construct the snapshot for each role separately.

## Planned message types

- join: requested role and protocol version.
- welcome: assigned player ID, role, and match settings.
- input: movement keys and requested action.
- snapshot: role-filtered state, timestamp, and sequence number.
- ability: Entity ability request.
- purchase: Explorer purchase request.
- revive: revive target and progress.
- game-over: result and final score.

Validate all client requests on the host. A client must never authoritatively set money, health, Dread, Influence, item ownership, or win state.

## Hosting

The intended public game URL is https://dainisssyt.github.io/Cursed_Mansion/. GitHub Pages on a free personal account requires the repository to be public; this repository is currently private, so the deployment workflow can be prepared but the site will not become publicly available until repository visibility or hosting is changed. Do not change repository visibility automatically.

Peer-to-peer calls may fail on restricted school, mobile, or corporate networks. Keep simulation code independent from PeerJS so a TURN relay or alternate host can be added later.

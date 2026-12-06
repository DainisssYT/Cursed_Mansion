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

The current code uses src/client/scenes for the menu, online lobby, and Explorer prototype, with balance and loot definitions in src/data/gameData.ts. Keep simulation rules in src/game and PeerJS protocol/connection code in src/net; scenes should only translate input, render snapshots, and display status.

## Networking foundation

The networking layer is split into two parts: `src/net/protocol.js` contains engine-independent room-code, message-validation, seat-assignment, and role-filtering rules; `src/net/peerRoom.js` adapts those rules to PeerJS data connections without depending on Phaser. PeerJS 1.5.5 uses its public PeerServer Cloud for signaling by default; it brokers WebRTC connections, while the host browser remains the game authority.

Clients send input requests only (movement/action keys and a sequence number). The host must associate each connection with a host-assigned player ID, validate every message, simulate movement and actions, and never trust client-supplied position, health, inventory, money, or progression values.

`createRoleFilteredSnapshot` constructs snapshots separately for each viewer role. Explorer snapshots can contain teammate positions and Explorer information. Entity snapshots contain the mansion outline, noise dots, temporary spotted positions, and Entity resources; they intentionally have no `players`, `loot`, or discovered-room fields. Keep this allowlist approach when adding fields.

The room manager and Phaser lobby now create and join four-letter rooms. The first online slice starts when another Explorer joins: the host simulates remote Explorer movement and wall collision from sequenced input-only messages, then sends role-filtered snapshots at 15 Hz. Clients interpolate those snapshots rather than deciding their own position. Remote walking and sprinting also create host-owned noise events at the same strengths and cadence as local movement. Up to three Explorer seats are supported.

This is not yet a complete networked match. Pickup/drop, loot ownership, selling, purchases, timer/game-over authority, health, revives, Entity abilities, reconnect handling, and live ping/latency display still need to be moved onto the host simulation. Interactions are intentionally host-only in this movement milestone. Test the live connection with two browser tabs or devices before considering the networking milestone complete.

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

The intended public game URL is https://dainisssyt.github.io/Cursed_Mansion/. Vite is configured with the required /Cursed_Mansion/ base path.

The Pages workflow first runs actions/configure-pages@v5 with the workflow token's pages:read permission. This verifies that a Pages site already exists and is configured for a custom GitHub Actions workflow. The action does not create an unconfigured Pages site; this is a one-time repository setting:

1. Open repository Settings → Pages.
2. Set Build and deployment → Source to GitHub Actions.
3. Save, then rerun the deployment workflow.

GitHub Free supports Pages only for public repositories. GitHub Pro, Team, and Enterprise support Pages from private repositories. A Pages site is public on the internet by default even if its source repository is private; private Pages publishing requires GitHub Enterprise Cloud. The repository's visibility must not be changed without explicit approval.

Peer-to-peer calls may fail on restricted school, mobile, or corporate networks. Keep simulation code independent from PeerJS so a TURN relay or alternate host can be added later.

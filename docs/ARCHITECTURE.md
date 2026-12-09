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

The networking layer is split into two parts: `src/net/protocol.js` contains engine-independent room-code, message-validation, seat-assignment, host role-assignment, and role-filtering rules; `src/net/peerRoom.js` adapts those rules to PeerJS data connections without depending on Phaser. Join messages never include a requested role. New guests enter a pending seat, and the host assigns one connected guest as Entity while the other guests become Explorers. The host must remain an Explorer because its browser owns the authoritative world simulation; the Entity is therefore a separate guest client. PeerJS 1.5.5 uses its public PeerServer Cloud for signaling by default; it brokers WebRTC connections, while the host browser remains the game authority.

Clients send input requests only (movement/action keys and a sequence number). The host must associate each connection with a host-assigned player ID, validate every message, simulate movement and actions, and never trust client-supplied position, health, inventory, money, or progression values.

`createRoleFilteredSnapshot` constructs snapshots separately for each viewer role. Explorer snapshots can contain teammate positions and Explorer information. Entity snapshots contain the mansion outline, noise dots, temporary spotted positions, Entity resources, and a generic match-ended flag; they intentionally have no `players`, `loot`, economy, gate, discovered-room, or win/loss-detail fields. Keep this allowlist approach when adding fields.

The room manager and Phaser lobby create and join four-letter rooms. A room has up to three Explorer seats and one Entity seat. The host simulates Explorer movement and wall collision from sequenced input-only messages, then sends role-filtered snapshots at 15 Hz. Clients interpolate those snapshots rather than deciding their own position. Remote walking and sprinting also create host-owned noise events at the same strengths and cadence as local movement. Walking creates a red noise trace every 650 ms; sprinting immediately increases that to every 350 ms, and continuous non-sneaking movement reaches the same 350 ms cadence after 15 seconds. Sneaking remains silent. Entity input is handled separately and never creates an Explorer movement sprite. The host also adds each room entered by its local Explorer or any simulated guest Explorer to one shared `discoveredRooms` set. Explorer snapshots carry that set, and guest clients render it rather than publishing local discoveries. The Entity snapshot intentionally omits the team map.

The host now validates guest pickup/drop/deposit/purchase requests at each guest's host-simulated position. Item state includes a carrier ID; only that carrier can drop or secure the item. The shared Explorer snapshot includes loot ownership, reveal state, team money, gate status, secured-relic count, and the host's final win/loss result. Disconnected Explorers drop any carried item at their last host-known position. Guest clients interpolate player snapshots and render shared carried items. The Entity snapshot intentionally omits player positions, item state, wallet, gate state, discovered rooms, and the round's outcome; it carries only a generic `gameEnded` flag.

The Explorer HUD is a screen-space panel with visible HP and stamina bars, time, money, relic count, carried item, medical inventory, downed countdown and room code/player count. It repositions on resize and stays independent of the zoomed world camera. Health/life-state snapshots include HP, alive/downed/respawning state, downed/respawn/protection/stun timers, and personal bandage/medkit inventory; these fields are Explorer-only and are not present in the Entity snapshot.

The host owns the life-state simulation. At 0 HP the Explorer is downed for 40 seconds and can crawl. Holding R while stationary and within 72 pixels with line of sight channels a medkit revive for 4 seconds; completion restores 40 HP and 3 seconds of damage protection. Bleed-out transitions to a 20-second respawn delay and then respawns at the van with 50 HP. Bandage use requires a stationary 2.5-second channel within range and heals 30 HP; medkits heal 60 HP or are consumed by a completed revive. The van restores 5 HP per second to living Explorers. Medical channels are host-progressed and cancel if released, interrupted by movement/stun, out of range, line of sight is blocked, target state changes, or required inventory disappears.

`src/client/scenes/EntityScene.ts` renders the full room layout and room furniture without player sprites. It consumes only the Entity allowlist: room/door layout, furniture, noise dots, temporary Echo Pulse spots, the Entity's own active spirits/haunted-furniture telegraphs, timer, and Entity resources. It does not read player coordinates, loot, wallet, gate state, discovered rooms, or individual Explorer status. Influence starts at 30, regenerates at 2 per second, and is capped at 100; Dread increases by one every 5 seconds, with additional host-owned gains when Explorers are hit or downed. The host tracks spendable Dread separately from lifetime Dread earned: purchases spend the former, while Wisp/Furniture unlock thresholds use the latter. Echo Pulse costs 30 Influence and marks the loudest currently active noise trace for 3 seconds.

The first creature is a host-authoritative Wisp. It unlocks at 80 lifetime Dread, costs 40 Influence to summon, has a 45-second summon cooldown and lasts 25 seconds. It moves toward the nearest active noise at 90 speed, uses wall-aware sliding movement, and deals 25 damage plus a 3-second stun on touch, with a 3-second per-Explorer hit cooldown. Revive protection blocks both Wisp damage and stun. Explorer snapshots receive their visible threat markers. The Entity receives the positions of its own deployed Wisp and haunted-furniture attack lane through a separate allowlisted `entityThreats` field, plus cooldown/resource data, but never Explorer positions.

Haunted Furniture is an opening line-based threat, available from match start and costing 30 Influence, and has a 25-second cooldown. The host selects the room-centre table nearest the loudest active noise and calculates a cardinal lane toward that noise. Explorer snapshots carry a temporary warning/charge marker, while Entity snapshots carry the same lane only as the Entity's own active attack marker. Neither snapshot exposes hidden target identity or Explorer position. The warning lasts 1.2 seconds, then the furniture charges along a 240-pixel lane at 420 pixels per second. It deals 30 damage and 56 pixels of knockback once per Explorer per charge, only when the target is inside the current swept lane and the lane/knockback path is not blocked by a wall. The Entity receives only the ability cooldown/resource value, not hidden target data.

Additional active abilities, traps, creature types, between-match sidegrades, reconnect handling, and latency display remain future work. The three current Entity upgrades are match-only and host-authoritative: Lingering Echo (30 Dread, 1.5× noise lifetime), Wisp Haste (40 Dread, +30 Wisp speed), and Haunt Reach (35 Dread, +80 furniture charge length). Each can be purchased once per match. The Entity receives the resulting balance/ownership flags in its allowlisted resource snapshot, never any Explorer coordinates or target identity. The Entity receives only a generic `gameEnded` flag to end its view when the host ends the round. Test the live connection with two browser tabs or devices before considering multiplayer ready.

## Authority and privacy model for online play

The host browser will run the authoritative simulation. Remote clients send inputs; the host sends snapshots at approximately 15–20 Hz. Do not broadcast a single unrestricted world state.

Explorer snapshots may contain their own team information, discovered map data, and visible threats. Entity snapshots may contain the mansion layout, red noise dots, and temporary spotted positions. Entity snapshots must not contain live Explorer coordinates or hidden player state. The host should construct the snapshot for each role separately.

## Planned message types

- join: requested role and protocol version.
- welcome: assigned player ID, role, and match settings.
- input: Explorer movement/action keys or a role-specific Entity ability request.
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


## Match-only Entity passive upgrades

The host stores Entity passive levels in the match-scoped `EntityProgressionState`: Stronger Influence Flow (three levels) and Deeper Reserves (two levels). Their cost arrays and per-level effects are defined in `src/data/gameData.ts`. The Entity client sends only rising-edge purchase requests (`buyInfluenceFlow`, `buyDeeperReserves`); the host validates current Dread, level cap, and round state before changing progression. The host alone applies the increased Influence regeneration and cap. The Entity snapshot allowlist contains only `influenceFlowLevel` and `deeperReservesLevel` alongside the resulting Influence value/cap, and includes the Entity's own Wisp/haunted-furniture markers; Explorer snapshots never include Entity progression or owned-threat markers. Restarting a match creates a fresh progression state, so no passive level persists between matches.


## Procedural layout and seed synchronization

The optional seeded floor generator lives in `src/game/worldLayout.js`. It keeps the existing fixed-size room grid and creates a deterministic connected graph with closed doors, optional loops, two-exit corridors, three-exit T-junctions and a locked room. The pure `getRoomPassageGeometry` helper calculates each corridor's floor arms and collision boundaries; the 100-seed regression sweep verifies the T-junction walls leave all three arms open. The online host chooses one uint32 seed in the lobby; `PeerRoom` carries that seed in the welcome handshake so every browser generates the same layout locally. The host remains authoritative for door-state changes and includes the current door list in role-filtered snapshots.

The common snapshot may describe room and door layout, but the Entity snapshot must continue to exclude Explorer positions, loot, inventory, health and other Explorer-only data. Barricade and room-swap abilities remain host-authoritative and must never weaken that privacy boundary. See [UNPLANNED_FEATURES.md](./UNPLANNED_FEATURES.md) for the owner-requested extension that is outside Development Plan v2.


## Host-authoritative room rearrangement

The Entity's plan-aligned Rearrange Rooms action is requested as an edge-triggered input. The host alone selects a far-apart pair of currently unoccupied rooms with matching exit counts, swaps their room templates and uncollected loot, updates the locked-room door set, clears their shared discovery state, and broadcasts the new room/door snapshot. Doorway geometry stays attached to its grid cell to preserve the connected graph. Explorer coordinates are used only by the host occupancy check and are never included in Entity snapshots.

# The Mansion — Game Design

## Core concept

The Mansion is a top-down 2D asymmetrical multiplayer horror game. One player is the Entity; two or three players are Explorers. Explorers search a mansion, sell ordinary valuables to fund access to deeper wings, and secure every relic before time expires. The Entity controls the mansion's threats and tries to waste time, mislead the team, and down Explorers.

The Entity has an overhead view of the layout, but not perfect vision of the Explorers. It normally sees red noise dots rather than player positions. A noise maker can create a dot that is indistinguishable from a player's noise until the Entity unlocks a detection ability.

## MVP rules

- One floor with about 12 rooms across 2–3 wings, plus the van outside.
- Explorers have 100 HP, can be downed, and can be revived by teammates.
- Sneaking is quiet and slow; walking is faintly audible; sprinting is loud and spends stamina.
- Valuables can be sold at the van. Relics cannot be sold and must be carried back to the van.
- Money buys tools and access, including a key for the iron gate.
- The Entity sees noise dots, has Influence for active abilities, and earns Dread to unlock in-match abilities and passive upgrades.
- Power upgrades reset every match. Between-match unlocks are sidegrades, not permanent power increases.

## Current prototype slice

The current single-player Explorer training run uses a 12-room, 4×3 floor plan. Nine rooms form the front wing and three rooms make up the gated sealed wing. The run includes top-down movement, sneak/walk/sprint speeds, stamina, a pointer-aimed flashlight with wall-clipped visibility, fog, room discovery, collectible valuables, a van drop-off, a purchasable gate key, two relics and a round timer. The minimap follows the same data-driven room grid. In online matches, entering a room with any Explorer adds it to the shared team map for every Explorer.

The experimental multiplayer slice adds four-letter PeerJS rooms for up to three Explorers and one Entity. All guests join through one Join Lobby option without choosing a role. They wait in pending seats until the host assigns one guest as Entity; all remaining guests become Explorers. Every guest must press Ready, and only the host can start the match. If the host tries to start without assigning an Entity, the host must confirm before one connected guest is selected randomly. The host remains an Explorer because its browser owns the authoritative world simulation. The host owns Explorer movement, wall collisions, item pickup/drop/ownership, van deposits and sales, gate-key purchases, team money, noise events, health, downing, revives, and round completion. At 0 HP, an Explorer becomes downed for 40 seconds and crawls slowly. A teammate consumes a medkit and channels for 4 seconds to revive them at 40 HP with 3 seconds of protection. Bleed-out starts a 20-second respawn delay and then returns the Explorer to the van at 50 HP. Bandages cost $30 and heal 30 HP over a 2.5-second channel; medkits cost $90 and heal 60 HP or can be used to revive. The van restores 5 HP per second to living Explorers.

The Entity gets a separate overhead scene showing the generated room layout, doors, room furniture, red noise traces, Echo marks, and its own active spirits/haunted-furniture telegraphs; it never receives live Explorer coordinates, loot, or individual health. Influence starts at 30, regenerates at 2 per second, and is capped at 100. Dread increases by one every 5 seconds and gains additional amounts when Explorers are hit or downed. Spendable Dread can be used for one-time, match-only sidegrades, while lifetime Dread earned keeps ability unlocks active after purchases. Lingering Echo costs 30 Dread and extends noise lifetime by 50%; Wisp Haste costs 40 Dread and adds 30 speed to the Wisp; Haunt Reach costs 35 Dread and adds 80 pixels to a furniture charge. Echo Pulse costs 30 Influence and briefly marks the loudest active noise trace. The first creature is the Wisp: it unlocks at 80 Dread, costs 40 Influence to summon, has a 45-second cooldown, lasts 25 seconds, moves at 90 speed toward the nearest active noise, slides along walls, and deals 25 damage plus a 3-second stun on touch, with a per-Explorer contact cooldown. Haunted Furniture is available from match start and costs 30 Influence, and has a 25-second cooldown. It selects a room-centre table near a noise trace, warns with a lane for 1.2 seconds, then charges 240 pixels at 420 pixels per second for 30 damage and 56 pixels of knockback. Walls block both the lane hit and knockback. The Explorer HUD displays HP and stamina in a screen-anchored panel, plus medical inventory and downed/respawn time.

## Controls

- WASD or arrow keys: move.
- Hold Shift: sneak quietly.
- Hold C: sprint while stamina remains.
- Aim with the mouse: point the flashlight.
- F: toggle flashlight.
- E: pick up an object, or return the carried object at the van.
- G: drop the carried object at the Explorer's current position.
- Space / click Echo Pulse: Entity ability; costs 30 Influence and briefly marks the loudest active noise trace.
- Q / click Summon Wisp: Entity ability; unlocks at 80 Dread and costs 40 Influence.
- F / click Haunted Furniture: Entity ability; available from match start and costs 30 Influence.
- B / click Barricade: Entity ability; available from match start and costs 20 Influence.
- B / click Barricade: Entity ability; available from match start and costs 20 Influence.
- U: open/close the Dread upgrade panel; 1 / 2 / 3 buy each one-time match sidegrade; 4 / 5 buy Stronger Influence Flow / Deeper Reserves.
- B: buy the sealed-wing key while standing at the van.
- M: toggle the explored-room map.
- R: restart after the round ends.

## Sight and fog

- Explorers have only a small ambient sight radius around themselves. A dense CanvasTexture fog layer obscures the rest of the mansion on both WebGL and Canvas renderers.
- A flashlight cuts a directional cone through the fog, not the whole room. Valuables and relics stay hidden until an Explorer gets close or a flashlight illuminates them.
- Once illuminated, an item remains visible only while it is in the current beam or the Explorer's small local sight radius; discovery never creates a map-wide outline.
- The Entity must also use limited, role-specific vision when its playable scene is introduced. Its normal information remains noise events and temporary spots, not live Explorer positions or an omniscient view.

## Design guardrails

- Keep the camera and all gameplay fully top-down 2D.
- The Entity must not receive perfect Explorer positions. Its normal information is noise events and temporary spots only.
- Keep the simulation separate from rendering and make role-filtered network snapshots explicit.
- Put balance values, prices, speeds, and cooldowns in data files.
- Keep the first playable scope small. The 12-room floor plan, host-authoritative Explorer co-op, role-filtered Entity view, health/downing/revive loop, noise-following Wisp, first haunted-furniture attack, and first match-only Dread upgrades are in place. Additional threats and progression sidegrades remain separate milestones.
- Keep room dimensions, grid sizes, prices, speeds, and cooldowns data-driven. Regression tests should cover room indexing, wall occlusion, and readable text layout.


## Entity passive upgrades

Stronger Influence Flow costs 50 / 90 / 140 Dread and adds +1 Influence per second per level (3 levels). Deeper Reserves costs 60 / 110 Dread and adds +25 to the Influence cap per level (2 levels). These are match-only host-owned purchases; levels and resulting Influence stats are sent only in the Entity role-filtered snapshot. They reset when a new match starts.


## Seeded mansion layouts (owner-requested extension)

Each expedition may use a deterministic generated layout. The 12 existing room cells remain fixed-size for compatibility, but a host-selected seed changes their connections, room types and closed-door arrangement. Each new host lobby rolls a fresh uint32 seed unless the host overrides it with S, digits, and Enter. Corridors have exactly two graph exits; T-junctions have exactly three. Room types include normal rooms, corridors, T-junctions and locked rooms. Explorers open ordinary doors with E; the existing gate key unlocks the sealed wing and locked-room door. The connected room graph must preserve a complete route to both relic rooms after these locks are handled. This is an addition to, not a change to, Development Plan v2. Details and follow-up work are tracked in [UNPLANNED_FEATURES.md](./UNPLANNED_FEATURES.md).


## Entity room rearrangement

The post-MVP **Rearrange Rooms** ability is available after 200 lifetime Dread. It costs 60 Influence and has a 90-second cooldown. The host swaps two rooms only when neither contains an Explorer and both grid cells have the same number of exits, preserving the physical shape of corridors and T-junctions. Room identity, room-specific visual template, and world-state loot move to the other cell; the door graph remains attached to the grid cells so that all passages stay orthogonal and the generated floor remains connected. Door lock state is recalculated for the moved locked room. The two affected rooms are marked with question marks on the Explorer map until any Explorer enters them again.

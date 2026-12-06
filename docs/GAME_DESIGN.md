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

The current single-player Explorer training run uses a 12-room, 4×3 floor plan. Nine rooms form the front wing and three rooms make up the gated sealed wing. The run includes top-down movement, sneak/walk/sprint speeds, stamina, a pointer-aimed flashlight with wall-clipped visibility, fog, room discovery, collectible valuables, a van drop-off, a purchasable gate key, two relics and a round timer. The minimap follows the same data-driven room grid.

The experimental multiplayer slice adds four-letter PeerJS rooms for up to three Explorers and one Entity. The host owns Explorer movement, wall collisions, item pickup/drop/ownership, van deposits and sales, gate-key purchases, team money, noise events, and round completion. All Explorers receive the shared loot and economy state. The Entity joins using the separate main-menu role option and gets an overhead scene with the room layout, temporary noise traces, an Influence resource, and a Dread counter—never live Explorer coordinates or hidden loot state. Its first ability, Echo Pulse, costs 30 Influence and briefly marks the loudest active noise trace. Influence regenerates at 2 per second; Dread increases by one every 30 seconds. The Explorer HUD shows HP and stamina in a screen-anchored panel; HP remains full until damage/downing is implemented. Revives, the Entity's full ability/upgrade tree, and creatures remain later milestones.

## Controls

- WASD or arrow keys: move.
- Hold Shift: sneak quietly.
- Hold C: sprint while stamina remains.
- Aim with the mouse: point the flashlight.
- F: toggle flashlight.
- E: pick up an object, or return the carried object at the van.
- G: drop the carried object at the Explorer's current position.
- Space / click Echo Pulse: Entity ability; costs 30 Influence and briefly marks the loudest active noise trace.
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
- Keep the first playable scope small. The 12-room floor plan is now in place; add multiplayer, role-specific vision, downing/reviving, and Entity progression as separate tested milestones.
- Keep room dimensions, grid sizes, prices, speeds, and cooldowns data-driven. Regression tests should cover room indexing, wall occlusion, and readable text layout.

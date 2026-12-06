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

The first implementation is a single-player Explorer training run on a compact six-room floor plan. It currently has top-down movement, sneak/walk/sprint speeds, sprint stamina, a pointer-aimed flashlight, room discovery and a small team-map display, collectible valuables, a van drop-off, a purchasable gate key, two relics and a round timer. Supplied Kenney spritesheet and audio assets are loaded.

This is deliberately an early playable slice, not yet the complete multiplayer MVP. Health/downing, the playable Entity role, PeerJS networking, Entity Dread/Influence, creatures, and the full 12-room layout are subsequent milestones.

## Controls

- WASD or arrow keys: move.
- Hold Shift: sneak quietly.
- Hold C: sprint while stamina remains.
- Aim with the mouse: point the flashlight.
- F: toggle flashlight.
- E: pick up an object, or return the carried object at the van.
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
- Keep the first playable scope small. Add extra rooms, abilities, creatures, rearranging, and unlock collections only after the core loop works.

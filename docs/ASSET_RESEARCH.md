# Zero-budget CC0 asset shortlist and polish audit

**Reviewed:** 2026-12-09  
**Target:** The Mansion / Cursed_Mansion (Phaser 3, top-down 2D pixel-art horror)  
**Budget:** $0.00. This list contains assets whose source pages explicitly identify them as CC0/public domain and whose free download path does not require payment.

This is a research shortlist, not a claim that the external packs have already been imported into the game. Preview the actual files at game scale before selecting them. Keep the original pack readme and licence file alongside any imported assets.

## Highest-priority picks

| Need | Asset / source | Verified licence and cost | Why it fits / how to use it |
|---|---|---|---|
| **Relic aura (first choice)** | [Free Pixel Loops: Fire, Smoke & Auras](https://cs5475.itch.io/free-pixel-loops) | CC0; free download; itch.io offers a $0.00 “No thanks” download. ZIP is 167 kB. | 20 looping effects, including seven ground auras: arcane (32/48/64 px), gold, green, frost and fire. The ground-ring-with-rising-motes look is directly suited to relics. Try **violet/arcane or frost** for the Cursed Mirror and **gold/arcane** for the Chapel Reliquary. These are frame-based transparent PNG sprite sheets with JSON metadata; the pack also provides Godot files, but the PNG sheets can be animated in Phaser. |
| **Sprint particles (first choice)** | [Dust & Debris Particles Pack](https://bobkingg.itch.io/dust-debris-particles) | CC0; free download; itch.io offers a $0.00 “No thanks” download. ZIP is 20 kB. | 32 transparent PNGs: eight footstep dust puffs, eight landing poofs, eight rubble chunks and eight sand gusts. Use the small soft dust puffs for movement feedback; reserve heavier debris for impacts. |
| **Horror ambience + footsteps (first choice)** | [Lo-Fi Horror SFX – 70 sounds](https://the2000demon.itch.io/lofi-horror-sfx) | CC0; page says free and no credit required. OGG archive is 5.5 MB. | 70 sounds synthesised from scratch: 20 footsteps (wood, concrete, gravel, paper and metal; four variations each), eight seamless ambience loops, 10 stingers, doors/objects, creature/presence sounds and UI sounds. This is a much more useful next audio step than merely raising the volume of the existing two generic footsteps. |
| **Relic/item sprites (best pixel-size match)** | [16×16 RPG Items (DB32)](https://opengameart.org/content/16x16-rpg-items-db32) | CC0; ZIP is 71.2 kB. | Explicitly 16×16 pixel items using the DawnBringer32 palette. Includes books/tomes, gems, crystals, treasure and other fantasy items. This is the best first pack to compare against the project's existing 16×16 Kenney sheets. |
| **Gothic relic sprites (thematic alternative)** | [Dark Fantasy item sprites](https://opengameart.org/content/dark-fantasy-item-sprites) | CC0; PNG is 27.1 kB. | Gothic/fantasy inventory art includes spellbooks, grimoires, scrolls, chalices, ankh symbols, crystals and jewels. The author notes this is older work and may need tweaking, so compare it at native size before adopting it. A chalice/ankh-like silhouette could make the Chapel Reliquary read as a relic rather than generic loot. |
| **Crystal accents / alternative relic icons** | [CC0 Gem Icons](https://opengameart.org/content/cc0-gem-icons) | CC0. | A collection of gem icons with 16×16, 24×24 and 32×32 source sets represented. Useful for crystal details or a distinct cursed gem; inspect original-size files because some preview images have been rescaled. |

## Other already-available CC0 material

- The repository already contains part of Kenney's [Particle Pack](https://kenney.nl/assets/particle-pack): `circle_01.png`, `magic_01.png`, `smoke_07.png` and `spark_01.png`. These can supplement the aura/dust work without adding another dependency. The full Kenney asset catalogue is CC0; attribution is not required ([Kenney licence FAQ](https://kenney.nl/support)).
- The repo already contains Kenney RPG Audio excerpts (two footsteps, door open/close, coin handling and book open) plus the Generic Items atlas. Treat the new horror pack as a curated expansion, not a reason to discard the current working sounds.
- Kenney's [Impact Sounds](https://kenney.nl/assets/impact-sounds), [UI Audio](https://kenney.nl/assets/ui-audio) and [Interface Sounds](https://kenney.nl/assets/interface-sounds) are additional CC0 options if a particular impact/menu cue is still missing after auditioning the 70-sound horror pack.

## Specific recommendations for The Mansion

### 1. Make the two relics unmistakable

There is a concrete issue in `src/data/gameData.ts`: both `mirror` (Cursed Mirror) and `chapel-relic` (Chapel Reliquary) currently use the exact same `genericItem_color_016.png` icon. They are the two win-condition objects, so this is a high-value art fix.

Recommended visual identities:

- **Cursed Mirror:** a small, clearly framed mirror silhouette with dark/violet glass or a cold reflective centre. If the selected CC0 pack does not contain a mirror, compose one from a suitable CC0 frame/object plus a crystal or reflective centre; do not label a random gem as a mirror.
- **Chapel Reliquary:** a distinct gold/ivory reliquary, chalice, shrine-box or sacred-symbol silhouette. The Dark Fantasy item pack has chalice/ankh/grimoire-style shapes that can be tested for this role.
- Keep sellable valuables visually ordinary. Relics should have a unique silhouette and restrained aura, not merely a brighter version of a common item.

### 2. Add a relic aura without breaking fog or hidden-information rules

Use the **32 px** aura loops first; they are the closest match to the repository's existing 16 px tile/sprite scale. Try 48 px only if the effect is too small after testing.

- Render the aura below the relic sprite, with a low-contrast ring and sparse rising motes. Avoid a large opaque glow that obscures the item.
- Give the two relics different palettes (violet/frost vs gold/arcane), but keep both recognisably part of one visual language.
- Tie aura visibility to the same local discovery/light-reveal state as the relic sprite. **Do not let the aura show through fog or reveal undiscovered relic rooms.**
- Keep this as presentation only: it should not add network state, detection information for the Entity, gameplay range, or collision.
- When the relic is carried, keep the aura attached to the carried item rather than leaving a ring at its old world position.

### 3. Give sprinting its own movement feedback

The current movement data already has a sprint step interval (`BALANCE.audio.sprintStepMs = 190`), but the scene uses the same two generic footstep samples for walking and sprinting, only increasing sprint volume. There is no dedicated sprint-dust effect in the current scene.

- Use the Dust & Debris pack's small footstep puffs on a **stride timer**, not every frame. Start by reusing the sprint cadence already defined in balance data, with a little random variation to avoid mechanical repetition.
- Spawn low behind the Explorer's feet, offset opposite their movement direction; use short lifetime and low opacity so it reads as quick foot friction rather than a cloud.
- Emit only while the character is actually moving and sprinting. Do not emit while stationary, stunned, downed, blocked against a wall, or sneaking. Keep walking mostly clean.
- Apply the same visual rule to remote Explorers only when their received movement state says they are sprinting. The effect is cosmetic; never use it to create noise events or gameplay state.

### 4. Upgrade the soundscape selectively

The 5.5 MB OGG archive is small enough to be considered for this project, but do not load all 70 sounds just because they are available.

Suggested first set:
- Wooden floor footsteps for ordinary mansion rooms; use metal steps for gates/metal areas and gravel for any outdoor/rough area. Randomise the four variations for each surface.
- One quiet ambience loop per broad context (mansion interior, low tension, van/outside). Avoid layering several full-volume loops.
- A soft, distinct relic discovery/pickup cue; a restrained low stinger when a relic is secured; a short creature-presence sound for Wisp warnings.
- Use short UI sounds for menu confirmation/back only after volume levels are balanced.

Keep sound volume settings separate for SFX and ambience, and make sure ambience can be disabled. Preload only selected files or load the chosen subset lazily; avoid adding unused audio to the production bundle.

## Fit with the existing code

- The project uses Phaser 3 and the current loot atlas is loaded in `ExploreScene.preload()`; loot icon selection is data-driven through the `icon` field in `src/data/gameData.ts`. That makes replacing the two relic images a focused asset/data change.
- The player already has explicit sneak/walk/sprint speeds and a sprint interval in `BALANCE`. Use existing timing/config rather than a per-frame particle loop.
- The existing Kenney particle textures are under `public/assets/kenney/demo-extras/particles/`, with their CC0 notice in the same folder. Keep imported packs in separate source-named directories and preserve their original README/licence files.
- Keep all new visuals client-side. Preserve the existing host-authoritative simulation and role-filtered snapshot boundary; especially, no relic aura or sprite information should be sent to the Entity.

## Development Plan v2 gap audit

The main direction is now a playable 12-room co-op prototype, so the next substantial milestone in the original plan is **Milestone 8: Polish**.

A couple of important post-v2 changes are already present and are tracked separately in `docs/UNPLANNED_FEATURES.md`: deterministic seeded room layouts are an owner-requested extension not specified by v2, while **Rearrange Rooms** is the plan's post-MVP Entity ability and is now implemented. The newer Barricade ability is also implemented. These should not be counted as missing v2 milestones. The separate note also lists future room templates, hazards and a layout validator as follow-on work.

| Plan milestone / feature | Current repository evidence | Remaining work |
|---|---|---|
| **0–2: setup, solo Explorer, networking** | Vite/Phaser project, Pages workflows, movement/flashlight/fog, lobby and PeerJS host-authoritative multiplayer are present. | Continue real-device/network testing; PeerJS can still fail on restrictive networks. |
| **3–6: economy, Entity view, danger/health, exploration/relic objective** | Valuables, van/gate, relic collection, stamina, health/downing/revive, shared map, Entity overhead view, noise traces, Wisp and haunted furniture are present in current docs/README. | The original plan's additional floors, puzzles, broader room/relic variety and some original abilities/threats are not all represented in the current prototype. Decide which have been superseded versus still desired. |
| **7: Dread and upgrades** | Dread, Influence, match-only sidegrades/passives and several Entity abilities are described as implemented. | Playtest and tune progression; some of the original plan's ability roster differs from the current implemented roster. |
| **8: polish** | Some Kenney art/audio, custom menu/lobby/HUD, flashlight/fog, and drawn Wisp/furniture telegraphs already exist. | **Not complete:** coherent room/item art, unique relic sprites, relic aura, sprint dust, surface-specific footsteps, ambience/music, richer ability/audio feedback, clear first-run tutorial hints, menu polish, more rooms/abilities. The shortlist above targets the relic, sprint and sound gaps first. |
| **9: unlocks and balance** | Current progression described in the README is match-only and resets each match. | The plan's between-match Mansion Notes and saved unlock collection/sidegrade pool are not in the current feature description; a free-play/testing toggle and balance passes also remain. |

The most valuable order for the next implementation steps is:

1. **Relic readability:** choose two distinct CC0 silhouettes; replace the duplicate icon.
2. **Relic presentation:** add the two restrained, discovery-safe looping ground auras.
3. **Sprint readability:** add timed dust puffs and tune surface-specific footsteps.
4. **Soundscape:** add one or two ambience loops and distinct relic/Wisp/UI cues, with volume controls.
5. **Milestone 8 completion:** improve first-session guidance, unify room art and menus, then add more content.
6. **Milestone 9:** design persistent sidegrade unlocks and a safe free-play/testing mode only after core-match balance is tested.

## Licence and import checklist

- [ ] Download via the free/$0 option; do not select a paid bundle or subscription.
- [ ] Verify the actual downloaded archive still contains the stated CC0 notice and keep that notice with the imported files.
- [ ] Do not assume “free”, “royalty-free”, or “no attribution” automatically means CC0. Exclude packs with unclear, non-commercial-only or redistribution-restricted terms.
- [ ] Preview at native resolution beside the current Kenney sheets before adopting sprites from a different artist/palette.
- [ ] Import only selected frames/sounds that are actually used; preserve source filenames and add an entry to the asset README.
- [ ] For audio, use only a small curated selection and confirm volume/loop points in-game.
- [ ] Keep attribution optional where CC0 permits it; retaining provenance/licence notes is still recommended.

## Source pages checked

- [Free Pixel Loops: Fire, Smoke & Auras](https://cs5475.itch.io/free-pixel-loops) — CC0, 20 effects, seven aura loops; the download page offers a $0.00 option.
- [Dust & Debris Particles Pack](https://bobkingg.itch.io/dust-debris-particles) — CC0, 32 transparent sprites; the download page offers a $0.00 option.
- [Lo-Fi Horror SFX – 70 sounds](https://the2000demon.itch.io/lofi-horror-sfx) — CC0, free OGG/WAV set.
- [16×16 RPG Items (DB32)](https://opengameart.org/content/16x16-rpg-items-db32) — CC0.
- [Dark Fantasy item sprites](https://opengameart.org/content/dark-fantasy-item-sprites) — CC0.
- [CC0 Gem Icons](https://opengameart.org/content/cc0-gem-icons) — CC0.
- [Kenney support/licensing FAQ](https://kenney.nl/support) — Kenney states its asset pages are CC0/public domain.


## Runtime effects implemented on this branch

The branch uses original lightweight project artwork and synthesized sounds rather than bundling optional third-party ZIPs wholesale. This keeps the game close to its muted Kenney/cartoon palette and avoids adding large binary files:

- Two separate 24 px relic icons: framed violet glass for the Cursed Mirror, and a warm gold/ivory shrine reliquary for the Chapel Reliquary.
- Two restrained 64 px ground auras with square motes. They follow their relics when carried and obey the same sprite visibility/light/fog rules; they do not reveal relics through walls or send new information to the Entity.
- Short-lived, stride-timed warm dust puffs for actual sprint movement, including host-simulated remote Explorers. Particles are cosmetic and do not create or change noise events.
- Original synthesized relic-discovery, relic-secured, Wisp-warning and sprint-thump cues, plus a quiet mansion drone. Press **V** to mute/unmute ambience. Existing Kenney footsteps, door sounds and coin sound remain in use.
- Explorer HUD spacing is calculated from status rows before positioning HP/stamina and bars. The team map label stays in the top-right and shrinks on narrow screens; prompt and message overlays wrap to the viewport.
- Entity ability controls use a responsive two/three-column dock above the resource panel instead of a fixed right-hand stack. The upgrade list becomes a modal surface on compact screens so it cannot collide with ability controls or the resource readout.

Original SVG effects are under `public/assets/effects` with a CC0 notice. Synthesized audio is generated at runtime by `src/client/audio/gameAudio.ts`, adding no downloaded audio bundle weight. The linked CC0 itch.io packs remain optional alternatives, not runtime dependencies.

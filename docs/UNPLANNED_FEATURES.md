# Unplanned feature notes

## Seeded procedural mansion layouts

**Owner-requested addition on 2026-12-08. This feature is not specified in The Mansion Development Plan v2.** Keep this note when working on the generator so the feature does not get mistaken for a milestone that the original plan already required.

The mansion should be re-generated for each run from a deterministic numeric seed. The host chooses the seed in the online lobby; the exact same layout must be created by the host and every joining client. The seed must travel in the PeerJS welcome handshake, not be independently randomized by guests.

The first version uses the existing 12 fixed-size room cells, but randomizes their connections and room roles. Each host lobby receives a fresh random uint32 seed by default; the host can override it with S, digits, and Enter. Layouts include ordinary rooms, exactly-two-exit corridors, exactly-three-exit T-junction rooms, and at least one locked room. The corridor/T-junction passage geometry is calculated by the pure `getRoomPassageGeometry` helper and tested for real floor arms and collision-wall openings. Doors begin closed and are opened by an Explorer interaction. The spanning-tree backbone must keep every room reachable from the entrance; the existing gate key unlocks access to the sealed wing and the special locked-room door. Both relic locations must remain reachable after required locks are unlocked.

Keep the host authoritative for door opening, lock state, and any later layout changes. Snapshots may expose room/door geometry and state to both roles, but must continue to hide Explorer positions, inventory, and health from the Entity. Do not send live Explorer locations to the Entity just because it has a full overhead layout view.

### Plan relationship

The seeded procedural generator itself is an owner-requested extension not specified in Development Plan v2. The plan does specify room rearrangement as post-MVP work (and lists its intended cost, cooldown and unlock in the Entity ability table), so the room-swap ability below is plan-aligned rather than another unplanned feature.

### Planned follow-on work for this addition

- [x] Add the Entity's timed barricade ability to temporarily block an open, unoccupied passage near recent noise. Host validates unlock, Influence, cooldown, and room occupancy; snapshots carry the barricade expiry to clients.
- [x] Add the plan's post-MVP **Rearrange Rooms** Entity ability: unlock at 200 lifetime Dread, spend 60 Influence, 90-second cooldown, and swap two rooms only when neither contains an Explorer and both grid cells have the same number of passage exits. Room identity, furniture styling and uncollected loot move; room doorways stay anchored to the grid so connectivity and corridor/T-junction geometry are preserved. The special locked-room door moves with the locked room, and both swapped cells show “?” on the Explorer map until re-entered.
- Consider extra room templates, dead ends, optional loops, room hazards, environmental variants, and seed copy/paste UI. Keep all relic paths solvable and avoid random generation rules that can softlock a round.
- [x] Add a deterministic 100-seed regression sweep that checks true T-junction and corridor exit counts, actual passage geometry, and reachability of both relic rooms.
- Add a dedicated layout validator before expanding the number of floor cells or introducing multi-floor generation.

Do not turn this into a roguelite: match layout and Entity powers reset for each expedition. Keep the $0 static-hosting/P2P constraints.

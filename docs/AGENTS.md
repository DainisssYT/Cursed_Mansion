# Working Rules for AI-Assisted Development

1. Read GAME_DESIGN.md and ARCHITECTURE.md before changing gameplay or networking.
2. Keep every step small and leave the project buildable.
3. Do not remove working features unless explicitly asked.
4. Keep balance values in src/data files, not buried in scene logic.
5. Keep shared simulation separate from Phaser rendering and networking.
6. Treat role-specific information as a security boundary. Never send live Explorer positions to the Entity.
7. Test both sides of any multiplayer change in two browser tabs or devices when networking is implemented.
8. Run npm run build before reporting a change as complete.
9. Update the design or architecture documents when the implemented rules or message flow change.
10. Commit working milestones before moving on to new features.

export const SPRINT_RECOVERY_THRESHOLD: number;

export function canSprint(
  sprintRequested: boolean,
  stamina: number,
  sprintLocked: boolean
): boolean;

export function updateStamina(
  stamina: number,
  sprintLocked: boolean,
  sprinting: boolean,
  deltaMs: number,
  drainSeconds: number,
  recoverySeconds: number
): {
  stamina: number;
  sprintLocked: boolean;
};

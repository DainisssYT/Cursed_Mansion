export const SPRINT_RECOVERY_THRESHOLD = 10;

export function canSprint(sprintRequested, stamina, sprintLocked) {
  return sprintRequested && !sprintLocked && stamina > 0;
}

export function updateStamina(stamina, sprintLocked, sprinting, deltaMs, drainSeconds, recoverySeconds) {
  if (sprinting) {
    const nextStamina = Math.max(0, stamina - (deltaMs / 1000 / drainSeconds) * 100);
    return {
      stamina: nextStamina,
      sprintLocked: sprintLocked || nextStamina <= 0
    };
  }

  const nextStamina = Math.min(100, stamina + (deltaMs / 1000 / recoverySeconds) * 100);
  return {
    stamina: nextStamina,
    sprintLocked: sprintLocked && nextStamina < SPRINT_RECOVERY_THRESHOLD
  };
}

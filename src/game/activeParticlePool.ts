export interface ActiveParticlePoolEntry {
  instanceId: number;
  active: boolean;
  activeListIndex: number;
}

/** Adds a pool slot once; overwriting a still-live circular-buffer slot keeps its existing position. */
export function activateParticlePoolEntry<T extends ActiveParticlePoolEntry>(
  particle: T,
  activeIndices: number[],
): boolean {
  if (particle.active) return false;
  particle.active = true;
  particle.activeListIndex = activeIndices.length;
  activeIndices.push(particle.instanceId);
  return true;
}

/** O(1) swap-removal keeps the active work list dense as particles expire. */
export function deactivateParticlePoolEntry<T extends ActiveParticlePoolEntry>(
  particle: T,
  pool: readonly T[],
  activeIndices: number[],
): boolean {
  if (!particle.active) return false;

  let activeIndex = particle.activeListIndex;
  if (
    !Number.isInteger(activeIndex) ||
    activeIndex < 0 ||
    activeIndex >= activeIndices.length ||
    activeIndices[activeIndex] !== particle.instanceId
  ) {
    activeIndex = activeIndices.indexOf(particle.instanceId);
  }

  if (activeIndex >= 0) {
    const lastParticleId = activeIndices[activeIndices.length - 1];
    activeIndices.pop();
    if (activeIndex < activeIndices.length) {
      activeIndices[activeIndex] = lastParticleId;
      const movedParticle = pool[lastParticleId];
      if (movedParticle) movedParticle.activeListIndex = activeIndex;
    }
  }

  particle.active = false;
  particle.activeListIndex = -1;
  return true;
}

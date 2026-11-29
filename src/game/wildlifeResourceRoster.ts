import type { ResourceNode } from '../types/game';

/**
 * Collect only wildlife resource-node indices while retaining their positions
 * in the full resource roster. The original index remains the deterministic
 * seed for each animal's initial facing.
 */
export function rebuildWildlifeResourceNodeIndices(
  nodes: readonly Pick<ResourceNode, 'subtype'>[],
  output: number[],
): number[] {
  output.length = 0;
  for (let index = 0; index < nodes.length; index++) {
    const subtype = nodes[index].subtype;
    if (subtype === 'hunt' || subtype === 'boar' || subtype === 'aurochs') {
      output.push(index);
    }
  }
  return output;
}

export type GatherActionLabelKind = 'gather' | 'hunt' | 'ranged-hunt' | 'carcass-wait';

export interface GatherActionLabelCache {
  nodeId?: string;
  kind?: GatherActionLabelKind;
  subject?: string;
  amount?: number;
  capacity?: number;
  label?: string;
}

export function createGatherActionLabelCache(): GatherActionLabelCache {
  return {};
}

/**
 * Formats a gather/hunt label only when its visible state changes. Workers and
 * hunters commonly execute this path every simulation substep while their
 * displayed integer amount or animal HP stays constant for many frames.
 */
export function updateGatherActionLabel(
  cache: GatherActionLabelCache,
  nodeId: string,
  kind: GatherActionLabelKind,
  subject: string,
  amount: number,
  capacity?: number,
): string {
  if (
    cache.nodeId === nodeId &&
    cache.kind === kind &&
    cache.subject === subject &&
    cache.amount === amount &&
    cache.capacity === capacity &&
    typeof cache.label === 'string'
  ) return cache.label;

  const label = kind === 'gather'
    ? `⛏️ 採集${subject} (${amount}/${capacity})`
    : kind === 'hunt'
      ? `${subject} (${amount} HP)`
      : kind === 'ranged-hunt'
        ? `🏹 遠程狩獵${subject} (${amount} HP)`
        : `⏳ 等待${subject}採集位置（同時上限 ${capacity} 人）`;

  cache.nodeId = nodeId;
  cache.kind = kind;
  cache.subject = subject;
  cache.amount = amount;
  cache.capacity = capacity;
  cache.label = label;
  return label;
}

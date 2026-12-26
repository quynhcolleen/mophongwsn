import type { IconName } from './icons';
import type { Run } from './trace';

export type MarkKind = 'start' | 'half' | 'turn' | 'compare' | 'death' | 'split';

export interface Mark {
  kind: MarkKind;
  position: number;
  seconds: number;
}

export const MARKS: Record<MarkKind, { label: string; icon: IconName; alert?: boolean }> = {
  start: { label: 'Bắt đầu', icon: 'start' },
  half: { label: 'Một node còn nửa pin', icon: 'half' },
  turn: { label: 'S đổi đường lần đầu', icon: 'turn' },
  compare: { label: 'Mốc so sánh', icon: 'compare' },
  death: { label: 'FND', icon: 'death', alert: true },
  split: { label: 'Mạng bị chia cắt', icon: 'split', alert: true },
};

export function spread(shares: number[], gap: number): number[] {
  let last = -Infinity;
  return shares.map((share) => (last = Math.max(share, last + gap)));
}

export function halfway(run: Run): Mark {
  const { positions, sink, interval } = run.network;
  let round = 0;
  while (round < run.rounds && positions.every((_, node) => node === sink || run.level(node, round) > 0.5)) round++;
  return { kind: 'half', position: round, seconds: (round + 1) * interval };
}

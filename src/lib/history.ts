import { DATA, type Run } from './trace';

export interface Turn {
  round: number;
  path: number[];
  before: number[] | null;
  drained: number | null;
  end: 'sink' | 'dropped' | 'dead';
}

export function history(run: Run, source: number): Turn[] {
  const { sink } = run.network;
  const known = new Map<number, number[]>();
  const turns: Turn[] = [];
  let route: number[] | null = null;
  let shown = '';
  for (let round = 0; round < run.rounds; round++) {
    if (round >= (run.deaths.get(source) ?? Infinity)) {
      turns.push({ round, path: [source], before: route, drained: null, end: 'dead' });
      break;
    }
    const pattern = run.patternIndex(round);
    const path = known.get(pattern) ?? run.path(round, source);
    known.set(pattern, path);
    const key = path.join(' ');
    if (key === shown) continue;
    shown = key;
    const end = path.at(-1) === sink ? 'sink' : 'dropped';
    const before = route?.join(' ') === key ? null : route;
    turns.push({ round, path, before, drained: before && drainedOn(run, round, before, path), end });
    if (end === 'sink') route = path;
  }
  return turns;
}

function drainedOn(run: Run, round: number, before: number[], path: number[]): number | null {
  const { interval } = run.network;
  const { count, at, from, to, kind, owner } = run.pattern(round);
  let split = 1;
  while (split < path.length && path[split] === before[split]) split++;
  let left = interval * 1_000_000;
  for (let i = 0; i < count; i++) {
    if (kind[i] === DATA && owner[i] === path[0] && from[i] === path[split - 1] && to[i] === path[split]) left = at[i];
  }
  const moment = (round + 1) * interval * 1_000_000 + left;
  return before.slice(Math.max(1, split - 1)).find((node) => (run.diedAt.get(node) ?? Infinity) <= moment) ?? null;
}

export function changes(turns: Turn[]): number {
  return turns.filter(({ before, end }) => before && end === 'sink').length;
}

export function turnAt(turns: Turn[], position: number): number {
  let found = 0;
  while (found + 1 < turns.length && turns[found + 1].round <= position) found++;
  return found;
}

export function stops({ path, end }: Turn, sink: number): string[] {
  if (end === 'dead') return ['Hết pin'];
  return path.map((node) => (node === sink ? 'sink' : String(node)));
}

export function notes({ drained, end }: Turn): string[] {
  return [...(drained === null ? [] : [`Node ${drained} hết pin`]), ...(end === 'dropped' ? ['Gói tin bị bỏ'] : [])];
}

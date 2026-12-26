export const DATA = 0;
export const QUERY = 1;
export const REPLY = 2;
export const REFUSED = 3;

export type ProtocolId = 'shortest_hop' | 'mte' | 'aodv' | 'gear_lite' | 'arpees';

export interface Link {
  a: number;
  b: number;
  d?: number;
  uj?: number;
}

export interface Network {
  positions: [number, number][];
  names?: string[];
  sink: number;
  radius: number;
  interval: number;
  e0: number;
  links: Link[];
}

interface RawPattern {
  at?: number[];
  length?: number[];
  from?: number[];
  to?: number[];
  kind?: number[];
  owner?: number[];
}

export interface RawRun {
  fnd: number;
  partition: number | null;
  deaths: [number, number][];
  patterns: RawPattern[];
  rounds: number[];
  energy: number[][];
  choices: {
    round: number[];
    chosen: number[];
    scores: Record<string, number[]>;
  };
}

export interface Bundle {
  network: Network;
  protocols: Record<ProtocolId, string>;
  runs: Record<string, RawRun>;
}

export interface Pattern {
  count: number;
  at: Int32Array;
  end: Int32Array;
  from: Int16Array;
  to: Int16Array;
  kind: Uint8Array;
  owner: Int16Array;
}

export interface Choice {
  chosen: number;
  scores: Map<number, number>;
}

export const DATA_TIME = 16_000;
const FULL = 10_000;
const BARELY = 1e-5;
const SCORE_SCALE = 1_000_000;

export async function unpack(base64: string): Promise<Bundle> {
  const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Response(stream).json();
}

function cumulative(steps: number[]): Int32Array {
  const values = new Int32Array(steps.length);
  let total = 0;
  for (let i = 0; i < steps.length; i++) values[i] = total += steps[i];
  return values;
}

function readPattern(raw: RawPattern): Pattern {
  const at = cumulative(raw.at ?? []);
  const kind = Uint8Array.from(raw.kind ?? []);
  return {
    count: at.length,
    at,
    end: at.map((start, i) => start + (raw.length?.[i] ?? (kind[i] === DATA ? DATA_TIME : 0))),
    from: Int16Array.from(raw.from ?? []),
    to: Int16Array.from(raw.to ?? []),
    kind,
    owner: Int16Array.from(raw.owner ?? []),
  };
}

export class Run {
  readonly rounds: number;
  readonly fnd: number;
  readonly partition: number | null;
  readonly deaths = new Map<number, number>();
  readonly diedAt = new Map<number, number>();
  readonly patterns: Pattern[];
  readonly choices = new Map<number, Choice>();
  private readonly order: number[];
  private readonly energy: Int32Array[];

  constructor(raw: RawRun, readonly network: Network) {
    this.rounds = raw.rounds.length;
    this.fnd = raw.fnd;
    this.partition = raw.partition;
    for (const [time, node] of raw.deaths) {
      this.diedAt.set(node, time);
      this.deaths.set(node, this.position(time / 1_000_000));
    }
    this.order = raw.rounds;
    this.patterns = raw.patterns.map(readPattern);
    this.energy = raw.energy.map(cumulative);
    const { chosen, scores } = raw.choices;
    cumulative(raw.choices.round).forEach((round, n) => {
      const known = new Map<number, number>();
      for (const [node, column] of Object.entries(scores)) {
        if (column[n] >= 0) known.set(Number(node), column[n] / SCORE_SCALE);
      }
      this.choices.set(round - 1, { chosen: chosen[n], scores: known });
    });
  }

  patternIndex(round: number): number {
    return this.order[Math.min(round, this.rounds - 1)];
  }

  pattern(round: number): Pattern {
    return this.patterns[this.patternIndex(round)];
  }

  level(node: number, at: number): number {
    const column = this.energy[node];
    const position = Math.min(at, this.rounds);
    if (position >= (this.deaths.get(node) ?? Infinity)) return 0;
    const round = Math.floor(position);
    const before = column[round];
    const after = column[Math.min(round + 1, this.rounds)];
    return Math.max(BARELY, (before + (after - before) * (position - round)) / FULL);
  }

  position(seconds: number): number {
    return Math.floor(seconds / this.network.interval) - 0.5;
  }

  seconds(position: number): number {
    return this.network.interval * (Math.min(Math.floor(position), this.rounds - 1) + 1);
  }

  path(round: number, source: number): number[] {
    const { count, from, to, kind, owner } = this.pattern(round);
    const path = [source];
    for (let i = 0; i < count; i++) {
      if (kind[i] === DATA && owner[i] === source && from[i] === path[path.length - 1]) path.push(to[i]);
    }
    return path;
  }
}

export class Flow {
  readonly used: number[] = [];
  private readonly totals: (Uint32Array | undefined)[];

  constructor(private readonly run: Run, links: Link[], source: number | null = null) {
    const size = run.network.positions.length;
    const slot = new Int32Array(size * size).fill(-1);
    links.forEach(({ a, b }, n) => {
      slot[a * size + b] = slot[b * size + a] = n;
    });
    this.totals = new Array(links.length);
    const perPattern = run.patterns.map(({ count, from, to, kind, owner }) => {
      const sent = new Map<number, number>();
      for (let i = 0; i < count; i++) {
        if (kind[i] !== DATA || (source !== null && owner[i] !== source)) continue;
        const link = slot[from[i] * size + to[i]];
        sent.set(link, (sent.get(link) ?? 0) + 1);
        if (!this.totals[link]) {
          this.totals[link] = new Uint32Array(run.rounds + 1);
          this.used.push(link);
        }
      }
      return sent;
    });
    for (let round = 0; round < run.rounds; round++) {
      for (const [link, count] of perPattern[run.patternIndex(round)]) this.totals[link]![round + 1] = count;
    }
    for (const link of this.used) {
      const column = this.totals[link]!;
      for (let round = 1; round < column.length; round++) column[round] += column[round - 1];
    }
  }

  rate(link: number, position: number, span: number): number {
    const column = this.totals[link];
    if (!column) return 0;
    const end = Math.min(Math.max(position, 1), this.run.rounds);
    const start = Math.max(0, end - span);
    return (this.at(column, end) - this.at(column, start)) / (end - start);
  }

  private at(column: Uint32Array, position: number): number {
    const round = Math.floor(position);
    const next = Math.min(round + 1, column.length - 1);
    return column[round] + (column[next] - column[round]) * (position - round);
  }
}

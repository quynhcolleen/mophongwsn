import { DATA, DATA_TIME, QUERY, REPLY, type Pattern } from './trace';

const CONTROL_BIT_TIME = 768;
const CONTROL_SECONDS = 0.45;
const DATA_SECONDS = 0.85;
const WAIT_SECONDS = 0.35;
const AFTER_SECONDS = 0.25;
const REST_SECONDS = 0.7;

export interface Pace {
  duration: number;
  start: Float32Array;
  end: Float32Array;
}

export function pace(pattern: Pattern, focus: number): Pace {
  const { count, at, end, kind, owner } = pattern;
  const stops = [...new Set([0, ...at, ...end])].sort((a, b) => a - b);
  let finished = 0;
  for (let i = 0; i < count; i++) if (owner[i] === focus) finished = Math.max(finished, end[i]);

  const shown = new Map<number, number>([[0, 0]]);
  let total = 0;
  for (let n = 1; n < stops.length; n++) {
    const [from, to] = [stops[n - 1], stops[n]];
    let control = false;
    let data = false;
    for (let i = 0; i < count; i++) {
      if (owner[i] !== focus || at[i] > from || end[i] < to || end[i] === at[i]) continue;
      if (kind[i] === QUERY || kind[i] === REPLY) control = true;
      if (kind[i] === DATA) data = true;
    }
    const length = to - from;
    if (control) total += (length / CONTROL_BIT_TIME) * CONTROL_SECONDS;
    else if (data) total += (length / DATA_TIME) * DATA_SECONDS;
    else total += (length / DATA_TIME) * (from < finished ? WAIT_SECONDS : AFTER_SECONDS);
    shown.set(to, total);
  }
  return {
    duration: total + REST_SECONDS,
    start: Float32Array.from(at, (time) => shown.get(time)!),
    end: Float32Array.from(end, (time) => shown.get(time)!),
  };
}

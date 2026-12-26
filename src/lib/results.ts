import table from '../data/results.json';
import { clockTime, number } from './format';
import { PROTOCOLS } from './protocols';
import type { ProtocolId, Run } from './trace';

export interface Outcome {
  fnd: number;
  generated: number;
  delivered: number;
  dropped: number;
  delay: number;
  hops: number;
  energy: number;
  control: number;
}

export interface Results {
  setting: string;
  outcomes: Record<ProtocolId, Outcome>;
  partitions?: Record<ProtocolId, number | null>;
}

export interface Row {
  label: string;
  cells: string[];
}

export function outcomes(name: string): Results['outcomes'] {
  return (table as Record<string, Results['outcomes']>)[name];
}

export function partitions(runs: { protocol: { id: ProtocolId }; run: Run }[]): Results['partitions'] {
  return Object.fromEntries(runs.map(({ protocol, run }) => [protocol.id, run.partition])) as Results['partitions'];
}

export function lifespan({ outcomes: found, partitions: splits }: Results): Row[] {
  const rows = [{ label: 'FND', cells: PROTOCOLS.map(({ id }) => clockTime(found[id].fnd)) }];
  if (splits) {
    rows.push({
      label: 'Mạng bị chia cắt',
      cells: PROTOCOLS.map(({ id }) => (splits[id] === null ? 'không' : clockTime(splits[id]))),
    });
  }
  return rows;
}

export function untilFirstDeath({ outcomes: found }: Results): Row[] {
  const row = (label: string, cell: (outcome: Outcome) => string): Row => ({
    label, cells: PROTOCOLS.map(({ id }) => cell(found[id])),
  });
  return [
    row('PDR', ({ delivered, generated }) => `${number((100 * delivered) / generated, 2)}%`),
    row('Gói tin tới sink', ({ delivered, generated }) => `${delivered} / ${generated}`),
    row('Gói tin bị bỏ', ({ dropped }) => String(dropped)),
    row('Độ trễ', ({ delay }) => `${number(1000 * delay, 1)} ms`),
    row('Số hop', ({ hops }) => number(hops, 2)),
    row('Năng lượng tiêu thụ', ({ energy }) => `${number(energy, 2)} J`),
    row('Năng lượng điều khiển', ({ control }) => `${number(control, control ? 3 : 0)} J`),
    row('Năng lượng mỗi gói tin', ({ energy, delivered }) => `${number((1000 * energy) / delivered, 3)} mJ`),
  ];
}

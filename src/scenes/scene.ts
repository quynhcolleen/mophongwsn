import type { Clock } from '../lib/clock';
import type { IconName } from '../lib/icons';
import type { Pen } from '../lib/draw';
import type { ProtocolInfo } from '../lib/protocols';
import type { ProtocolId } from '../lib/trace';
import type { Results } from '../lib/results';
import type { Turn } from '../lib/history';

export interface Frame {
  pen: Pen;
  width: number;
  height: number;
  top: number;
  bottom: number;
  overview: number;
}

export type Moment = Pick<Clock, 'position' | 'length' | 'playing'>;

export interface Choice {
  id: string;
  label: string;
  icon: IconName;
  key: string;
  values: { id: string; label: string }[];
}

export interface Scene {
  readonly title: string;
  readonly results: Results;
  readonly choices?: Choice[];
  chosen?(id: string): string;
  choose?(id: string, value: string): Promise<void>;
  pick?(x: number, y: number): ProtocolId | null;
  hover?(x: number, y: number): boolean;
  readonly pointed?: number | null;
  readonly watched?: number | null;
  readonly turns?: Turn[];
  readonly sink?: number;
  watch?(node: number | null): void;
  select(protocol: ProtocolInfo, clock: Clock): void;
  seconds(moment: Moment): number;
  draw(frame: Frame, moment: Moment): void;
}

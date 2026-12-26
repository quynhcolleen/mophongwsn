import type { Mark } from './marks';

export type Mode = 'packets' | 'rounds';

export const ROUND_SECONDS = 5;
export const SPEEDS = [30, 60, 120];

export class Clock {
  position = 0;
  playing = false;
  mode: Mode = 'packets';
  speed = SPEEDS[1];
  length = 0;
  marks: Mark[] = [];
  duration: (round: number) => number = () => 1;

  load(length: number, marks: Mark[], duration: (round: number) => number): void {
    this.length = length;
    this.marks = marks;
    this.duration = duration;
    this.seek(this.position);
  }

  get finished(): boolean {
    return this.position >= this.length;
  }

  seek(position: number): void {
    this.position = Math.min(Math.max(position, 0), this.length);
    if (this.finished) this.playing = false;
  }

  toggle(): void {
    if (!this.playing && this.finished) this.position = 0;
    this.playing = !this.playing;
  }

  advance(seconds: number): void {
    if (!this.playing) return;
    if (this.mode === 'rounds') {
      this.seek(this.position + (seconds * this.speed) / ROUND_SECONDS);
      return;
    }
    let left = seconds;
    while (left > 0 && !this.finished) {
      const round = Math.floor(this.position);
      const duration = this.duration(round);
      const rest = (round + 1 - this.position) * duration;
      if (left < rest) {
        this.seek(this.position + left / duration);
        return;
      }
      left -= rest;
      this.seek(round + 1);
    }
  }

  jump(direction: 1 | -1): void {
    const gap = 1e-6;
    const found = direction > 0
      ? this.marks.find((mark) => mark.position > this.position + gap)
      : this.marks.findLast((mark) => mark.position < Math.floor(this.position) + (this.position % 1 > 0 ? gap : -gap));
    if (found) this.seek(found.position);
  }
}

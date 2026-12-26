import { chargeColor } from './charge';
import type { Network } from './trace';

const STEEPEST = Math.PI / 3;
export const RING = '#3A4250';
export const INK = '#1B1F2A';
export const MUTED = '#5D6675';
export const HAIR = '#D9DEE6';
export const FAINT = '#ECEFF3';
export const PAPER = '#F8F8F8';
export const ALERT = '#C7253A';
export const FONT = 'Arial, "Liberation Sans", sans-serif';

export function tint(color: string, strength: number): string {
  const channel = (at: number) => {
    const value = parseInt(color.slice(at, at + 2), 16);
    const paper = parseInt(PAPER.slice(at, at + 2), 16);
    return Math.round(paper - (paper - value) * strength).toString(16).padStart(2, '0');
  };
  return `#${channel(1)}${channel(3)}${channel(5)}`;
}

export interface Point {
  x: number;
  y: number;
}

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

export function fit({ positions }: Pick<Network, 'positions'>, box: Box): { points: Point[]; scale: number } {
  const xs = positions.map(([x]) => x);
  const ys = positions.map(([, y]) => y);
  const [left, right, low, high] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const scale = Math.min(box.width / (right - left), box.height / (high - low));
  const x0 = box.x + (box.width - (right - left) * scale) / 2;
  const y0 = box.y + (box.height - (high - low) * scale) / 2;
  return { scale, points: positions.map(([x, y]) => ({ x: x0 + (x - left) * scale, y: y0 + (high - y) * scale })) };
}

export class Pen {
  constructor(readonly ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, readonly unit: number) {}

  line(a: Point, b: Point, width: number, color: string): void {
    const { ctx } = this;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.lineWidth = width * this.unit;
    ctx.lineCap = 'round';
    ctx.strokeStyle = color;
    ctx.stroke();
  }

  dot(at: Point, radius: number, fill: string, ring?: string): void {
    const { ctx } = this;
    ctx.beginPath();
    ctx.arc(at.x, at.y, radius * this.unit, 0, Math.PI * 2);
    ctx.fillStyle = fill;
    ctx.fill();
    if (ring) {
      ctx.lineWidth = 4 * this.unit;
      ctx.strokeStyle = ring;
      ctx.stroke();
    }
  }

  ring(at: Point, radius: number, width: number, color: string): void {
    const { ctx, unit } = this;
    ctx.beginPath();
    ctx.arc(at.x, at.y, radius * unit, 0, Math.PI * 2);
    ctx.lineWidth = width * unit;
    ctx.strokeStyle = color;
    ctx.stroke();
  }

  wave(at: Point, radius: number, progress: number, color: string): void {
    const { ctx } = this;
    ctx.save();
    ctx.globalAlpha = (1 - progress) ** 1.2;
    ctx.beginPath();
    ctx.arc(at.x, at.y, radius * progress, 0, Math.PI * 2);
    ctx.lineWidth = 4 * this.unit;
    ctx.strokeStyle = color;
    ctx.stroke();
    ctx.globalAlpha *= 0.1;
    ctx.fillStyle = color;
    ctx.fill();
    ctx.restore();
  }

  text(value: string, x: number, y: number, size: number, color: string, bold = false,
    align: CanvasTextAlign = 'center'): void {
    const { ctx } = this;
    ctx.font = `${bold ? 700 : 400} ${size * this.unit}px ${FONT}`;
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';
    ctx.fillStyle = color;
    ctx.fillText(value, x, y);
  }

  beside(value: string, a: Point, b: Point, side: 1 | -1, size: number, color: string, bold: boolean): void {
    const { ctx, unit } = this;
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    ctx.font = `${bold ? 700 : 400} ${size * unit}px ${FONT}`;
    const nx = ((b.y - a.y) / length) * side;
    const ny = (-(b.x - a.x) / length) * side;
    const tilt = slope(a, b);
    const width = tilt === null ? ctx.measureText(value).width : 0;
    const across = tilt === null ? Math.abs(ny) : 1;
    const reach = (Math.abs(nx) * width) / 2 + (across * size * unit) / 2 + 20 * unit;
    ctx.save();
    ctx.translate((a.x + b.x) / 2 + nx * reach, (a.y + b.y) / 2 + ny * reach);
    ctx.rotate(tilt ?? 0);
    this.text(value, 0, 0, size, color, bold);
    ctx.restore();
  }

  battery(at: Point, radius: number, level: number): void {
    const { ctx, unit } = this;
    const r = radius * unit;
    ctx.beginPath();
    ctx.arc(at.x, at.y, r, 0, Math.PI * 2);
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
    if (level > 0) {
      const half = Math.acos(Math.min(1, Math.max(-1, 1 - 2 * level)));
      ctx.beginPath();
      ctx.arc(at.x, at.y, r, Math.PI / 2 - half, Math.PI / 2 + half);
      ctx.closePath();
      ctx.fillStyle = chargeFill(level);
      ctx.fill();
    }
    ctx.beginPath();
    ctx.arc(at.x, at.y, r, 0, Math.PI * 2);
    ctx.lineWidth = 4 * unit;
    ctx.strokeStyle = level > 0 ? RING : ALERT;
    ctx.stroke();
    if (level <= 0) {
      const reach = r * Math.SQRT1_2;
      this.line({ x: at.x - reach, y: at.y + reach }, { x: at.x + reach, y: at.y - reach }, 4, ALERT);
    }
  }

  sink(at: Point, radius: number): void {
    const { ctx, unit } = this;
    const r = radius * unit;
    ctx.beginPath();
    ctx.roundRect(at.x - r, at.y - r, 2 * r, 2 * r, r * 0.3);
    ctx.fillStyle = INK;
    ctx.fill();
  }
}

export function chargeFill(level: number): string {
  return tint(chargeColor(level), 1 - 0.35 * Math.abs(2 * level - 1));
}

export function slope(a: Point, b: Point): number | null {
  const angle = Math.atan2(b.y - a.y, b.x - a.x);
  const upright = angle > Math.PI / 2 ? angle - Math.PI : angle <= -Math.PI / 2 ? angle + Math.PI : angle;
  return Math.abs(upright) > STEEPEST ? null : upright;
}

export function between(a: Point, b: Point, inset: number, progress: number): Point {
  const length = Math.hypot(b.x - a.x, b.y - a.y);
  const share = (inset + (length - 2 * inset) * progress) / length;
  return { x: a.x + (b.x - a.x) * share, y: a.y + (b.y - a.y) * share };
}

export function ease(value: number): number {
  const t = Math.min(1, Math.max(0, value));
  return t * t * (3 - 2 * t);
}

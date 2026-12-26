import { ease } from './draw';

export class Glide {
  private from = 0;
  private age = Infinity;

  constructor(private readonly duration: number) {}

  get active(): boolean {
    return this.age < this.duration;
  }

  begin(from: number): void {
    this.from = from;
    this.age = 0;
  }

  end(): void {
    this.age = Infinity;
  }

  step(seconds: number): void {
    this.age += seconds;
  }

  toward(target: number): number {
    return this.active ? this.from + (target - this.from) * ease(this.age / this.duration) : target;
  }
}

export class Dissolve {
  private readonly glide: Glide;
  private image?: OffscreenCanvas;

  constructor(private readonly canvas: HTMLCanvasElement, duration: number) {
    this.glide = new Glide(duration);
  }

  get active(): boolean {
    return this.glide.active;
  }

  begin(): void {
    const { width, height } = this.canvas;
    if (this.image?.width !== width || this.image.height !== height) this.image = new OffscreenCanvas(width, height);
    this.image.getContext('2d', { alpha: false })!.drawImage(this.canvas, 0, 0);
    this.glide.begin(1);
  }

  end(): void {
    this.glide.end();
  }

  step(seconds: number): void {
    this.glide.step(seconds);
  }

  draw(ctx: CanvasRenderingContext2D): void {
    if (!this.active || !this.image) return;
    ctx.globalAlpha = this.glide.toward(0);
    ctx.drawImage(this.image, 0, 0);
    ctx.globalAlpha = 1;
  }
}

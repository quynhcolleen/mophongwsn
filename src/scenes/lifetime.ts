import type { Clock } from '../lib/clock';
import { halfway, tail, type Mark } from '../lib/marks';
import { outcomes, partitions, type Results } from '../lib/results';
import { chargeColor } from '../lib/charge';
import { ALERT, FAINT, FONT, INK, MUTED, PAPER, Pen, RING, ease, fit, tint, type Box, type Point } from '../lib/draw';
import { clockTime, number, percent } from '../lib/format';
import { PROTOCOLS, type ProtocolInfo } from '../lib/protocols';
import { history, turnAt, type Turn } from '../lib/history';
import { DATA, DATA_TIME, Flow, Run, type Bundle, type Network, type ProtocolId } from '../lib/trace';
import type { Choice, Frame, Moment, Scene } from './scene';

const SPAN = 10;
const HOP_SECONDS = 0.14;
const REST_SECONDS = 0.5;
const INSET = 0.025;
const SHADES = 24;
const CHARGES = 40;
const DEAD = CHARGES + 1;
const PACKET = CHARGES + 2;
const ROW_GAP = 72;
const COLUMN_GAP = 92;
const LARGE_GAP = 116;
const PANEL = 370;
const PANEL_EDGE = 322;
const REACH = 1.8;
const FLOW_STEPS = 12;
const SMALL_CAPTION = 72;
const LARGE_CAPTION = 92;
const SETTLED = 0.4;

const NODES: Record<string, string> = { '50': 'nodes50', '100': 'default', '200': 'nodes200' };

interface Track {
  protocol: ProtocolInfo;
  run: Run;
  flow: Flow;
  lasts: number[];
  shades: string[];
}

type Surface = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

interface Sprites {
  cell: number;
  image: OffscreenCanvas;
}

interface Pane {
  key: string;
  state: string;
  ctx: OffscreenCanvasRenderingContext2D;
}

export class LifetimeScene implements Scene {
  readonly title = 'So sánh năm giao thức';
  readonly choices: Choice[] = [
    { id: 'nodes', label: 'Số node', icon: 'nodes', key: 'n', values: ['50', '100', '200'].map((id) => ({ id, label: id })) },
    { id: 'battery', label: 'Pin', icon: 'battery', key: 'p', values: [{ id: '0.5', label: '0,5 J' }, { id: '2', label: '2 J' }] },
    { id: 'seed', label: 'Seed', icon: 'dice', key: 'm', values: ['106', '112', '114'].map((id) => ({ id, label: id })) },
  ];
  private readonly picked: Record<string, string> = { nodes: '100', battery: '0.5', seed: '106' };
  private readonly backdrops = new Map<number, OffscreenCanvas>();
  private readonly flowGroups: number[][] = Array.from({ length: FLOW_STEPS + 1 }, () => []);
  private readonly stamps = new Map<number, Sprites>();
  private readonly panes = new Map<ProtocolId, Pane>();
  private turn = 0;
  private spot: { points: Point[]; radius: number } = { points: [], radius: 0 };
  pointed: number | null = null;
  watched: number | null = null;
  turns: Turn[] = [];
  private readonly boxes = new Map<ProtocolId, Box>();
  private network!: Network;
  private tracks: Track[] = [];
  private protocol: ProtocolInfo = PROTOCOLS[0];
  private order: ProtocolId[] = PROTOCOLS.map(({ id }) => id);
  private version = 0;

  constructor(private readonly load: (name: string) => Promise<Bundle>) {}

  chosen(id: string): string {
    return this.picked[id];
  }

  async choose(id: string, value: string): Promise<void> {
    if (id in this.picked) this.picked[id] = value;
    if (id === 'battery' && value === '2') this.picked.nodes = '100';
    if (id === 'nodes' && value !== '100') this.picked.battery = '0.5';
    await this.open();
  }

  get results(): Results {
    const { nodes, battery, seed } = this.picked;
    const setting = `${nodes} node, ${battery.replace('.', ',')} J, seed ${seed}`;
    return { setting, outcomes: outcomes(this.name), partitions: partitions(this.tracks) };
  }

  private get name(): string {
    const { nodes, battery, seed } = this.picked;
    return `lifetime-${battery === '2' ? 'battery2' : NODES[nodes]}-${seed}`;
  }

  async open(): Promise<void> {
    const version = ++this.version;
    const bundle = await this.load(this.name);
    if (version !== this.version) return;
    this.network = bundle.network;
    this.backdrops.clear();
    this.stamps.clear();
    this.panes.clear();
    this.pointed = null;
    this.watched = null;
    this.turns = [];
    this.tracks = PROTOCOLS.map((protocol) => {
      const run = new Run(bundle.runs[protocol.id], bundle.network);
      return {
        protocol,
        run,
        flow: new Flow(run, bundle.network.links),
        lasts: run.patterns.map(({ end }) => end.reduce((last, time) => Math.max(last, time), 0)),
        shades: Array.from({ length: SHADES + 1 }, (_, n) => tint(protocol.color, 0.12 + (0.88 * n) / SHADES)),
      };
    });
  }

  select(protocol: ProtocolInfo, clock: Clock): void {
    const place = this.order.indexOf(protocol.id);
    [this.order[0], this.order[place]] = [this.order[place], this.order[0]];
    this.protocol = protocol;
    this.watch(this.watched);
    const length = Math.max(...this.tracks.map(({ run }) => run.rounds));
    const ending = tail(length);
    const marks = [...this.marks(), { kind: 'result' as const, position: length + ending, seconds: length * this.network.interval }];
    clock.load(length, marks, (round) => this.active(round) + REST_SECONDS, ending);
  }

  get sink(): number {
    return this.network.sink;
  }

  private get main(): Track {
    return this.tracks.find(({ protocol }) => protocol === this.protocol)!;
  }

  watch(node: number | null): void {
    this.watched = node;
    this.turns = node === null ? [] : history(this.main.run, node);
  }

  private marks(): Mark[] {
    const { run } = this.main;
    const marks: Mark[] = [
      { kind: 'start', position: 0, seconds: this.network.interval },
      halfway(run),
      { kind: 'death', position: run.position(run.fnd) + SETTLED, seconds: run.fnd },
    ];
    if (run.partition !== null) {
      marks.push({ kind: 'split', position: run.position(run.partition) + SETTLED, seconds: run.partition });
    }
    return marks;
  }

  private active(round: number): number {
    let last = 0;
    for (const { run, lasts } of this.tracks) {
      if (round < run.rounds) last = Math.max(last, lasts[run.patternIndex(round)]);
    }
    return (last / DATA_TIME) * HOP_SECONDS;
  }

  seconds(clock: Moment): number {
    const { interval } = this.network;
    return interval * (Math.min(Math.floor(clock.position), clock.length - 1) + 1);
  }

  hover(x: number, y: number): boolean {
    const before = this.pointed;
    this.pointed = this.nearest(x, y);
    return before !== this.pointed;
  }

  private nearest(x: number, y: number): number | null {
    const { points, radius } = this.spot;
    let found: number | null = null;
    let closest = radius * REACH;
    for (let node = 0; node < points.length; node++) {
      const distance = Math.hypot(points[node].x - x, points[node].y - y);
      if (node === this.network.sink || distance > closest) continue;
      closest = distance;
      found = node;
    }
    return found;
  }

  pick(x: number, y: number): ProtocolId | null {
    for (const [id, box] of this.boxes) {
      if (x >= box.x && x <= box.x + box.width && y >= box.y && y <= box.y + box.height) return id;
    }
    return null;
  }

  private slots({ pen, width, top, bottom }: Frame): Box[] {
    const { unit } = pen;
    const free = bottom - top - 10 * unit;
    const across = width - (PANEL + 80 + COLUMN_GAP + LARGE_GAP - LARGE_CAPTION - ROW_GAP - 2 * SMALL_CAPTION) * unit;
    const height = Math.min(free, across / 2);
    const start = top + (free - height) / 2;
    const small = (height - ROW_GAP * unit) / 2;
    const smallMap = small - SMALL_CAPTION * unit;
    const largeMap = height - LARGE_CAPTION * unit;
    const left = width - 80 * unit - 2 * smallMap - COLUMN_GAP * unit;
    const x = Math.min(left - LARGE_GAP * unit - largeMap, (PANEL_EDGE * unit + left - largeMap) / 2);
    const slots = [{ x, y: start, width: largeMap, height }];
    for (let n = 0; n < 4; n++) {
      slots.push({
        x: left + (n % 2) * (smallMap + COLUMN_GAP * unit),
        y: start + Math.floor(n / 2) * (small + ROW_GAP * unit),
        width: smallMap,
        height: small,
      });
    }
    return slots.map((box) => ({
      x: Math.round(box.x), y: Math.round(box.y), width: Math.round(box.width), height: Math.round(box.height),
    }));
  }

  draw(frame: Frame, clock: Moment): void {
    const slots = this.slots(frame);
    this.boxes.clear();
    this.order.forEach((id, place) => {
      if (place > 0 && this.watched !== null) return;
      const track = this.tracks.find(({ protocol }) => protocol.id === id)!;
      this.boxes.set(id, slots[place]);
      this.drawCached(frame, clock, track, slots[place], place);
    });
    this.drawPointed(frame, clock);
    this.turn++;
  }

  private drawPointed({ pen, width }: Frame, clock: Moment): void {
    if (this.pointed === null) return;
    const node = this.pointed;
    const { points, radius } = this.spot;
    const level = this.main.run.level(node, clock.position);
    const lines = [`Node ${node}`, level > 0 ? `${percent(level)} pin, ${number(level * this.network.e0, 3)} J` : 'Hết pin'];
    const { ctx, unit } = pen;
    const { x, y } = points[node];
    const wide = 236 * unit;
    const tall = 84 * unit;
    const box = this.boxes.get(this.protocol.id)!;
    const edge = this.watched === null ? width : box.x + box.width + 90 * unit;
    const left = Math.min(x + radius * 1.8, edge - wide - 12 * unit);
    const top = y - tall - radius * 1.8;
    ctx.beginPath();
    ctx.arc(x, y, radius * 1.35, 0, Math.PI * 2);
    ctx.lineWidth = 3 * unit;
    ctx.strokeStyle = INK;
    ctx.stroke();
    ctx.beginPath();
    ctx.roundRect(left, top, wide, tall, 8 * unit);
    ctx.fillStyle = INK;
    ctx.fill();
    pen.text(lines[0], left + 18 * unit, top + 28 * unit, 22, '#FFFFFF', true, 'left');
    pen.text(lines[1], left + 18 * unit, top + 58 * unit, 22, '#FFFFFF', false, 'left');
  }

  private drawCached(frame: Frame, clock: Moment, track: Track, box: Box, place: number): void {
    const { pen } = frame;
    const margin = Math.ceil(12 * pen.unit);
    const origin = { x: Math.floor(box.x) - margin, y: Math.floor(box.y) - margin };
    const width = Math.ceil(box.width) + 2 * margin;
    const height = Math.ceil(box.height) + 2 * margin;
    const key = `${origin.x} ${origin.y} ${width} ${height}`;
    let pane = this.panes.get(track.protocol.id);
    const fresh = pane?.key !== key;
    if (!pane || fresh) {
      pane = { key, state: '', ctx: new OffscreenCanvas(width, height).getContext('2d', { alpha: false })! };
      this.panes.set(track.protocol.id, pane);
    }
    const state = `${clock.position} ${frame.overview} ${this.watched}`;
    const due = place === 0 || !clock.playing || this.turn % 2 === place % 2;
    if (pane.state !== state && (fresh || due)) {
      pane.state = state;
      const { ctx } = pane;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.fillStyle = PAPER;
      ctx.fillRect(0, 0, width, height);
      ctx.translate(-origin.x, -origin.y);
      this.drawPane({ ...frame, pen: new Pen(ctx, pen.unit) }, clock, track, box, place === 0 ? 1 : 0);
    }
    pen.ctx.drawImage(pane.ctx.canvas, origin.x, origin.y);
  }

  private drawPane(frame: Frame, clock: Moment, track: Track, box: Box, size: number): void {
    const { pen, overview } = frame;
    const { unit, ctx } = pen;
    const { run, protocol } = track;
    const { sink } = this.network;
    const position = Math.min(clock.position, run.rounds);
    const caption = Math.round((SMALL_CAPTION + (LARGE_CAPTION - SMALL_CAPTION) * size) * unit);
    const inset = box.width * INSET;
    const map = { x: box.x + inset, y: box.y + caption + inset, width: box.width - 2 * inset, height: box.width - 2 * inset };
    const { points } = fit({ positions: this.network.positions }, map);

    this.drawCaption(pen, track, box, size, position);
    this.drawBackdrop(ctx, box, caption, points, unit * (0.7 + 0.5 * size));

    if (this.watched === null) this.drawFlow(ctx, track, points, position, (0.8 + 1.2 * size) * unit);
    else this.drawTurn(pen, protocol, points, position);
    const radius = (this.network.positions.length > 150 ? 4 : 5) * unit * (1 + 0.95 * size);
    if (size === 1) this.spot = { points, radius };
    const sprites = this.sprites(radius);
    if (overview < 1 && clock.position < run.rounds) {
      ctx.globalAlpha = 1 - overview;
      this.drawPackets(ctx, track, points, clock.position, sprites);
      ctx.globalAlpha = 1;
    }
    this.drawNodes(ctx, track, points, position, sprites);
    pen.sink(points[sink], 9 + 9 * size);
    if (this.watched !== null) this.drawStops(pen, protocol, points, position, radius, box);
  }

  private drawTurn({ ctx, unit }: Pen, protocol: ProtocolInfo, points: Point[], position: number): void {
    const { path, before } = this.turns[turnAt(this.turns, position)];
    const trail = (route: number[], width: number, color: string, dash: number[]) => {
      ctx.beginPath();
      route.forEach((node, n) => {
        if (n) ctx.lineTo(points[node].x, points[node].y);
        else ctx.moveTo(points[node].x, points[node].y);
      });
      ctx.lineWidth = width * unit;
      ctx.lineJoin = 'round';
      ctx.setLineDash(dash.map((length) => length * unit));
      ctx.strokeStyle = color;
      ctx.stroke();
      ctx.setLineDash([]);
    };
    trail(before ?? [], 3, MUTED, [10, 8]);
    trail(path, 8, protocol.color, []);
  }

  private drawStops(pen: Pen, protocol: ProtocolInfo, points: Point[], position: number, radius: number,
    box: Box): void {
    const { ctx, unit } = pen;
    const { path } = this.turns[turnAt(this.turns, position)];
    pen.ring(points[path[0]], radius / unit + 7, 4, protocol.color);
    ctx.lineJoin = 'round';
    const taken: Box[] = points.map(({ x, y }) => ({ x: x - radius, y: y - radius, width: 2 * radius, height: 2 * radius }));
    const overlap = (a: Box, b: Box) => (
      Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x))
      * Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y))
    );
    for (const node of path) {
      if (node === this.network.sink) continue;
      const value = String(node);
      const width = (value.length * 11.2 + 4) * unit;
      const height = 20 * unit;
      const gap = radius + (node === path[0] ? 13 : 4) * unit;
      const { x, y } = points[node];
      const places: Box[] = [
        { x: x - width / 2, y: y - gap - height, width, height },
        { x: x + gap, y: y - height / 2, width, height },
        { x: x - width / 2, y: y + gap, width, height },
        { x: x - gap - width, y: y - height / 2, width, height },
      ];
      const crowding = places.map((place) => taken.reduce(
        (total, other) => total + overlap(place, other), place.width * place.height - overlap(place, box),
      ));
      const place = places[crowding.indexOf(Math.min(...crowding))];
      taken.push(place);
      ctx.font = `700 ${20 * unit}px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 6 * unit;
      ctx.strokeStyle = PAPER;
      ctx.strokeText(value, place.x + width / 2, place.y + height / 2);
      pen.text(value, place.x + width / 2, place.y + height / 2, 20, INK, true);
    }
  }

  private drawCaption(pen: Pen, { protocol, run }: Track, box: Box, size: number, position: number): void {
    const { unit } = pen;
    let alive = this.network.positions.length - 1;
    for (const death of run.deaths.values()) if (position >= death) alive--;
    const text = 20 + 7 * size;
    const right = box.x + box.width;
    const first = box.y + (16 + 4 * size) * unit;
    const second = first + (30 + 10 * size) * unit;
    pen.text(protocol.name, box.x, first, 24 + 6 * size, protocol.color, true, 'left');
    pen.text(`${alive} sống`, right, first, text, INK, false, 'right');
    if (position >= run.position(run.fnd)) pen.text(`FND ${clockTime(run.fnd)}`, box.x, second, text, ALERT, false, 'left');
    if (run.partition !== null && position >= run.position(run.partition)) {
      pen.text(`chia cắt ${clockTime(run.partition)}`, right, second, text, ALERT, false, 'right');
    }
  }

  private drawBackdrop(ctx: Surface, box: Box, caption: number, points: Point[], width: number): void {
    const top = Math.round(box.y + caption);
    let image = this.backdrops.get(box.width);
    if (!image) {
      if (this.backdrops.size > 4) this.backdrops.clear();
      image = new OffscreenCanvas(box.width, box.width);
      const layer = image.getContext('2d')!;
      layer.translate(-box.x, -top);
      this.drawLinks(layer, points, width);
      this.backdrops.set(box.width, image);
    }
    ctx.drawImage(image, box.x, top);
  }

  private drawLinks(ctx: Surface, points: Point[], width: number): void {
    ctx.beginPath();
    for (const { a, b } of this.network.links) {
      ctx.moveTo(points[a].x, points[a].y);
      ctx.lineTo(points[b].x, points[b].y);
    }
    ctx.lineWidth = width;
    ctx.strokeStyle = FAINT;
    ctx.stroke();
  }

  private drawFlow(ctx: Surface, { run, flow, shades }: Track, points: Point[], position: number, thickness: number): void {
    const { links } = this.network;
    for (const group of this.flowGroups) group.length = 0;
    for (const link of flow.used) {
      const rate = flow.rate(link, position, SPAN);
      if (rate <= 0) continue;
      const { a, b } = links[link];
      if (position >= (run.deaths.get(a) ?? Infinity) || position >= (run.deaths.get(b) ?? Infinity)) continue;
      this.flowGroups[Math.min(FLOW_STEPS, Math.ceil(Math.sqrt(rate) * 2))].push(link);
    }
    ctx.lineCap = 'butt';
    this.flowGroups.forEach((group, step) => {
      if (!group.length) return;
      const root = step / 2;
      ctx.beginPath();
      for (const link of group) {
        const { a, b } = links[link];
        ctx.moveTo(points[a].x, points[a].y);
        ctx.lineTo(points[b].x, points[b].y);
      }
      ctx.lineWidth = thickness * Math.min(7, 0.8 + 1.15 * root);
      ctx.strokeStyle = shades[Math.round(SHADES * Math.min(1, 0.22 + root * root * 0.06))];
      ctx.stroke();
    });
  }

  private sprites(radius: number): Sprites {
    const found = this.stamps.get(radius);
    if (found) return found;
    if (this.stamps.size > 8) this.stamps.clear();
    const cell = Math.ceil(radius * 2.5);
    const image = new OffscreenCanvas(cell * (PACKET + 1), cell);
    const ctx = image.getContext('2d')!;
    const disc = (step: number, size: number, color: string) => {
      ctx.beginPath();
      ctx.arc(cell * (step + 0.5), cell / 2, size, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();
    };
    for (let step = 0; step <= CHARGES; step++) {
      disc(step, radius * 1.12, RING);
      disc(step, radius * 0.92, chargeColor(step / CHARGES));
    }
    disc(DEAD, radius * 1.18, ALERT);
    disc(DEAD, radius * 0.82, '#FFFFFF');
    disc(PACKET, radius * 0.72, INK);
    const reach = radius * 0.75;
    const middle = cell * (DEAD + 0.5);
    ctx.beginPath();
    ctx.moveTo(middle - reach, cell / 2 - reach);
    ctx.lineTo(middle + reach, cell / 2 + reach);
    ctx.moveTo(middle + reach, cell / 2 - reach);
    ctx.lineTo(middle - reach, cell / 2 + reach);
    ctx.lineWidth = radius * 0.36;
    ctx.strokeStyle = ALERT;
    ctx.stroke();
    const sprites = { cell, image };
    this.stamps.set(radius, sprites);
    return sprites;
  }

  private drawNodes(ctx: Surface, { run }: Track, points: Point[], position: number, sprites: Sprites): void {
    const { cell, image } = sprites;
    for (let node = 0; node < points.length; node++) {
      if (node === this.network.sink) continue;
      const level = run.level(node, position);
      const step = level <= 0 ? DEAD : Math.round(level * CHARGES);
      ctx.drawImage(image, step * cell, 0, cell, cell, points[node].x - cell / 2, points[node].y - cell / 2, cell, cell);
    }
  }

  private drawPackets(ctx: Surface, { run }: Track, points: Point[], position: number, sprites: Sprites): void {
    const round = Math.floor(position);
    const { count, at, end, from, to, kind, owner } = run.pattern(round);
    const time = ((position - round) * (this.active(round) + REST_SECONDS) * DATA_TIME) / HOP_SECONDS;
    const { cell, image } = sprites;
    for (let i = 0; i < count; i++) {
      if (this.watched !== null && owner[i] !== this.watched) continue;
      if (kind[i] !== DATA || time < at[i] || time >= end[i]) continue;
      const share = ease((time - at[i]) / (end[i] - at[i]));
      const [a, b] = [points[from[i]], points[to[i]]];
      const x = a.x + (b.x - a.x) * share;
      const y = a.y + (b.y - a.y) * share;
      ctx.drawImage(image, PACKET * cell, 0, cell, cell, x - cell / 2, y - cell / 2, cell, cell);
    }
  }
}

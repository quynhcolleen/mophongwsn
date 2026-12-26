import type { Clock } from '../lib/clock';
import { ALERT, HAIR, INK, MUTED, between, ease, fit, tint, type Point } from '../lib/draw';
import { number, percent } from '../lib/format';
import { halfway, tail, type Mark } from '../lib/marks';
import { outcomes, type Results } from '../lib/results';
import { pace, type Pace } from '../lib/pace';
import { PROTOCOLS, type ProtocolInfo } from '../lib/protocols';
import { DATA, Flow, QUERY, REPLY, Run, type Bundle, type Choice, type Link } from '../lib/trace';
import type { Frame, Moment, Scene } from './scene';

const COMPARED_AT = 2365;
const MARK_GAP = 0.05;
const SPAN = 20;
const NODE = 56;
const TUCKED = 24;
const WAVE_TAIL = 0.35;

interface Track {
  run: Run;
  all: Flow;
  own: Flow;
  paces: Pace[];
  marks: Mark[];
}

export class RouteScene implements Scene {
  readonly title = 'Đường đi của gói tin';
  private readonly source: number;
  private readonly tracks = new Map<string, Track>();
  private protocol: ProtocolInfo = PROTOCOLS[0];
  private track: Track;

  constructor(private readonly bundle: Bundle) {
    this.source = bundle.network.names!.indexOf('S');
    for (const { id } of PROTOCOLS) this.tracks.set(id, this.prepare(id));
    this.track = this.tracks.get(this.protocol.id)!;
  }

  get results(): Results {
    const { positions, e0 } = this.bundle.network;
    return { setting: `${positions.length - 1} node, ${number(e0, 1)} J`, outcomes: outcomes('example') };
  }

  private prepare(id: string): Track {
    const { network, runs } = this.bundle;
    const run = new Run(runs[id], network);
    return {
      run,
      all: new Flow(run, network.links),
      own: new Flow(run, network.links, this.source),
      paces: run.patterns.map((pattern) => pace(pattern, this.source)),
      marks: this.marks(run),
    };
  }

  private marks(run: Run): Mark[] {
    const { interval } = this.bundle.network;
    const marks: Mark[] = [{ kind: 'start', position: 0, seconds: interval }];
    const first = run.choices.get(0)!.chosen;
    for (const [round, { chosen }] of run.choices) {
      if (chosen === first) continue;
      if (run.choices.get(0)!.scores.size) marks.push({ kind: 'turn', position: round, seconds: (round + 1) * interval });
      break;
    }
    const compared = COMPARED_AT / interval - 1;
    if (compared < run.rounds * (1 - MARK_GAP)) marks.push({ kind: 'compare', position: compared, seconds: COMPARED_AT });
    marks.push(halfway(run), { kind: 'death', position: run.rounds, seconds: run.fnd });
    marks.push({ kind: 'result', position: run.rounds + tail(run.rounds), seconds: run.rounds * interval });
    return marks.sort((a, b) => a.position - b.position);
  }

  select(protocol: ProtocolInfo, clock: Clock): void {
    this.protocol = protocol;
    this.track = this.tracks.get(protocol.id)!;
    const { run, paces, marks } = this.track;
    clock.load(run.rounds, marks, (round) => paces[run.patternIndex(round)].duration, tail(run.rounds));
  }

  seconds(clock: Moment): number {
    return this.track.run.seconds(clock.position);
  }

  draw({ pen, width, top, bottom, overview }: Frame, clock: Moment): void {
    const { unit } = pen;
    const { network } = this.bundle;
    const { points, scale } = fit(network, {
      x: 250 * unit, width: width - 500 * unit, y: top + 90 * unit, height: bottom - top - 180 * unit,
    });
    for (const { a, b } of network.links) pen.line(points[a], points[b], 2, HAIR);

    const { ctx } = pen;
    if (overview > 0) {
      ctx.globalAlpha = overview;
      this.drawFlow(pen, points, clock.position);
      ctx.globalAlpha = 1;
    }
    const known = this.known(clock.position, overview);
    if (overview < 1) {
      ctx.globalAlpha = 1 - overview;
      this.drawRound(pen, points, scale, clock.position);
      ctx.globalAlpha = 1;
    }
    this.drawCosts(pen, points);
    if (overview < 1) {
      ctx.globalAlpha = 1 - overview;
      this.drawPackets(pen, points, clock.position);
      ctx.globalAlpha = 1;
    }
    this.drawNodes(pen, points, clock.position);
    if (known) this.drawScores(pen, points, known);
  }

  private moment(position: number): { round: number; at: number; pace: Pace } {
    const { run, paces } = this.track;
    const round = Math.min(Math.floor(position), run.rounds - 1);
    const current = paces[run.patternIndex(round)];
    return { round, at: (position - round) * current.duration, pace: current };
  }

  private known(position: number, overview: number): Choice | undefined {
    const { run } = this.track;
    const { round, at, pace: current } = this.moment(position);
    const { count, kind, owner } = run.pattern(round);
    let sent = Infinity;
    for (let i = 0; i < count; i++) {
      if (kind[i] === DATA && owner[i] === this.source) sent = Math.min(sent, current.start[i]);
    }
    return run.choices.get(overview > 0.5 || at >= sent ? round : round - 1);
  }

  private drawFlow(pen: Frame['pen'], points: Point[], position: number): void {
    const { all, own } = this.track;
    const { links } = this.bundle.network;
    links.forEach(({ a, b }, n) => {
      const rate = all.rate(n, position, SPAN);
      if (rate > 0) pen.line(points[a], points[b], 2 + rate * 5, HAIR);
    });
    links.forEach(({ a, b }, n) => {
      const rate = own.rate(n, position, SPAN);
      if (rate > 0) pen.line(points[a], points[b], rate * 12, this.protocol.color);
    });
  }

  private drawRound(pen: Frame['pen'], points: Point[], scale: number, position: number): void {
    const { run } = this.track;
    const { round, at, pace: current } = this.moment(position);
    const { count, from, to, kind, owner } = run.pattern(round);
    const { color } = this.protocol;
    if (round > 0) {
      const route = run.path(round - 1, this.source);
      for (let i = 1; i < route.length; i++) pen.line(points[route[i - 1]], points[route[i]], 10, tint(color, 0.22));
    }
    for (let i = 0; i < count; i++) {
      if (owner[i] !== this.source || at < current.start[i]) continue;
      const length = current.end[i] - current.start[i];
      if (kind[i] === DATA) {
        const progress = ease((at - current.start[i]) / length);
        const [a, b] = [points[from[i]], points[to[i]]];
        pen.line(a, progress < 1 ? between(a, b, TUCKED * pen.unit, progress) : b, 10, color);
      } else if (kind[i] === QUERY) {
        const progress = (at - current.start[i]) / (length + WAVE_TAIL);
        if (progress < 1) pen.wave(points[from[i]], this.bundle.network.radius * scale, progress, color);
      }
    }
  }

  private drawPackets(pen: Frame['pen'], points: Point[], position: number): void {
    const { round, at, pace: current } = this.moment(position);
    const { count, from, to, kind, owner } = this.track.run.pattern(round);
    const { color } = this.protocol;
    for (let i = 0; i < count; i++) {
      const own = owner[i] === this.source;
      if (at < current.start[i] || at >= current.end[i] || (!own && kind[i] !== DATA)) continue;
      const progress = ease((at - current.start[i]) / (current.end[i] - current.start[i]));
      if (kind[i] === QUERY) continue;
      const spot = between(points[from[i]], points[to[i]], TUCKED * pen.unit, progress);
      if (kind[i] === REPLY) pen.dot(spot, 11, '#FFFFFF', color);
      else if (own) pen.dot(spot, 17, color, '#FFFFFF');
      else pen.dot(spot, 8, '#AEB6C2');
    }
  }

  private drawNodes(pen: Frame['pen'], points: Point[], position: number): void {
    const { run } = this.track;
    const { names, sink } = this.bundle.network;
    const { unit } = pen;
    points.forEach((point, node) => {
      if (node === sink) {
        pen.sink(point, NODE * 0.8);
        pen.text('sink', point.x, point.y, 26, '#FFFFFF', true);
        return;
      }
      const level = run.level(node, position);
      pen.battery(point, NODE, level);
      if (node === this.source) {
        pen.ring(point, NODE + 9, 5, this.protocol.color);
        pen.text('node gửi', point.x, point.y + (NODE + 34) * unit, 24, INK);
      }
      if (level <= 0) {
        pen.text(names![node], point.x - 16 * unit, point.y - 16 * unit, 32, INK, true);
        return;
      }
      pen.text(names![node], point.x, point.y - 14 * unit, 32, INK, true);
      pen.text(percent(level), point.x, point.y + 20 * unit, 22, level < 0.1 ? ALERT : INK);
    });
  }

  private drawCosts(pen: Frame['pen'], points: Point[]): void {
    const { names, links } = this.bundle.network;
    const id = this.protocol.id;
    if (id !== 'shortest_hop' && id !== 'mte') return;
    const shown = id === 'mte' ? ['SA', 'AD', 'D>', 'SB', 'BE', 'E>'] : ['SA', 'AD', 'SB', 'AE'];
    const upper = new Set(['SA', 'AD', 'AE', 'D>']);
    const route = this.track.run.path(1, this.source).map((node) => this.short(names![node]));
    for (const pair of shown) {
      const [first, second] = [...pair].map((name) => names!.findIndex((other) => this.short(other) === name));
      const link = links.find(({ a, b }) => (a === first && b === second) || (a === second && b === first)) as Link;
      const text = id === 'mte' ? `${number(link.uj!)} µJ` : `${number(link.d!, 1)} m`;
      const used = route.indexOf(pair[1]) === route.indexOf(pair[0]) + 1 && route.includes(pair[0]);
      pen.beside(text, points[first], points[second], upper.has(pair) ? 1 : -1, 24, used ? INK : MUTED, used);
    }
  }

  private short(name: string): string {
    return name === 'sink' ? '>' : name;
  }

  private drawScores(pen: Frame['pen'], points: Point[], { chosen, scores }: Choice): void {
    if (!scores.size) return;
    const { names } = this.bundle.network;
    const values = [...scores.values()].map((value) => number(value, 3));
    const decimals = new Set(values).size < values.length ? 5 : 3;
    for (const [node, score] of scores) {
      const above = names![node] === 'A';
      const y = points[node].y + (above ? -1 : 1) * (NODE + 34) * pen.unit;
      const best = node === chosen;
      pen.text(`điểm ${number(score, decimals)}`, points[node].x, y, 28, best ? this.protocol.color : MUTED, best);
    }
  }
}

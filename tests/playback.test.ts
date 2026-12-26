import { readFileSync } from 'node:fs';
import { beforeAll, expect, test } from 'vitest';
import { Clock, ROUND_SECONDS, SPEEDS } from '../src/lib/clock';
import { chargeColor } from '../src/lib/charge';
import { clockTime, percent } from '../src/lib/format';
import { slope } from '../src/lib/draw';
import { changes, history, notes, stops, turnAt } from '../src/lib/history';
import { Glide } from '../src/lib/motion';
import { pace } from '../src/lib/pace';
import { PROTOCOLS } from '../src/lib/protocols';
import { lifespan, untilFirstDeath } from '../src/lib/results';
import { halfway, spread } from '../src/lib/marks';
import { LifetimeScene } from '../src/scenes/lifetime';
import { RouteScene } from '../src/scenes/route';
import { DATA, Flow, Run, unpack, type Bundle } from '../src/lib/trace';

const read = (name: string) => unpack(readFileSync(`src/data/${name}.json.gz`).toString('base64'));
let bundle: Bundle;
const node = (name: string) => bundle.network.names!.indexOf(name);
const run = (id: string) => new Run(bundle.runs[id], bundle.network);
const names = (path: number[]) => path.map((id) => bundle.network.names![id]).join(' ');

const TRACK = 834;
const ICON = 28;
const spacing = (clock: Clock) => Math.min(...clock.marks.slice(1).map(
  (mark, n) => ((mark.position - clock.marks[n].position) / clock.total) * TRACK,
));

beforeAll(async () => {
  bundle = await read('example');
});

test('the first routes match the slides', () => {
  const routes = Object.keys(bundle.runs).map((id) => [id, names(run(id).path(0, node('S')))]);
  expect(Object.fromEntries(routes)).toMatchObject({
    shortest_hop: 'S A D sink', mte: 'S B E sink', aodv: 'S B E sink',
  });
});

test('batteries start full, never rise, and one is empty at the end', () => {
  for (const id of Object.keys(bundle.runs)) {
    const played = run(id);
    const sensors = bundle.network.positions.map((_, i) => i).filter((i) => i !== bundle.network.sink);
    for (const sensor of sensors) {
      expect(played.level(sensor, 0)).toBe(1);
      let before = 1;
      for (let position = 0; position <= played.rounds; position += 0.5) {
        const level = played.level(sensor, position);
        expect(level).toBeLessThanOrEqual(before);
        before = level;
      }
    }
    expect(sensors.filter((sensor) => played.level(sensor, played.rounds) === 0)).toHaveLength(1);
    expect(played.seconds(played.rounds)).toBe(Math.floor(played.fnd / 5) * 5);
  }
});

test('the source sends one packet on its first hop in every full round', () => {
  for (const id of Object.keys(bundle.runs)) {
    const played = run(id);
    const flow = new Flow(played, bundle.network.links, node('S'));
    const sent = bundle.network.links.reduce((total, { a, b }, n) => (
      a === node('S') || b === node('S') ? total + flow.rate(n, 400, 20) : total
    ), 0);
    expect(sent).toBeCloseTo(1);
  }
});

test('pace keeps the order of events', () => {
  for (const id of Object.keys(bundle.runs)) {
    for (const pattern of run(id).patterns) {
      const shown = pace(pattern, node('S'));
      for (let i = 0; i < pattern.count; i++) {
        expect(shown.end[i]).toBeGreaterThanOrEqual(shown.start[i]);
        expect(shown.duration).toBeGreaterThan(shown.end[i]);
        for (let j = 0; j < pattern.count; j++) {
          if (pattern.at[i] < pattern.at[j]) expect(shown.start[i]).toBeLessThan(shown.start[j]);
        }
        if (pattern.kind[i] === DATA) expect(pattern.end[i] - pattern.at[i]).toBe(16_000);
      }
    }
  }
});

test('the clock reaches the same place whatever the frame rate', () => {
  const play = (frame: number, frames: number) => {
    const clock = new Clock();
    clock.load(100, [], (round) => 1 + (round % 3));
    clock.toggle();
    for (let i = 0; i < frames; i++) clock.advance(frame);
    return clock.position;
  };
  expect(play(1 / 60, 1200)).toBeCloseTo(play(0.5, 40), 6);
});

test('the clock stops at the end and starts over', () => {
  const clock = new Clock();
  clock.load(3, [], () => 1);
  clock.toggle();
  clock.advance(10);
  expect([clock.position, clock.playing]).toEqual([3, false]);
  clock.toggle();
  expect([clock.position, clock.playing]).toEqual([0, true]);
});

test('jumps visit every mark in both directions', () => {
  const clock = new Clock();
  clock.load(50, [0, 30, 50].map((position) => ({ kind: 'start' as const, position, seconds: position })), () => 1);
  const visit = (direction: 1 | -1) => [1, 2, 3].map(() => (clock.jump(direction), clock.position));
  expect(visit(1)).toEqual([30, 50, 50]);
  expect(visit(-1)).toEqual([30, 0, 0]);
  clock.seek(30.5);
  clock.jump(-1);
  expect(clock.position).toBe(30);
});

test('small batteries show a decimal', () => {
  expect([1, 0.388, 0.0146, 0].map(percent)).toEqual(['100%', '39%', '1,5%', '0%']);
});

test('times read as minutes and seconds', () => {
  expect([5, 155, 1090, 2365.032].map(clockTime)).toEqual(["0'05''", "2'35''", "18'10''", "39'25''"]);
});

test.each([['50', '0.5'], ['100', '0.5'], ['200', '0.5'], ['100', '2']])(
  'the marks of %s nodes with %s J match the recorded runs',
  async (nodes, battery) => {
    let opened: Bundle;
    const names = new Set<string>();
    const scene = new LifetimeScene(async (name) => {
      names.add(name);
      return (opened = await read(name));
    });
    const clock = new Clock();
    await scene.choose('nodes', nodes);
    if (battery === '2') await scene.choose('battery', battery);
    names.clear();
    for (const { id: seed } of scene.choices[2].values) {
      await scene.choose('seed', seed);
      expect(opened!.network.positions).toHaveLength(Number(nodes) + 1);
      expect(opened!.network.e0).toBe(Number(battery));
      for (const protocol of PROTOCOLS) {
        scene.select(protocol, clock);
        const { fnd, partition } = opened!.runs[protocol.id];
        const at = Object.fromEntries(clock.marks.map((mark) => [mark.kind, mark.seconds]));
        expect(at).toMatchObject({ start: 5, death: fnd, split: partition });
        expect(clock.marks.map((mark) => mark.kind)).toEqual(['start', 'half', 'death', 'split', 'result']);
        for (const mark of clock.marks) {
          clock.seek(mark.position);
          expect(scene.seconds(clock)).toBe(Math.floor(mark.seconds / 5) * 5);
        }
      }
    }
    expect(names.size).toBe(3);
  },
  20_000,
);

test('a 2 J battery is only offered with 100 nodes', async () => {
  const scene = new LifetimeScene(read);
  await scene.choose('nodes', '50');
  await scene.choose('battery', '2');
  expect(scene.chosen('nodes')).toBe('100');
  await scene.choose('nodes', '200');
  expect(scene.chosen('battery')).toBe('0.5');
});

test('nodes die in the round of their recorded death', async () => {
  const { network, runs } = await read('lifetime-default-106');
  for (const raw of Object.values(runs)) {
    const played = new Run(raw, network);
    for (const [time, node] of raw.deaths) {
      const round = Math.floor(time / 5_000_000) - 1;
      expect(played.level(node, round)).toBeGreaterThan(0);
      expect(played.level(node, round + 0.9)).toBe(0);
    }
  }
});

test('a glide starts where it was, ends on the target, and can be interrupted', () => {
  const glide = new Glide(0.5);
  expect(glide.toward(10)).toBe(10);
  glide.begin(2);
  expect(glide.toward(10)).toBe(2);
  let before = 2;
  for (let i = 0; i < 4; i++) {
    glide.step(0.1);
    expect(glide.toward(10)).toBeGreaterThan(before);
    before = glide.toward(10);
  }
  glide.begin(before);
  expect(glide.toward(0)).toBe(before);
  glide.step(0.6);
  expect([glide.active, glide.toward(0)]).toEqual([false, 0]);
});

test('battery colours run from red through yellow to green', () => {
  expect([0, 0.5, 1].map(chargeColor)).toEqual(['#a50026', '#ffffbf', '#006837']);
  expect(chargeColor(0.05)).not.toBe(chargeColor(0.1));
});

test('choosing a protocol only swaps it with the large network', async () => {
  const scene = new LifetimeScene(read);
  await scene.open();
  const clock = new Clock();
  const order = () => (scene as unknown as { order: string[] }).order.join(' ');
  expect(order()).toBe('shortest_hop mte aodv gear_lite arpees');
  scene.select(PROTOCOLS[3], clock);
  expect(order()).toBe('gear_lite mte aodv shortest_hop arpees');
  scene.select(PROTOCOLS[3], clock);
  expect(order()).toBe('gear_lite mte aodv shortest_hop arpees');
});

test('labels follow their link, stay upright, and lie flat on steep links', () => {
  const origin = { x: 0, y: 0 };
  expect(slope(origin, { x: 10, y: 10 })).toBeCloseTo(Math.PI / 4);
  expect(slope(origin, { x: -10, y: -10 })).toBeCloseTo(Math.PI / 4);
  expect(slope(origin, { x: -10, y: 0 })).toBeCloseTo(0);
  expect(slope(origin, { x: 1, y: 10 })).toBeNull();
  expect(slope(origin, { x: 0, y: -10 })).toBeNull();
});

test('fast playback covers as many simulated seconds per second as its speed says', () => {
  for (const speed of SPEEDS) {
    const clock = new Clock();
    clock.load(1000, [], () => 1);
    Object.assign(clock, { mode: 'rounds', playing: true, speed });
    clock.advance(1);
    expect(clock.position * ROUND_SECONDS).toBeCloseTo(speed);
  }
});

test('the milestones of the packet route sit where the run changes', () => {
  const scene = new RouteScene(bundle);
  const clock = new Clock();
  const found = PROTOCOLS.map((protocol) => {
    scene.select(protocol, clock);
    expect(spacing(clock)).toBeGreaterThan(ICON);
    return clock.marks.map(({ kind, seconds }) => `${kind} ${Math.floor(seconds)}`).filter((mark) => !mark.startsWith('half'));
  });
  expect(found).toEqual([
    ['start 5', 'death 2365', 'result 2365'], ['start 5', 'death 2400', 'result 2400'], ['start 5', 'death 2395', 'result 2395'],
    ['start 5', 'turn 155', 'compare 2365', 'death 3895', 'result 3895'],
    ['start 5', 'turn 1090', 'compare 2365', 'death 3745', 'result 3745'],
  ]);
});

test('the half-battery milestone is the first round with a node at half charge', () => {
  for (const id of Object.keys(bundle.runs)) {
    const current = run(id);
    const { position } = halfway(current);
    const lowest = (round: number) => Math.min(
      ...bundle.network.positions.flatMap((_, n) => (n === bundle.network.sink ? [] : [current.level(n, round)])),
    );
    expect(lowest(position)).toBeLessThanOrEqual(0.5);
    expect(lowest(position - 1)).toBeGreaterThan(0.5);
  }
});

test('milestones at the same moment are drawn side by side', () => {
  expect(spread([0, 0.4, 0.4, 0.9], 0.05)).toEqual([0, 0.4, 0.45, 0.9]);
  expect(spread([], 0.05)).toEqual([]);
  expect(spread([0, 0.5, 0.5, 1, 1], 0.25, 1)).toEqual([0, 0.25, 0.5, 0.75, 1]);
});

test('the history of S follows its packets round by round', () => {
  for (const [id, moves] of [['shortest_hop', false], ['mte', false], ['aodv', false], ['gear_lite', true]] as const) {
    const played = run(id);
    const turns = history(played, node('S'));
    expect(changes(turns) > 0).toBe(moves);
    expect(turns[0]).toMatchObject({ round: 0, before: null, drained: null, end: 'sink' });
    for (let round = 0; round < played.rounds; round++) {
      expect(turns[turnAt(turns, round + 0.5)].path).toEqual(played.path(round, node('S')));
    }
  }
});

test('the history in a large network names drained nodes and ends with the watched one', async () => {
  const { network, runs } = await read('lifetime-default-106');
  let drained = 0;
  for (const raw of Object.values(runs)) {
    const played = new Run(raw, network);
    for (let source = 0; source < network.positions.length; source++) {
      if (source === network.sink) continue;
      const turns = history(played, source);
      expect(turns.at(-1)!.end === 'dead').toBe((played.deaths.get(source) ?? Infinity) <= played.rounds - 1);
      let route: number[] | null = null;
      for (const turn of turns) {
        if (turn.before) expect(turn.before).toEqual(route);
        if (turn.end === 'sink') route = turn.path;
        if (turn.drained === null) continue;
        drained++;
        expect(turn.before).toContain(turn.drained);
        expect(played.level(turn.drained, turn.round + 1)).toBe(0);
      }
    }
  }
  expect(drained).toBeGreaterThan(0);
});

test('a drained node on the old route is named in the round it dies', () => {
  const network = { positions: [[0, 0], [1, 0], [1, 1], [2, 0]], sink: 3, radius: 2, interval: 5, e0: 1, links: [] };
  const hop = (path: number[], at: number[]) => ({
    at, from: path.slice(0, -1), to: path.slice(1), kind: path.slice(1).map(() => DATA), owner: path.slice(1).map(() => 0),
  });
  const played = (died: number) => new Run({
    fnd: 10, partition: null, deaths: [[died, 1]], rounds: [0, 1],
    patterns: [hop([0, 1, 3], [0, 16_000]), hop([0, 2, 3], [40_000, 16_000])],
    energy: [[10_000, 0, 0], [10_000, 0, -10_000], [10_000, 0, 0]],
    choices: { round: [], chosen: [], scores: {} },
  }, network as never);
  expect(history(played(10_020_000), 0)[1]).toMatchObject({ round: 1, path: [0, 2, 3], before: [0, 1, 3], drained: 1 });
  expect(history(played(10_050_000), 0)[1].drained).toBeNull();
});

test('a dropped packet is listed but is not a change of route', () => {
  const turn = { round: 0, path: [15, 68, 100], before: null, drained: null, end: 'sink' as const };
  const dropped = { ...turn, path: [15, 68], before: [15, 68, 100], drained: 68, end: 'dropped' as const };
  expect(changes([turn, dropped, turn])).toBe(0);
  expect(stops(turn, 100)).toEqual(['15', '68', 'sink']);
  expect(notes(dropped)).toEqual(['Node 68 hết pin', 'Gói tin bị bỏ']);
  expect(stops({ ...turn, path: [15], end: 'dead' }, 100)).toEqual(['Hết pin']);
});

test('watching a node follows the chosen protocol and stops when the network changes', async () => {
  const scene = new LifetimeScene(read);
  await scene.open();
  const clock = new Clock();
  scene.select(PROTOCOLS[0], clock);
  scene.watch(9);
  const before = changes(scene.turns);
  scene.select(PROTOCOLS[3], clock);
  expect(scene.watched).toBe(9);
  expect(changes(scene.turns)).toBeGreaterThan(before);
  await scene.choose('seed', '112');
  expect([scene.watched, scene.turns]).toEqual([null, []]);
});

test('every speed rests on the last moment before the results', () => {
  for (const mode of ['packets', 'rounds'] as const) {
    const clock = new Clock();
    clock.load(10, [], () => 0.1, 2);
    Object.assign(clock, { mode, speed: 120 });
    clock.toggle();
    let rest = 0;
    for (let i = 0; i < 600 && !clock.finished; i++) {
      clock.advance(0.01);
      if (clock.position >= clock.length) rest += 0.01;
    }
    expect([clock.finished, clock.playing, clock.position]).toEqual([true, false, 12]);
    expect(rest).toBeCloseTo(1.5, 1);
  }
});

test('the results table lists the five protocols of the chosen network', async () => {
  const scene = new LifetimeScene(read);
  await scene.open();
  const { results } = scene;
  expect(results.setting).toBe('100 node, 0,5 J, seed 106');
  expect(lifespan(results)[0]).toEqual({ label: 'FND', cells: ["5'25''", "7'20''", "6'20''", "16'55''", "18'15''"] });
  expect(lifespan(results)[1].cells[0]).toBe("20'35''");
  const rows = Object.fromEntries(untilFirstDeath(results).map(({ label, cells }) => [label, cells]));
  expect(rows.PDR).toEqual(['99,14%', '99,77%', '99,89%', '99,74%', '96,73%']);
  expect(rows['Gói tin tới sink'][4]).toBe('21183 / 21900');
  expect(rows['Độ trễ'][3]).toBe('151,8 ms');
  expect(rows['Năng lượng điều khiển'].slice(1, 3)).toEqual(['0 J', '1,459 J']);
  expect(rows['Năng lượng mỗi gói tin'][0]).toBe('0,741 mJ');
  await scene.choose('battery', '2');
  expect(scene.results.setting).toBe('100 node, 2 J, seed 106');
  expect(scene.results.outcomes).not.toEqual(results.outcomes);
  expect(lifespan(new RouteScene(bundle).results)).toHaveLength(1);
});

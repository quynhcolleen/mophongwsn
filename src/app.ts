import { Clock, ROUND_SECONDS, SPEEDS, type Mode } from './lib/clock';
import { Pen } from './lib/draw';
import { clockTime, spokenTime } from './lib/format';
import { changes, notes, stops, turnAt } from './lib/history';
import { icon } from './lib/icons';
import { MARKS, spread } from './lib/marks';
import { Dissolve, Glide } from './lib/motion';
import { lifespan, untilFirstDeath, type Row } from './lib/results';
import { PROTOCOLS, type ProtocolInfo } from './lib/protocols';
import { unpack, type ProtocolId } from './lib/trace';
import { LifetimeScene } from './scenes/lifetime';
import { RouteScene } from './scenes/route';
import type { Scene } from './scenes/scene';

const find = <T extends Element>(selector: string) => document.querySelector<T>(selector)!;
const canvas = find<HTMLCanvasElement>('#stage');
const ctx = canvas.getContext('2d', { alpha: false })!;
const header = find<HTMLElement>('header');
const footer = find<HTMLElement>('footer');
const play = find<HTMLButtonElement>('#play');
const seek = find<HTMLInputElement>('#seek');
const marks = find<HTMLDivElement>('#marks');
const time = find<HTMLOutputElement>('#clock');
const protocolButtons = [...document.querySelectorAll<HTMLButtonElement>('[data-protocol]')];
const modeButtons = [...document.querySelectorAll<HTMLButtonElement>('[data-mode]')];
const stillness = matchMedia('(prefers-reduced-motion: reduce)');

const scenesBar = find<HTMLElement>('#scenes');
const choices = find<HTMLElement>('#choices');
const legends = document.querySelectorAll<HTMLElement>('.legend');
const corner = find<HTMLElement>('#corner');
const scale = find<HTMLElement>('#scale');
const record = find<HTMLElement>('#history');
const log = find<HTMLElement>('#log');
const table = find<HTMLElement>('#results');
const options = find<HTMLElement>('#options');

interface Stage {
  key: string;
  scene: Scene;
  clock: Clock;
  overview: number;
}

const bundle = (name: string) => unpack(find(`#data-${name}`).textContent!.trim());
const area = { width: 0, height: 0, unit: 1, top: 0, bottom: 0 };
const travel = new Glide(0.5);
const bar = new Glide(0.5);
const dissolve = new Dissolve(canvas, 0.35);
let speed = SPEEDS[1];
let stages: Stage[] = [];
let stage: Stage;
let protocol: ProtocolInfo = PROTOCOLS[0];
let last = 0;
let request = 0;
let shownSeconds = -1;
let shownTurn = -1;
let dismissed = false;
let tabled = false;

function wake(): void {
  if (!request) {
    last = performance.now();
    request = requestAnimationFrame(tick);
  }
}

function measure(): void {
  const ratio = Math.min(devicePixelRatio || 1, 2);
  canvas.width = Math.round(innerWidth * ratio);
  canvas.height = Math.round(innerHeight * ratio);
  dissolve.end();
  area.width = canvas.width;
  area.height = canvas.height;
  area.unit = Math.min(canvas.width / 1920, canvas.height / 1080);
  area.top = header.offsetHeight * ratio;
  area.bottom = canvas.height - footer.offsetHeight * ratio;
  wake();
}

function tick(now: number): void {
  request = 0;
  const { clock } = stage;
  const seconds = Math.max(0, Math.min((now - last) / 1000, 0.1));
  last = now;
  const wasPlaying = clock.playing;
  clock.advance(seconds);
  for (const motion of [travel, bar, dissolve]) motion.step(seconds);
  const target = clock.mode === 'rounds' ? 1 : 0;
  const step = stillness.matches ? 1 : seconds * 5;
  stage.overview = target > stage.overview
    ? Math.min(target, stage.overview + step) : Math.max(target, stage.overview - step);
  paint();
  if (wasPlaying !== clock.playing) showPlaying();
  const settling = travel.active || bar.active || dissolve.active;
  if (clock.playing || stage.overview !== target || settling) request = requestAnimationFrame(tick);
}

function barShare(): number {
  const { position, total } = stage.clock;
  return total ? bar.toward(position / total) : 0;
}

function paint(): void {
  const { clock, scene, overview } = stage;
  const moment = {
    position: Math.min(travel.toward(clock.position), clock.length),
    length: clock.length,
    playing: clock.playing || travel.active,
  };
  ctx.fillStyle = '#F8F8F8';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  scene.draw({ pen: new Pen(ctx, area.unit), overview, ...area }, moment);
  dissolve.draw(ctx);
  followHistory();
  followResults();
  const share = barShare();
  seek.value = String(share * clock.total);
  seek.style.setProperty('--done', String(share));
  const seconds = scene.seconds(moment);
  if (seconds !== shownSeconds) {
    shownSeconds = seconds;
    time.textContent = clockTime(seconds);
    seek.setAttribute('aria-valuetext', spokenTime(seconds));
  }
}

function showPlaying(): void {
  const { clock } = stage;
  play.classList.toggle('playing', clock.playing);
  play.setAttribute('aria-label', clock.playing ? 'Dừng' : 'Chạy');
}

function halt(): void {
  travel.end();
  bar.end();
  dissolve.end();
}

function leap(move: () => void): void {
  const { clock } = stage;
  const before = clock.position;
  const position = travel.toward(before);
  const share = barShare();
  move();
  if (clock.position !== before && !stillness.matches) {
    bar.begin(share);
    if (clock.mode === 'rounds' && watched() === null) travel.begin(position);
    else dissolve.begin();
  }
  showPlaying();
  wake();
}

const toggle = () => leap(() => stage.clock.toggle());
const jump = (direction: 1 | -1) => leap(() => stage.clock.jump(direction));

function step(direction: 1 | -1): void {
  const { clock } = stage;
  const { position, length, total } = clock;
  if (direction > 0) leap(() => clock.seek(position >= length ? total : Math.floor(position) + 1));
  else leap(() => clock.seek(position > length ? length : Math.ceil(position) - 1));
}

function watched(): number | null {
  return stage.scene.watched ?? null;
}

function watch(node: number | null): void {
  if (!stage.scene.watch || node === watched()) return;
  change(() => {
    stage.scene.watch!(node);
    showHistory();
    wake();
  });
}

function showHistory(): void {
  const { scene, clock } = stage;
  const node = watched();
  record.classList.toggle('open', node !== null);
  record.inert = node === null;
  shownTurn = -1;
  if (node === null) return;
  const turns = scene.turns!;
  record.querySelector('h2')!.textContent = `Node ${node}`;
  record.querySelector('span')!.textContent = `${changes(turns)} lần đổi đường`;
  log.replaceChildren(...turns.map((turn) => {
    const row = document.createElement('li');
    const button = document.createElement('button');
    button.type = 'button';
    const at = document.createElement('time');
    at.textContent = clockTime((turn.round + 1) * ROUND_SECONDS);
    const route = document.createElement('span');
    const names = stops(turn, scene.sink!);
    names.forEach((name, n) => {
      const stop = document.createElement('b');
      if (n) stop.append(icon('arrow'));
      stop.append(name);
      route.append(n ? ' ' : '', stop);
    });
    button.setAttribute('aria-label', [at.textContent, names.join(' tới '), ...notes(turn)].join(', '));
    route.classList.toggle('alert', turn.end === 'dead');
    route.append(...notes(turn).map((note) => {
      const line = document.createElement('small');
      line.textContent = note;
      return line;
    }));
    button.append(at, route);
    button.addEventListener('click', () => leap(() => {
      clock.playing = false;
      clock.seek(turn.round);
    }));
    row.append(button);
    return row;
  }));
}

function followHistory(): void {
  const { scene, clock } = stage;
  if (watched() === null) return;
  const turn = turnAt(scene.turns!, clock.position);
  if (turn === shownTurn) return;
  log.children[shownTurn]?.firstElementChild!.removeAttribute('aria-current');
  shownTurn = turn;
  const row = log.children[turn] as HTMLElement;
  row.firstElementChild!.setAttribute('aria-current', 'step');
  log.scrollTop = row.offsetTop - (log.clientHeight - row.offsetHeight) / 2;
}

function fill(body: HTMLTableSectionElement, rows: Row[], heading?: string): void {
  body.replaceChildren(...rows.map(({ label, cells }) => {
    const row = document.createElement('tr');
    const name = document.createElement('th');
    name.scope = 'row';
    name.textContent = label;
    row.append(name, ...cells.map((value, n) => {
      const cell = document.createElement('td');
      cell.dataset.column = PROTOCOLS[n].id;
      cell.textContent = value;
      return cell;
    }));
    return row;
  }));
  if (!heading) return;
  const row = body.insertRow(0);
  const name = document.createElement('th');
  name.scope = 'rowgroup';
  name.colSpan = PROTOCOLS.length + 1;
  name.textContent = heading;
  row.append(name);
}

function showResults(): void {
  const { results } = stage.scene;
  const [first, second] = table.querySelectorAll('tbody');
  table.querySelector('.heading span')!.textContent = results.setting;
  fill(first, lifespan(results));
  fill(second, untilFirstDeath(results), 'Tính từ đầu tới FND');
  for (const cell of table.querySelectorAll<HTMLElement>('[data-column]')) {
    cell.classList.toggle('current', cell.dataset.column === protocol.id);
  }
}

function followResults(): void {
  const { finished } = stage.clock;
  if (!finished) dismissed = false;
  const open = finished && !dismissed;
  if (open === tabled) return;
  tabled = open;
  document.body.classList.toggle('tabled', open);
  table.inert = !open;
}

function dismiss(): void {
  dismissed = true;
  wake();
}

function choose(next: ProtocolInfo): void {
  if (next === protocol) return;
  protocol = next;
  change(() => {
    showProtocol();
    refresh();
  });
}

function change(update: () => void): void {
  const started = Boolean(stage);
  const share = started ? barShare() : 0;
  if (started && !stillness.matches) dissolve.begin();
  travel.end();
  update();
  if (started && !stillness.matches) bar.begin(share);
}

function showProtocol(): void {
  for (const button of protocolButtons) {
    button.setAttribute('aria-pressed', String(button.dataset.protocol === protocol.id));
  }
  document.documentElement.style.setProperty('--accent', protocol.color);
}

function arrange(): void {
  const { clock } = stage;
  const buttons = [...marks.querySelectorAll('button')];
  const width = marks.clientWidth;
  const shares = clock.marks.map(({ position }) => position / clock.total);
  spread(shares, (buttons[0]?.offsetWidth ?? 0) / width, 1).forEach((share, n) => {
    buttons[n].style.setProperty('--at', String(share));
    buttons[n].style.setProperty('--tick', `${(shares[n] - share) * width}px`);
  });
}

function refresh(): void {
  const { clock, scene } = stage;
  if (clock.mode === 'packets') clock.position = Math.floor(clock.position);
  scene.select(protocol, clock);
  shownSeconds = -1;
  seek.max = String(clock.total);
  marks.replaceChildren(...clock.marks.map((mark) => {
    const { label, icon: drawing, alert } = MARKS[mark.kind];
    const button = document.createElement('button');
    button.type = 'button';
    button.append(icon(drawing));
    button.title = mark.kind === 'result' ? label : `${label}, ${clockTime(mark.seconds)}`;
    button.classList.toggle('alert', Boolean(alert));
    button.setAttribute('aria-label', mark.kind === 'result' ? label : `${label}, ${spokenTime(mark.seconds)}`);
    button.addEventListener('click', () => {
      dismissed = false;
      leap(() => clock.seek(mark.position));
    });
    return button;
  }));
  arrange();
  for (const legend of legends) legend.replaceChildren(...clock.marks.filter(({ kind }) => kind !== 'start').map(({ kind }) => {
    const { label, icon: drawing, alert } = MARKS[kind];
    const item = document.createElement('li');
    item.append(icon(drawing), label);
    item.classList.toggle('alert', Boolean(alert));
    return item;
  }));
  showHistory();
  showResults();
  showPlaying();
  wake();
}

function setMode(mode: Mode): void {
  travel.end();
  Object.assign(stage.clock, { mode, speed });
  for (const button of modeButtons) {
    const { mode: own, speed: pace = speed } = button.dataset;
    button.setAttribute('aria-pressed', String(own === mode && Number(pace) === speed));
  }
  wake();
}

function showChoices(): void {
  const { scene } = stage;
  choices.classList.toggle('open', Boolean(scene.choices));
  choices.inert = !scene.choices;
  scale.classList.toggle('open', !scene.choices);
  corner.classList.toggle('open', !scene.choices);
  if (!scene.choices) return;
  for (const button of choices.querySelectorAll<HTMLButtonElement>('button')) {
    button.setAttribute('aria-pressed', String(scene.chosen?.(button.dataset.choice!) === button.value));
  }
}

async function pick(id: string, value: string): Promise<void> {
  const { scene, clock } = stage;
  if (!scene.choose || scene.chosen!(id) === value) return;
  const start = tabled ? Infinity : 0;
  const loading = scene.choose(id, value);
  showChoices();
  await loading;
  const reset = () => {
    clock.playing = false;
    clock.position = start;
  };
  if (stage.scene !== scene) {
    reset();
    return;
  }
  change(() => {
    reset();
    refresh();
  });
}

function cycle(key: string): void {
  const { scene } = stage;
  const choice = scene.choices?.find((other) => other.key === key);
  if (!choice) return;
  const at = choice.values.findIndex(({ id }) => id === scene.chosen!(choice.id));
  pick(choice.id, choice.values[(at + 1) % choice.values.length].id);
}

function buildChoices(scene: Scene): void {
  if (!scene.choices) return;
  options.replaceChildren(...scene.choices.map(({ id, label, icon: drawing, key, values }) => {
    const group = document.createElement('div');
    group.role = 'group';
    group.setAttribute('aria-label', label);
    const name = document.createElement('span');
    name.append(icon(drawing), label);
    const row = document.createElement('div');
    row.append(...values.map((value) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = value.label;
      button.value = value.id;
      button.dataset.choice = id;
      button.setAttribute('aria-keyshortcuts', key);
      button.addEventListener('click', () => pick(id, value.id));
      return button;
    }));
    group.append(name, row);
    return group;
  }));
}

function show(key: string): void {
  const next = stages.find((other) => other.key === key);
  if (!next || next === stage) return;
  if (stage) stage.clock.playing = false;
  change(() => {
    stage = next;
    for (const button of scenesBar.querySelectorAll('button')) {
      button.setAttribute('aria-pressed', String(button.value === key));
    }
    buildChoices(stage.scene);
    showChoices();
    showProtocol();
    refresh();
    setMode(stage.clock.mode);
  });
}

function toggleFullscreen(): void {
  if (document.fullscreenElement) document.exitFullscreen();
  else document.documentElement.requestFullscreen();
}

function hasten(direction: 1 | -1): void {
  if (stage.clock.mode === 'rounds') speed = SPEEDS[SPEEDS.indexOf(speed) + direction] ?? speed;
  setMode('rounds');
}

const shortcuts: Record<string, () => void> = {
  ' ': toggle,
  arrowright: () => jump(1),
  arrowleft: () => jump(-1),
  'shift+arrowright': () => step(1),
  'shift+arrowleft': () => step(-1),
  s: () => setMode(stage.clock.mode === 'packets' ? 'rounds' : 'packets'),
  arrowup: () => hasten(1),
  arrowdown: () => hasten(-1),
  f: toggleFullscreen,
  escape: () => (tabled ? dismiss() : watch(null)),
  h: () => document.body.classList.toggle('bare'),
};
for (const item of PROTOCOLS) shortcuts[item.key] = () => choose(item);
for (const key of ['n', 'p', 'm']) shortcuts[key] = () => cycle(key);

function listen(): void {
  addEventListener('keydown', (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const key = event.key.toLowerCase();
    const action = shortcuts[event.shiftKey && key.startsWith('arrow') ? `shift+${key}` : key];
    if (!action) return;
    event.preventDefault();
    if (!event.repeat || key.startsWith('arrow')) action();
  });
  addEventListener('resize', () => {
    measure();
    arrange();
  });
  addEventListener('click', (event) => {
    if (event.detail > 0 && document.activeElement instanceof HTMLElement) document.activeElement.blur();
  });
  record.querySelector('.close')!.addEventListener('click', () => watch(null));
  table.querySelector('.close')!.addEventListener('click', dismiss);
  play.addEventListener('click', toggle);
  seek.addEventListener('input', () => {
    const { clock } = stage;
    const value = Number(seek.value);
    halt();
    clock.seek(clock.mode === 'packets' && value < clock.length ? Math.floor(value) : value);
    showPlaying();
    wake();
  });
  for (const button of modeButtons) {
    button.addEventListener('click', () => {
      speed = Number(button.dataset.speed ?? speed);
      setMode(button.dataset.mode as Mode);
    });
  }
  for (const button of protocolButtons) {
    button.addEventListener('click', () => choose(PROTOCOLS.find(({ id }) => id === button.dataset.protocol)!));
  }
  const spot = (event: MouseEvent): [number, number] => {
    const ratio = canvas.width / innerWidth;
    return [event.clientX * ratio, event.clientY * ratio];
  };
  const under = (event: MouseEvent): ProtocolId | null => stage.scene.pick?.(...spot(event)) ?? null;
  canvas.addEventListener('click', (event) => {
    const { scene } = stage;
    scene.hover?.(...spot(event));
    const node = scene.pointed ?? null;
    if (node !== null) {
      watch(node === watched() ? null : node);
      return;
    }
    const found = PROTOCOLS.find(({ id }) => id === under(event));
    if (found) choose(found);
  });
  canvas.addEventListener('pointermove', (event) => {
    if (stage.scene.hover?.(...spot(event))) wake();
    const found = under(event);
    const node = stage.scene.pointed ?? null;
    canvas.style.cursor = node !== null || (found && found !== protocol.id) ? 'pointer' : '';
  });
  canvas.addEventListener('pointerleave', () => {
    if (stage.scene.hover?.(-1, -1)) wake();
  });
}

function addStage(scene: Scene, mode: Mode): void {
  const key = String(stages.length + 1);
  const clock = new Clock();
  clock.mode = mode;
  stages.push({ key, scene, clock, overview: mode === 'rounds' ? 1 : 0 });
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = scene.title;
  button.value = key;
  button.setAttribute('aria-keyshortcuts', key);
  button.addEventListener('click', () => show(key));
  scenesBar.append(button);
  shortcuts[key] = () => show(key);
}

const lifetime = new LifetimeScene(bundle);
const [example] = await Promise.all([bundle('example'), lifetime.open()]);
addStage(new RouteScene(example), 'packets');
addStage(lifetime, 'rounds');
listen();
show('1');
measure();
document.body.classList.add('ready');

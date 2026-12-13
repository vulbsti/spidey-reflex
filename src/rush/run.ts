import { Dialogue } from './dialogue';
import type { Lane, LiveMotionIntent, PlayerActionEvent } from '../types';
import type lines from './lines.json';

export type Line = keyof typeof lines;
export type Mode = 'Story' | 'Endless' | 'Workout';
export type Challenge = 'left' | 'right' | 'center' | 'slide' | 'jump' | 'swing' | 'vault';
export type Beat = { at: number; kind: Challenge; width: number; side: number };
export type Physics = {
  jumpHeight(t: number, duration: number): number;
  swingHeight(t: number, length: number): number;
  approach(x: number, target: number, dt: number): number;
};
export const speed = 16;
export const stageNames = [
  'Midtown • The breach',
  'West Side • Crane row',
  '42nd Street • Glass canyon',
  'Uptown • The express',
  'Broadway • Signal loss',
  'Oscorp Tower • Cutoff',
];
const patterns = [
  ['L C J D R C S - L J C -', 'R D C V L C S - D J R -'],
  ['V D L C R D S - J D C -', 'D L V C R D J C S - L -'],
  ['S - R C S - L J C S - -', 'L S - D R C S - J L C -'],
  ['J L C D R C S - J D L -', 'D R V C J L C V S - R -'],
  ['L D R C S - V L J C D -', 'V R C L V C D J R S - -'],
  ['R D C J L C S - D L V -', 'J R C D L V C D S - J -'],
];
const kinds: Record<string, Challenge> = {
  L: 'left',
  C: 'center',
  R: 'right',
  D: 'slide',
  V: 'vault',
  J: 'jump',
  S: 'swing',
};
export const targets: Partial<Record<Challenge, Lane>> = { left: -1, center: 0, right: 1 };
export function phrase(n: number, mode: Mode, seed: number): Beat[] {
  const code =
    mode === 'Story' ? n % 12 : Math.floor((Math.sin(n * 97 + seed) * 0.5 + 0.5) * 11.999);
  const section = patterns[Math.floor(code / 2)][code % 2].split(' ');
  const beats: Beat[] = [];
  for (const [i, c] of section.entries()) {
    if (c === '-' || (mode === 'Workout' && n % 3 === 2 && i % 2 === 1)) continue;
    const at = n * 30 + 2.5 * (i + 1) + (n === 0 ? 1.5 : 0);
    const kind = kinds[c];
    beats.push({
      at,
      kind,
      width: kind === 'jump' ? 5.8 : kind === 'swing' ? 42 : 0,
      side: (i + n) % 2 ? 1 : -1,
    });
  }
  return beats;
}
export type Flight = {
  start: number;
  end: number;
  kind: 'swing' | 'jump';
  side: number;
  beat?: Beat;
};
export class Run {
  t = 0;
  x = 0;
  y = 0;
  lane: Lane = 0;
  intent?: LiveMotionIntent;
  flight?: Flight;
  held = false;
  duckUntil = 0;
  hits = 0;
  hearts = 3;
  streak = 0;
  best = 0;
  cleared = 0;
  miss = -10;
  lastClear = -10;
  hero = 0;
  swap = -10;
  assisted = false;
  victory = false;
  over = false;
  stage = 0;
  beats: Beat[] = [];
  index = 0;
  nextPhrase = 0;
  seed = Math.random() * 300;
  stats = { steps: 0, jumps: 0, slides: 0, swings: 0 };
  line?: Line;
  private dialogue: Dialogue;
  onSound: (sound: 'jump' | 'swing' | 'duck' | 'hit' | 'clear' | 'restore' | 'win') => void =
    () => {};
  onLine: (line: Line) => void = () => {};
  constructor(
    public physics: Physics,
    public mode: Mode,
    public duration = 360,
    attempt = 0,
  ) {
    this.dialogue = new Dialogue(attempt);
    if (mode === 'Endless') this.duration = Infinity;
    this.extend();
  }
  private extend() {
    while (this.nextPhrase * 30 < this.t + 35 && this.nextPhrase * 30 < this.duration) {
      this.beats.push(
        ...phrase(this.nextPhrase++, this.mode, this.seed).filter((b) => b.at < this.duration - 2),
      );
    }
    if (this.index > 50) {
      // Retain the last real roof boundary, including in sparse workout phrases.
      let keep = this.index - 12;
      while (keep > 0 && !this.beats[keep].width) keep--;
      this.beats.splice(0, keep);
      this.index -= keep;
    }
  }
  get next() {
    return this.beats[this.index];
  }
  get distance() {
    return this.t * speed;
  }
  get score() {
    return Math.round(this.distance) + this.cleared * 100 + this.best * 25;
  }
  get duck() {
    return !this.flight && (this.held || this.t < this.duckUntil);
  }
  get phase() {
    return this.flight ? (this.t - this.flight.start) / (this.flight.end - this.flight.start) : 0;
  }
  switchHero() {
    this.hero = 1 - this.hero;
    this.swap = this.t;
  }
  action(e: PlayerActionEvent) {
    if (this.over) return;
    if (e.kind === 'lane' && e.lane !== undefined && e.lane !== this.lane) {
      this.lane = e.lane;
      this.stats.steps++;
    }
    if (e.kind === 'duck-end') this.held = false;
    if (this.flight) return;
    if (e.kind === 'duck-start') {
      if (!this.duck) this.stats.slides++;
      this.held = true;
      this.duckUntil = this.t + 0.63;
      this.onSound('duck');
    }
    const b = this.next;
    if (e.kind === 'swing' && b?.kind === 'swing' && b.at - this.t < 1.45) {
      this.launch(b, e.hand === 'left' ? -1 : e.hand === 'right' ? 1 : b.side);
    }
    if (e.kind === 'jump') {
      this.launch(b?.kind === 'jump' && b.at - this.t <= 0.88 ? b : undefined, 1);
    }
  }
  private launch(b: Beat | undefined, side: number, rescue = false) {
    const swing = b?.kind === 'swing';
    const end = b ? b.at + b.width / speed + 0.15 : this.t + 0.79;
    this.flight = { start: this.t, end, side, kind: swing ? 'swing' : 'jump', beat: b };
    if (!rescue) {
      if (swing) this.stats.swings++;
      else this.stats.jumps++;
      this.onSound(swing ? 'swing' : 'jump');
    }
  }
  private contact(b: Beat, now: number) {
    const fresh =
      this.intent?.active && now - this.intent.timestampMs < 180 ? this.intent : undefined;
    const target = targets[b.kind];
    let ok = false;
    if (target !== undefined) {
      if (
        this.lane !== target &&
        fresh?.shiftingLaneDir &&
        target - this.lane === fresh.shiftingLaneDir
      ) {
        this.lane = target;
        this.stats.steps++;
      }
      ok = this.lane === target;
    } else if (b.kind === 'slide') {
      if (!this.duck && fresh?.isDroppingForDuck && !this.flight) {
        this.duckUntil = this.t + 0.55;
        this.stats.slides++;
      }
      ok = this.duck;
    } else if (b.kind === 'vault') {
      if (!this.flight && fresh?.isRisingForJump) this.launch(undefined, 1);
      ok = this.flight?.kind === 'jump' && this.phase < 0.89;
    } else {
      const canAssist =
        b.kind === 'jump' ? fresh?.isRisingForJump : this.assisted || fresh?.handsOverhead;
      if (this.flight?.beat !== b && canAssist)
        this.launch(b, b.side, this.assisted && b.kind === 'swing');
      ok = this.flight?.beat === b;
      if (!ok) this.launch(b, b.side, true);
    }
    if (ok) {
      this.cleared++;
      this.streak++;
      this.best = Math.max(this.streak, this.best);
      this.lastClear = this.t;
      if (this.streak % 8 === 0 && this.hearts < 3) {
        this.hearts++;
        this.onSound('restore');
      } else this.onSound('clear');
      this.dialogue.clear(this, b);
    } else {
      this.hits++;
      this.streak = 0;
      this.miss = this.t;
      this.onSound('hit');
      if (--this.hearts === 0) {
        if (this.mode === 'Workout') this.hearts = 3;
        else this.over = true;
      }
      this.dialogue.hit(this, b);
    }
  }
  tick(dt: number, now: number) {
    if (this.over) return;
    this.t = Math.min(this.duration, this.t + dt);
    this.extend();
    this.x = this.physics.approach(this.x, this.lane * 2.55, dt);
    if (this.flight && this.t >= this.flight.end) this.flight = undefined;
    const f = this.flight;
    this.y = f
      ? f.kind === 'jump'
        ? this.physics.jumpHeight(this.t - f.start, f.end - f.start)
        : this.physics.swingHeight(Math.max(0, (this.t - f.beat!.at) / (f.end - f.beat!.at)), 42) +
          Math.sin(Math.PI * this.phase) * 0.8
      : 0;
    if (this.next && this.next.at <= this.t) this.contact(this.beats[this.index++], now);
    this.stage = Math.floor((Math.min(this.duration - 0.01, this.t) % 360) / 60);
    if (!this.over && this.t >= this.duration) {
      this.over = this.victory = true;
      this.onSound('win');
    }
    this.dialogue.update(this);
  }
}

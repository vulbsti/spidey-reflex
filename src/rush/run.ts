import {
  canJump,
  finaleSeconds,
  finishMargin,
  phrase,
  preview,
  targets,
  usesCardio,
  yellow,
  type Beat,
  type Mode,
  type Pace,
} from './route';
import { matchesAction, matchesMotion, Timing } from './timing';
import { Dialogue, DialogueHistory } from './dialogue';
import type { Lane, LiveMotionIntent, PlayerActionEvent } from '../types';
import type lines from './lines.json';

export { phrase, targets, type Beat, type Challenge, type Mode } from './route';
export type Line = keyof typeof lines;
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
  readonly timing = new Timing();
  strike?: { beat: Beat; time: number; side: number; x: number };
  private buffered?: { beat: Beat; event: PlayerActionEvent };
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
  readonly cardio: boolean;
  private readonly districtSeconds: number;
  beats: Beat[] = [];
  index = 0;
  nextPhrase = 0;
  readonly seed = Math.random() * 300;
  stats = { steps: 0, jumps: 0, slides: 0, swings: 0, punches: 0 };
  line?: Line;
  private dialogue: Dialogue;
  onSound: (
    sound: 'jump' | 'swing' | 'duck' | 'smash' | 'hit' | 'clear' | 'restore' | 'win',
  ) => void = () => {};
  voiceBusy = () => false;
  onLine: (line: Line) => void = () => {};
  constructor(
    public physics: Physics,
    public mode: Mode,
    public duration = 360,
    attempt = 0,
    readonly pace: Pace = 'Cardio',
    history?: DialogueHistory,
  ) {
    this.dialogue = new Dialogue(attempt, history);
    if (mode === 'Endless') this.duration = Infinity;
    this.cardio = usesCardio(mode, pace);
    // Both chases tell the story once. Spread the approach over the timer,
    // saving the final minute for the tower. Obstacle spacing stays fixed.
    this.districtSeconds =
      this.cardio && this.duration > finaleSeconds
        ? (this.duration - finaleSeconds) / (stageNames.length - 1)
        : 60;
    this.extend();
  }
  private extend() {
    // Keep the final three-beat move. Even a late vault lands before the finish.
    while (this.nextPhrase * 30 < this.t + 35 && this.nextPhrase * 30 < this.duration) {
      this.beats.push(
        ...phrase(this.nextPhrase++, this.mode, this.seed, this.pace).filter(
          (b) => b.at <= this.duration - finishMargin,
        ),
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
  observe(i: LiveMotionIntent) {
    this.intent = i;
    const b = this.next;
    if (b && b.at - this.t <= preview && matchesMotion(b, i, this.lane))
      this.timing.motion(b, this.t);
  }
  action(e: PlayerActionEvent) {
    if (this.over) return;
    const b = this.next;
    const lead = b ? b.at - this.t : Infinity;
    if (lead <= preview) this.timing.input(b, this.t, e);
    if (e.kind === 'lane' && e.lane !== undefined && e.lane !== this.lane) {
      this.lane = e.lane;
      this.stats.steps++;
      if (lead <= preview && targets[b.kind] === this.lane) this.timing.accept(b, this.t);
    }
    if (e.kind === 'duck-end') {
      this.held = false;
      if (this.buffered?.event.kind === 'duck-start') this.buffered = undefined;
    }
    if (this.flight) {
      // A second real takeoff can precede the end of the avatar's arc. Never
      // bank inputs for a later obstacle or repeat an already matched jump.
      if (
        b &&
        this.flight.beat !== b &&
        this.flight.end - this.t <= 0.14 &&
        lead <= yellow[b.kind] + 0.1 &&
        e.kind !== 'lane' &&
        matchesAction(b, e)
      )
        this.buffered = { beat: b, event: e };
      return;
    }
    if (e.kind === 'duck-start') {
      if (!this.duck) this.stats.slides++;
      this.held = true;
      this.duckUntil = this.t + yellow.slide + 0.1;
      if (b?.kind === 'slide' && this.duckUntil >= b.at) this.timing.accept(b, this.t);
      this.onSound('duck');
    }
    if (e.kind === 'swing' && b?.kind === 'swing' && lead <= yellow.swing + 0.2) {
      this.launch(b, e.hand === 'left' ? -1 : e.hand === 'right' ? 1 : b.side);
    }
    if (e.kind === 'jump') {
      this.launch(b && canJump(b) && lead <= yellow[b.kind] + 0.1 ? b : undefined, 1);
    }
    if (e.kind === 'punch' && b?.kind === 'punch' && lead <= yellow.punch + 0.1) {
      this.smash(b, e.hand === 'left' ? -1 : 1);
    }
  }
  private smash(b: Beat, side: number, auto = false) {
    if (this.strike?.beat === b) return;
    this.strike = { beat: b, time: this.t, side, x: this.x };
    if (!auto) {
      this.stats.punches++;
      this.timing.accept(b, this.t);
    }
    this.onSound('smash');
  }
  private launch(b: Beat | undefined, side: number, rescue = false) {
    const swing = b?.kind === 'swing';
    const end =
      b?.kind === 'vault' || b?.low
        ? Math.max(this.t + 0.67, b.at + 0.3)
        : b
          ? b.at + b.width / speed + 0.15
          : this.t + 0.79;
    this.flight = { start: this.t, end, side, kind: swing ? 'swing' : 'jump', beat: b };
    if (!rescue) {
      if (b) this.timing.accept(b, this.t);
      if (swing) this.stats.swings++;
      else this.stats.jumps++;
      this.onSound(swing ? 'swing' : 'jump');
    }
  }
  // Jumping a rail can leave us centered instead of in the planned side lane.
  // Commit the following opening now, before it is drawn. No moving targets.
  private alignNextGate() {
    for (let k = this.index; k < this.beats.length; k++) {
      const gate = this.beats[k];
      if (targets[gate.kind] === undefined) continue;
      if (this.lane !== 0) gate.kind = 'center';
      else if (gate.kind === 'center') gate.kind = gate.side < 0 ? 'left' : 'right';
      return;
    }
  }
  private contact(b: Beat, now: number) {
    const i = this.intent;
    const fresh =
      i && now >= i.timestampMs && now - i.timestampMs < 180 && matchesMotion(b, i, this.lane);
    const target = targets[b.kind];
    let ok = false,
      assisted = false,
      auto = false;
    if (target !== undefined) {
      // A low rail can be vaulted without changing lanes. Never turn a
      // rising signal into a free sidestep, or credit both on the same gate.
      if (this.lane !== target && this.flight?.beat !== b && fresh) {
        if (b.low && i?.isRisingForJump) {
          this.launch(b, b.side);
        } else {
          this.lane = target;
          this.stats.steps++;
        }
        assisted = true;
      }
      ok = this.lane === target || (!!b.low && this.flight?.beat === b);
      if (ok || this.lane !== 0) this.alignNextGate();
    } else if (b.kind === 'slide') {
      if (!this.duck && fresh && !this.flight) {
        this.duckUntil = this.t + 0.55;
        this.stats.slides++;
        assisted = true;
      }
      ok = this.duck;
    } else if (b.kind === 'punch') {
      if (this.strike?.beat !== b && (this.assisted || fresh)) {
        auto = this.assisted;
        assisted = !auto;
        this.smash(b, i?.punchHand === 'left' ? -1 : 1, auto);
      }
      ok = this.strike?.beat === b;
    } else {
      if (this.flight?.beat !== b) {
        auto = this.assisted && b.kind === 'swing';
        assisted = !auto && !!fresh;
        if (auto || assisted) this.launch(b, b.side, auto);
      }
      ok = this.flight?.beat === b;
      if (!ok && b.width) this.launch(b, b.side, true);
    }
    if (assisted) this.timing.accept(b, this.t);
    this.timing.finish(
      b,
      this.t,
      !ok ? 'miss' : auto ? 'auto' : assisted ? 'motion-assist' : 'clear',
    );
    if (ok) {
      this.cleared++;
      this.streak++;
      this.best = Math.max(this.streak, this.best);
      this.lastClear = this.t;
      const restored = this.streak % 8 === 0 && this.hearts < 3;
      if (restored) {
        this.hearts++;
        this.onSound('restore');
      } else this.onSound('clear');
      this.dialogue.clear(this, b, restored);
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
    if (this.flight && this.t >= this.flight.end) {
      this.flight = undefined;
      const pending = this.buffered;
      this.buffered = undefined;
      if (pending && pending.beat === this.next && this.t <= pending.beat.at)
        this.action(pending.event);
    }
    const f = this.flight;
    this.y = f
      ? f.kind === 'jump'
        ? this.physics.jumpHeight(this.t - f.start, f.end - f.start)
        : this.physics.swingHeight(Math.max(0, (this.t - f.beat!.at) / (f.end - f.beat!.at)), 42) +
          Math.sin(Math.PI * this.phase) * 0.8
      : 0;
    if (this.next && this.next.at <= this.t) this.contact(this.beats[this.index++], now);
    const district = Math.floor(Math.min(this.t, this.duration - 0.01) / this.districtSeconds);
    this.stage = this.cardio
      ? Math.min(district, stageNames.length - 1)
      : district % stageNames.length;
    if (!this.over && this.t >= this.duration) {
      this.over = this.victory = true;
      this.onSound('win');
    }
    this.dialogue.update(this);
  }
}

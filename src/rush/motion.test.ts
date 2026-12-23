import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import type { BodySample, Lane } from '../types';
import { GestureEngine } from '../tracking/gestureEngine';
import { isJump, phrase, targets, yellow, type Beat } from './route';
import { Run, type Physics } from './run';

const wasm = new WebAssembly.Module(readFileSync('public/flight.wasm'));
const physics = new WebAssembly.Instance(wasm).exports as unknown as Physics;

// Simulated observations, not action events. The game must actually recognize
// the wind-up, takeoff and landing, the punch and retraction, etc.
function frame(timestampMs: number, lane: Lane, beat?: Beat, age = 0): BodySample {
  const ramp = (from: number, to: number) => Math.max(0, Math.min(1, (age - from) / (to - from)));
  const kind = beat?.kind;
  const target = kind ? (targets[kind] ?? lane) : lane;
  const horizontal = lane + (target - lane) * ramp(0, 0.22);
  let dy = 0;
  if (kind && isJump(kind)) {
    dy = 0.046 * (ramp(0, 0.1) - ramp(0.1, 0.17)) - 0.13 * (ramp(0.17, 0.33) - ramp(0.33, 0.58));
  }
  if (kind === 'slide') dy = 0.158 * (ramp(0, 0.19) - ramp(0.61, 0.77));
  const reach = kind === 'swing' ? 1.14 * (ramp(0, 0.26) - ramp(0.59, 0.83)) : 0;
  const jab = kind === 'punch' ? ramp(0, 0.14) - ramp(0.21, 0.37) : 0;
  return {
    timestampMs,
    detected: true,
    confidence: 0.93,
    centerX: 0.5 + horizontal * 0.175,
    centerY: 0.46 + dy,
    topY: 0.28 + dy,
    bodySpan: 0.36,
    verticalFlux: 0,
    horizontalFlux: 0,
    processMs: 5,
    armData: {
      leftWristAboveNose: reach - 0.36,
      rightWristAboveNose: -0.36,
      leftWristAboveShoulder: reach - 0.15,
      rightWristAboveShoulder: -0.15,
      leftForwardM: 0.12 + jab * 0.31,
      rightForwardM: 0.12,
      leftElbowDeg: 90 + 68 * jab,
      rightElbowDeg: 90,
      leftVisible: true,
      rightVisible: true,
    },
  };
}

// Finish each movement even when the game judges it before the player has
// landed or returned to guard. A new move starts only after its own cue.
function play(run: Run, fps: number, delay: number, reaction: number, jumpRails: boolean) {
  const g = new GestureEngine();
  g.beginCalibration(0, 300);
  for (let t = 0; t < 700; t += 20) g.process(frame(t, 0));
  let lane: Lane = 0,
    samples = 0,
    punches = 0,
    start = 0;
  let move: Beat | undefined;
  for (let tick = 0; tick <= run.duration * 90; tick++) {
    const t = tick / 90;
    if (t >= samples / fps + delay) {
      const at = samples++ / fps,
        stamp = (at + 1) * 1000;
      const b = run.next;
      if (b && b.at !== move?.at && at >= b.at - yellow[b.kind] + reaction) {
        if (move) lane = targets[move.kind] ?? lane;
        start = b.at - yellow[b.kind] + reaction;
        move = b.low && jumpRails ? { ...b, kind: 'vault' } : b;
      }
      const { actions } = g.process(frame(stamp, lane, move, at - start));
      run.observe(g.getLiveMotionIntent(stamp));
      for (const action of actions) {
        if (action.kind === 'punch') punches++;
        run.action(action);
      }
    }
    run.tick(1 / 90, (t + 1) * 1000);
  }
  expect(run.victory).toBe(true);
  expect(run.hits).toBe(0);
  expect(punches).toBe(run.stats.punches);
  const planned = Array.from({ length: run.duration / 30 }, (_, n) =>
    phrase(n, run.mode, run.seed, run.pace),
  ).flat();
  expect(run.cleared).toBe(planned.length);
  expect(run.stats).toEqual({
    jumps: planned.filter((b) => isJump(b.kind) || (jumpRails && b.low)).length,
    steps: planned.filter((b) => targets[b.kind] !== undefined && !(jumpRails && b.low)).length,
    punches: planned.filter((b) => b.kind === 'punch').length,
    slides: planned.filter((b) => b.kind === 'slide').length,
    swings: planned.filter((b) => b.kind === 'swing').length,
  });
}

it.each([15, 24, 30, 60])(
  'plays Story through the gesture engine at %i sampled frames/s',
  (fps) => {
    for (const delay of [0.05, 0.1])
      for (const reaction of [0.22, 0.32, 0.42]) {
        const r = new Run(physics, 'Story');
        play(r, fps, delay, reaction, false);
        expect(r.t).toBe(360);
        expect(r.hearts).toBe(3);
      }
  },
);

it.each([15, 24, 30, 60])('plays both Cardio rail choices at %i sampled frames/s', (fps) => {
  for (const jumpRails of [true, false])
    for (const reaction of [0.22, 0.32, 0.42]) {
      const r = new Run(physics, 'Workout', 600);
      play(r, fps, 0.1, reaction, jumpRails);
      expect(r.t).toBe(600);
    }
});

it('counts a held jab and its return to guard only once in an eight-hit set', () => {
  const run = new Run(physics, 'Workout', 600);
  const engine = new GestureEngine();
  engine.beginCalibration(0, 300);
  for (let t = 0; t < 700; t += 20) engine.process(frame(t, 0));

  // Keep the real Cardio spacing. Hold the first punch through the second
  // yellow window, then retract just as that second drone reaches the player.
  run.beats = phrase(0, 'Workout', 10).filter((b) => b.combo?.size === 8);
  expect(run.beats).toHaveLength(8);
  const [first, second] = run.beats;
  const last = run.beats[7];
  run.t = first.at - 1.5;
  while (run.t < last.at + 0.05) {
    const ms = run.t * 1000;
    const age =
      run.t < second.at - 0.12
        ? Math.min(0.2, run.t - first.at + 0.45)
        : 0.21 + (run.t - second.at + 0.12);
    const { actions } = engine.process(frame(ms, 0, first, age));
    run.observe(engine.getLiveMotionIntent(ms));
    for (const action of actions) run.action(action);
    run.tick(1 / 30, ms);
  }
  expect(run.stats.punches).toBe(1);
  expect(run.timing.entries.map((row) => row.result)).toEqual(['clear', ...Array(7).fill('miss')]);
});

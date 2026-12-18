import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import type { BodySample, Lane } from '../types';
import { GestureEngine } from '../tracking/gestureEngine';
import { isJump, phrase, targets, yellow, type Beat } from './route';
import { Run, type Physics } from './run';

const wasm = new WebAssembly.Module(readFileSync('public/flight.wasm'));
const physics = new WebAssembly.Instance(wasm).exports as unknown as Physics;
const story = Array.from({ length: 12 }, (_, n) => phrase(n, 'Story', 0)).flat();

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

it.each([15, 24, 30, 60])(
  'plays Story through the gesture engine at %i sampled frames/s',
  (fps) => {
    for (const delay of [0.05, 0.1])
      for (const reaction of [0.22, 0.32, 0.42]) {
        const g = new GestureEngine();
        g.beginCalibration(0, 300);
        for (let t = 0; t < 700; t += 20) g.process(frame(t, 0));
        const r = new Run(physics, 'Story');
        let lane: Lane = 0,
          i = 0,
          samples = 0,
          punches = 0;
        // The sampler runs independently from the game's 90 Hz physics steps.
        for (let tick = 0; tick <= 360 * 90; tick++) {
          const t = tick / 90;
          if (t >= samples / fps + delay) {
            const at = samples++ / fps,
              stamp = (at + 1) * 1000;
            const b = story[i];
            const age = b ? at - (b.at - yellow[b.kind] + reaction) : 0;
            const { actions } = g.process(frame(stamp, lane, b, age));
            r.observe(g.getLiveMotionIntent(stamp));
            for (const action of actions) {
              if (action.kind === 'punch') punches++;
              r.action(action);
            }
            if (age > 0.86) {
              lane = targets[b.kind] ?? lane;
              i++;
            }
          }
          r.tick(1 / 90, (t + 1) * 1000);
        }
        expect(r.victory).toBe(true);
        expect(r.cleared).toBe(story.length);
        expect(punches).toBe(32);
        expect(r.stats).toEqual({ jumps: 45, punches: 32, steps: 24, slides: 13, swings: 14 });
      }
  },
);

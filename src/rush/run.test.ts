import { readFileSync } from 'node:fs';
import { describe, it, expect } from 'vitest';
import type { Lane, LiveMotionIntent } from '../types';
import { Run, targets, phrase, type Physics } from './run';

const mod = new WebAssembly.Module(readFileSync('public/flight.wasm'));
const physics = new WebAssembly.Instance(mod).exports as unknown as Physics;
function advance(run: Run, to: number) {
  while (!run.over && run.t < to) run.tick(Math.min(to - run.t, 1 / 90), run.t * 1000);
}
const jump = { kind: 'jump', timestampMs: 0, source: 'webcam' } as const;
function trace(run: Run, until: number) {
  while (run.t < until && !run.over) {
    const b = run.next;
    if (!b || b.at > until) {
      advance(run, until);
      break;
    }
    advance(run, b.at - 0.36);
    const lane = targets[b.kind];
    if (lane !== undefined) run.action({ ...jump, kind: 'lane', lane });
    else if (b.kind === 'slide') run.action({ ...jump, kind: 'duck-start' });
    else if (b.kind === 'swing') run.action({ ...jump, kind: 'swing', hand: 'left' });
    else run.action(jump);
    advance(run, b.at + 0.02);
    if (b.kind === 'slide') run.action({ ...jump, kind: 'duck-end' });
    if (b.kind === 'swing' && !run.assisted) expect(run.flight?.side).toBe(-1);
  }
}
describe('C++ movement', () => {
  it('leaves the ground, drops below the deck on long swings and lands at roof height', () => {
    expect(physics.jumpHeight(0.4, 0.8)).toBeGreaterThan(2);
    expect(physics.swingHeight(0.5, 42)).toBeLessThan(-3);
    for (const p of [0, 1]) {
      expect(physics.swingHeight(p, 42)).toBe(0);
      expect(physics.jumpHeight(p, 1)).toBe(0);
    }
    expect(physics.approach(0, 2.55, 0.01)).toBeGreaterThan(0);
  });
});
describe('Blackout chase', () => {
  it('can clear the whole mission without losing hearts', () => {
    const run = new Run(physics, 'Story');
    trace(run, 360);
    expect(run.victory).toBe(true);
    expect(run.stage).toBe(5);
    expect(run.hits).toBe(0);
    expect(run.cleared).toBe(
      Array.from({ length: 12 }, (_, i) => phrase(i, 'Story', 0)).flat().length,
    );
    for (const n of Object.values(run.stats)) expect(n).toBeGreaterThan(8);
  });
  it('blocks a jump in place of a swing and lets Turbo CV bridge an arm-only gap', () => {
    for (const assisted of [true, false]) {
      const r = new Run(physics, 'Story');
      r.assisted = assisted;
      trace(r, 18.6);
      r.action(jump);
      advance(r, 19.1);
      expect(r.hits).toBe(assisted ? 0 : 1);
      expect(r.stats.swings).toBe(0);
      expect(r.flight?.kind).toBe('swing');
    }
  });
  it('never credits stale camera intent', () => {
    for (const age of [40, 300]) {
      const r = new Run(physics, 'Story');
      advance(r, 3.97);
      r.intent = {
        active: true,
        timestampMs: 4000 - age,
        shiftingLaneDir: -1 as Lane,
      } as LiveMotionIntent;
      advance(r, 4.01);
      expect(r.hits).toBe(age === 40 ? 0 : 1);
    }
  });
  it('keeps contact and airborne state intact when changing runners', () => {
    const r = new Run(physics, 'Story');
    trace(r, 19.6);
    const before = r.flight;
    r.switchHero();
    expect(r.hero).toBe(1);
    expect(r.flight).toBe(before);
    advance(r, 22);
    expect(r.y).toBe(0);
    expect(r.hits).toBe(0);
  });
  it('ends an idle story and allows a full timed workout even with misses', () => {
    const r = new Run(physics, 'Story');
    advance(r, 60);
    expect(r.over).toBe(true);
    expect(r.victory).toBe(false);
    const w = new Run(physics, 'Workout', 600);
    advance(w, 600);
    expect(w.victory).toBe(true);
    expect(w.hits).toBeGreaterThan(3);
  });
  it('endless has bounded history and stays playable past the story', () => {
    const r = new Run(physics, 'Endless');
    trace(r, 780);
    expect(r.over).toBe(false);
    expect(r.hits).toBe(0);
    expect(r.beats.length).toBeLessThan(80);
  });
});

describe('chase dialogue', () => {
  it('rotates the quip on the next attempt without changing the obstacle', () => {
    const r = new Run(physics, 'Story', 360, 1);
    advance(r, 4.1);
    expect(r.line).toBe('mGlider2');
  });
  it('reacts to the actual hit with the current hero', () => {
    const r = new Run(physics, 'Story');
    const played: string[] = [];
    r.onLine = (id) => played.push(id);
    advance(r, 4.1); // glider
    r.switchHero();
    advance(r, 9.05); // missed short gap
    expect(played).toEqual(['mGlider', 'gGap']);
    advance(r, 11.6);
    expect(r.over).toBe(true);
    expect(r.line).toBe('gArm');
  });
  it('saves the comeback for a successful duck and leaves space for the response', () => {
    const clean = new Run(physics, 'Story');
    const hit = new Run(physics, 'Story');
    trace(clean, 12.6);
    trace(hit, 10);
    expect(hit.line).toBe('ock1');
    advance(hit, 12.6);
    expect(clean.line).toBe('mMath');
    expect(hit.line).toBe('mArm');
  });
  it('has voice clips for the entire script and plays both villains during a clean mission', async () => {
    const { default: script } = await import('./lines.json');
    for (const id of Object.keys(script)) {
      expect(readFileSync('src/rush/vo/' + id + '.mp3').length).toBeGreaterThan(1000);
    }
    const run = new Run(physics, 'Story');
    const log: { at: number; speaker: string; id: string }[] = [];
    run.onLine = (id) => log.push({ at: run.t, speaker: script[id][0], id });
    trace(run, 360);
    expect(new Set(log.map((l) => l.speaker))).toEqual(
      new Set(['Miles', 'Gwen', 'Goblin', 'Octavius']),
    );
    expect(log.map((l) => l.id)).toEqual(
      expect.arrayContaining(['crane', 'canyon', 'train', 'broadway', 'tower']),
    );
    for (let i = 1; i < log.length; i++)
      expect(log[i].at - log[i - 1].at).toBeGreaterThanOrEqual(2.74);
  });
});

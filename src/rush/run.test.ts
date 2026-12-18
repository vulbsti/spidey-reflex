import { readFileSync } from 'node:fs';
import { describe, it, expect } from 'vitest';
import type { Lane, LiveMotionIntent } from '../types';
import { isJump, yellow, type Beat } from './route';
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
    else if (b.kind === 'punch')
      run.action({ ...jump, kind: 'punch', hand: b.pair === 2 ? 'right' : 'left' });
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
    expect(r.line).toBe('gSave');
  });
  it('saves the comeback for a successful vault and leaves space for the response', () => {
    const clean = new Run(physics, 'Story');
    const hit = new Run(physics, 'Story');
    trace(clean, 15.1);
    trace(hit, 12.1);
    expect(hit.line).toBe('ock1');
    advance(hit, 15.1);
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

describe('Cardio route', () => {
  const story = Array.from({ length: 12 }, (_, n) => phrase(n, 'Story', 0)).flat();
  it('plays the rehearsed minute at its original timestamps, then varies the effort', () => {
    const first = story.filter((b) => b.at < 60);
    expect(first.map((b) => b.at)).toEqual([
      4, 6.5, 9, 11.5, 14, 16.5, 19, 24, 26.5, 29, 32.5, 35, 37.5, 40, 42.5, 45, 47.5, 52.5, 55,
      57.5,
    ]);
    expect(first.map((b) => b.kind).join(' ')).toBe(
      'left center jump punch vault slide swing jump punch vault right center jump vault punch slide swing jump punch vault',
    );
    expect(story.filter((b) => isJump(b.kind))).toHaveLength(45);
    expect(story.filter((b) => b.pair === 1)).toHaveLength(6);
    expect(story.find((b) => b.pair)?.at).toBeGreaterThan(180);
  });
  it('leaves recovery time even across shuffled phrase boundaries', () => {
    for (const mode of ['Story', 'Endless', 'Workout'] as const) {
      for (const pace of ['Steady', 'Cardio'] as const) {
        const route = Array.from({ length: 60 }, (_, n) => phrase(n, mode, 17, pace)).flat();
        let lane = 0;
        for (let i = 0; i < route.length; i++) {
          const b = route[i],
            prev = route[i - 1];
          const target = targets[b.kind];
          if (target !== undefined) {
            expect(Math.abs(lane - target)).toBe(1);
            lane = target;
          }
          if (!prev) continue;
          const gap = b.at - prev.at;
          if (b.pair === 2) {
            expect(prev.pair).toBe(1);
            expect(gap).toBe(1.25);
          } else if (prev.kind === 'swing') expect(gap).toBeGreaterThanOrEqual(5);
          else if (prev.kind === 'slide' && isJump(b.kind)) expect(gap).toBeGreaterThanOrEqual(2);
          else expect(gap).toBeGreaterThanOrEqual(1.875);
        }
      }
    }
  });
  it('finishes a 30-minute workout at both intensities with fewer jumps on Steady', () => {
    const run = new Run(physics, 'Workout', 1800);
    const easy = new Run(physics, 'Workout', 1800, 0, 'Steady');
    for (const r of [run, easy]) {
      trace(r, 1800);
      expect(r.hits).toBe(0);
      expect(r.victory).toBe(true);
    }
    expect(easy.stats.jumps).toBeLessThan(run.stats.jumps);
  });
});

describe('Contact windows', () => {
  function encounter(kind: Beat['kind']) {
    const r = new Run(physics, 'Story');
    r.beats = [{ kind, at: 2, width: kind === 'jump' ? 5.8 : 0, side: 1 }];
    return r;
  }
  it('honors the same yellow interval and early margin for a gap and a low arm', () => {
    expect(yellow.jump).toBe(yellow.vault);
    for (const kind of ['jump', 'vault'] as const) {
      for (const lead of [0.95, 0.9, 0.81, 0.75, 0.65, 0.15, 0.01]) {
        const r = encounter(kind);
        advance(r, 2 - lead);
        r.action(jump);
        advance(r, 2.02);
        expect(r.hits).toBe(lead > 0.91 ? 1 : 0);
        advance(r, 2.8);
        expect(r.flight).toBeUndefined();
      }
    }
  });
  it('queues a second takeoff just before touching down, never a repeated matched jump', () => {
    const r = encounter('vault');
    advance(r, 0.82);
    r.action(jump);
    advance(r, 1.51);
    r.action(jump);
    advance(r, 1.7);
    expect(r.stats.jumps).toBe(2);
    advance(r, 2.22);
    r.action(jump);
    advance(r, 2.6);
    expect(r.hits).toBe(0);
    expect(r.stats.jumps).toBe(2);
  });
  it('locks one immediate hit to its own drone, even if the hero changes', () => {
    for (const hand of ['left', 'right'] as const) {
      const r = encounter('punch');
      r.beats.push({ ...r.next, at: 3.25 });
      const sounds: string[] = [];
      r.onSound = (s) => sounds.push(s);
      advance(r, 1.35);
      const jab = { ...jump, kind: 'punch', hand } as const;
      r.action(jab);
      expect(r.strike?.side).toBe(hand === 'left' ? -1 : 1);
      expect(sounds).toEqual(['smash']);
      r.switchHero();
      r.action(jab);
      advance(r, 3.27);
      expect(r.cleared).toBe(1);
      expect(r.stats.punches).toBe(1);
      expect(r.hits).toBe(1);
      expect(r.timing.entries.map((e) => [e.acceptedMs, e.result])).toEqual([
        [-650, 'clear'],
        [undefined, 'miss'],
      ]);
    }
  });
  it('rejects early punches, sidesteps on a drone and punches on a rider', () => {
    for (const kind of ['punch', 'left'] as const) {
      const r = encounter(kind);
      advance(r, 1.1);
      r.action({ ...jump, kind: 'punch' });
      advance(r, 1.71);
      if (kind === 'punch') r.action({ ...jump, kind: 'lane', lane: 1 });
      else r.action({ ...jump, kind: 'punch' });
      advance(r, 2.05);
      expect(r.hits).toBe(1);
      expect(r.stats.punches).toBe(0);
    }
  });
  it('credits fresh strikes only, and never reports an automatic smash as a real punch', () => {
    for (const mode of ['fresh', 'old', 'overhead', 'auto']) {
      const r = encounter('punch');
      advance(r, 1.95);
      r.assisted = mode === 'auto';
      r.observe({
        active: true,
        timestampMs: mode === 'old' ? 1600 : 1950,
        isPunchingForward: true,
        punchHand: 'left',
        handsOverhead: mode === 'overhead',
      } as LiveMotionIntent);
      advance(r, 2.01);
      expect(r.stats.punches).toBe(mode === 'fresh' ? 1 : 0);
      expect(r.timing.entries[0].result).toBe(
        mode === 'auto' ? 'auto' : mode === 'fresh' ? 'motion-assist' : 'miss',
      );
    }
  });
});

describe('Local timing report', () => {
  it('keeps input time distinct from motion, acceptance and contact', () => {
    const r = new Run(physics, 'Story');
    const b = r.next;
    r.timing.cue(b, 2.2, false);
    r.timing.cue(b, 2.85, true);
    advance(r, 3.52);
    r.observe({ active: true, shiftingLaneDir: -1, timestampMs: 3520 } as LiveMotionIntent);
    advance(r, 3.6);
    r.action({ ...jump, kind: 'lane', lane: -1, source: 'keyboard' });
    advance(r, 4.01);
    expect(r.timing.entries[0]).toMatchObject({
      kind: 'left',
      targetSec: 4,
      cueMs: -1800,
      yellowMs: -1150,
      intentMs: -480,
      inputMs: -400,
      acceptedMs: -400,
      result: 'clear',
    });
    expect(r.timing.entries[0].sampleToHandlerMs).toBeUndefined();
    expect(r.timing.entries[0].judgedMs).toBeGreaterThanOrEqual(0);
    advance(r, 6.6);
    expect(r.timing.entries[1].result).toBe('miss');
    expect(r.timing.entries[1].acceptedMs).toBeUndefined();
  });
  it('bounds the history even when an endless player never misses', () => {
    const r = new Run(physics, 'Endless');
    for (let i = 0; i < 1050; i++) r.timing.finish({ ...r.next, at: i }, i, 'clear');
    expect(r.timing.entries).toHaveLength(1024);
    expect(r.timing.entries[0].targetSec).toBe(26);
  });
});

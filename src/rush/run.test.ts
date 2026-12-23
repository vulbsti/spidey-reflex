import { readFileSync } from 'node:fs';
import { describe, it, expect } from 'vitest';
import type { Lane, LiveMotionIntent } from '../types';
import { canJump, isJump, yellow, type Beat } from './route';
import { Run, targets, phrase, type Physics, type Line } from './run';
import { Dialogue, DialogueHistory } from './dialogue';
import duration from './durations.json';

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
      run.action({
        ...jump,
        kind: 'punch',
        hand: b.combo && b.combo.hit % 2 === 0 ? 'right' : 'left',
      });
    else run.action(jump);
    advance(run, b.at + 0.02);
    if (b.kind === 'slide') run.action({ ...jump, kind: 'duck-end' });
    if (b.kind === 'swing' && !run.assisted) expect(run.flight?.side).toBe(-1);
  }
}
// A short, fixed sequence for isolated timing and dialogue checks. Live Story
// now shuffles its opening boxing set, while Endless retains these timestamps.
function drill(attempt = 0) {
  const r = new Run(physics, 'Story', 360, attempt);
  r.beats = phrase(0, 'Endless', 0);
  return r;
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
      Array.from({ length: 12 }, (_, i) => phrase(i, 'Story', run.seed)).flat().length,
    );
    expect(run.stats.steps).toBe(24);
    expect(run.stats.swings).toBe(8);
    expect(run.stats.jumps).toBeGreaterThan(45);
    expect(run.stats.slides).toBeGreaterThan(30);
  });
  it('blocks a jump in place of a swing and lets Turbo CV bridge an arm-only gap', () => {
    for (const assisted of [true, false]) {
      const r = drill();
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
      const r = drill();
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
    const r = drill();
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
    const r = drill(1);
    advance(r, 4.1);
    expect(r.line).toBe('mGlider2');
  });
  it('reacts to the actual hit with the current hero', () => {
    const r = drill();
    const played: string[] = [];
    r.onLine = (id) => played.push(id);
    advance(r, 4.1); // glider
    r.switchHero();
    advance(r, 9.05); // missed short gap
    expect(played).toEqual(['mGlider', 'gLow']);
    advance(r, 11.6);
    expect(r.over).toBe(true);
    expect(r.line).toBe('gDrone');
  });
  it('saves the comeback for a successful vault and leaves space for the response', () => {
    const clean = drill();
    const hit = drill();
    trace(clean, 15.1);
    trace(hit, 12.1);
    expect(hit.line).toBe('ock1');
    advance(hit, 15.1);
    expect(clean.line).toBe('mMath');
    expect(hit.line).toBe('mArm');
  });
  it('has voice clips for the entire script and plays both villains during a clean mission', async () => {
    const { default: script } = await import('./lines.json');
    expect(Object.keys(duration).sort()).toEqual(Object.keys(script).sort());
    expect(Object.values(script).every(([, text]) => !text.includes('['))).toBe(true);
    expect(Object.values(duration).every((seconds) => seconds > 0 && seconds < 5)).toBe(true);
    const opening: Line[] = ['screen', 'wave', 'grid', 'drain', 'mission', 'go'];
    expect(opening.reduce((sum, id) => sum + duration[id] + 0.18, 0.06)).toBeLessThan(16);
    for (const id of Object.keys(script)) {
      expect(readFileSync('src/rush/vo/' + id + '.mp3').length).toBeGreaterThan(1000);
    }
    const run = new Run(physics, 'Story');
    // This shuffled route leaves room for both setups and their callbacks.
    run.beats = Array.from({ length: 12 }, (_, i) => phrase(i, 'Story', 9)).flat();
    run.nextPhrase = 12;
    const log: { at: number; speaker: string; id: Line }[] = [];
    run.onLine = (id) => log.push({ at: run.t, speaker: script[id][0], id });
    trace(run, 360);
    expect(new Set(log.map((l) => l.speaker))).toEqual(
      new Set(['Miles', 'Gwen', 'Goblin', 'Octavius']),
    );
    expect(log.map((l) => l.id)).toEqual(
      expect.arrayContaining(['crane', 'canyon', 'train', 'broadway', 'tower']),
    );
    for (let i = 1; i < log.length; i++) {
      const previous = log[i - 1];
      expect(log[i].at - previous.at).toBeGreaterThanOrEqual(duration[previous.id]);
    }
    const ids = log.map((entry) => entry.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.length).toBeGreaterThanOrEqual(30);
    for (const [setup, payoff] of [
      ['bugle3', 'fridge1'],
      ['band3', 'drums1'],
    ] as const) {
      const start = log.find((entry) => entry.id === setup)!;
      const callback = log.find((entry) => entry.id === payoff)!;
      expect(callback.at - start.at).toBeGreaterThan(45);
    }
  });
  it('keeps at least eight intervening lines even across immediate retries', () => {
    const history = new DialogueHistory();
    const log: Line[] = [];
    for (let i = 0; i < 10; i++) {
      const run = new Run(physics, 'Story', 360, i, 'Cardio', history);
      run.onLine = (id) => log.push(id);
      advance(run, 13);
      if (run.line) log.push(run.line); // terminal hit plays on the finish screen
    }
    expect(log.length).toBeGreaterThan(10);
    log.forEach((id, i) => expect(log.slice(Math.max(0, i - 8), i)).not.toContain(id));
  });
  it.each([0, 1])('keeps the full Cardio route varied for hero %i', (hero) => {
    const run = new Run(physics, 'Workout', 1800);
    run.hero = hero;
    const log: Line[] = [];
    run.onLine = (id) => log.push(id);
    trace(run, 1800);
    expect(run.hits).toBe(0);
    expect(new Set(log).size).toBeGreaterThan(40);
    log.forEach((id, i) => expect(log.slice(Math.max(0, i - 8), i)).not.toContain(id));
  });
  it('saves the band invitation for a complete, unassisted double', () => {
    const r = new Run(physics, 'Workout');
    const d = new Dialogue(0);
    const double: Beat = { at: 20, kind: 'punch', width: 0, side: 1, combo: { hit: 2, size: 2 } };
    r.t = 20;
    r.streak = 1;
    d.clear(r, double);
    expect(r.line).toBeUndefined();
    r.streak = 2;
    r.assisted = true;
    d.clear(r, double);
    expect(r.line).toBeUndefined();
    r.assisted = false;
    d.clear(r, double);
    expect(r.line).toBe('band1');
  });
  it('keeps the last-life check-in quick in Story', () => {
    const r = new Run(physics, 'Story');
    const d = new Dialogue(0);
    r.t = 40;
    r.hearts = 1;
    r.streak = 3;
    d.clear(r, { at: 40, kind: 'slide', width: 0, side: 1 });
    expect(r.line).toBe('breath1');
    r.t += duration.breath1 + 0.16;
    d.update(r);
    expect(r.line).toBe('breath2');
    r.t += duration.breath2 + 0.16;
    d.update(r);
    expect(r.line).toBe('breath3');
  });
  it.each([0, 1])(
    'spaces out missed sets without last-life dialogue in Workout for hero %i',
    (hero) => {
      const r = new Run(physics, 'Workout', 600);
      r.hero = hero;
      const hits: number[] = [];
      const log: Line[] = [];
      r.onLine = (id) => {
        log.push(id);
        if (r.miss === r.t) hits.push(r.t);
      };
      advance(r, 600);
      expect(hits.length).toBeGreaterThan(10);
      for (let i = 1; i < hits.length; i++)
        expect(hits[i] - hits[i - 1]).toBeGreaterThanOrEqual(12);
      expect(log.some((id) => /^(breath|mami|[mg]Low)/.test(id))).toBe(false);
      const d = new Dialogue(0);
      const fresh = new Run(physics, 'Workout');
      fresh.hero = hero;
      fresh.hearts = 1;
      fresh.streak = 4;
      fresh.t = 25;
      d.clear(fresh, { at: 25, kind: 'swing', side: 1, width: 42 });
      expect(fresh.line).toBe(hero ? 'photo1' : 'physics1');
    },
  );
  it('waits for late audio and drops interrupted callbacks', () => {
    const run = new Run(physics, 'Workout');
    const dialogue = new Dialogue(0);
    const log: Line[] = [];
    run.onLine = (id) => log.push(id);
    const swing: Beat = { at: 20, kind: 'swing', width: 42, side: 1 };
    run.t = 20;
    run.streak = 1;
    dialogue.clear(run, swing);
    expect(log).toEqual(['physics1']);
    run.t += duration.physics1 + 0.2;
    run.voiceBusy = () => true;
    dialogue.update(run);
    expect(log).toHaveLength(1);
    run.voiceBusy = () => false;
    dialogue.update(run);
    expect(log[1]).toBe('physics2');
    const drone: Beat = { at: 50, kind: 'punch', width: 0, side: 1, combo: { hit: 2, size: 2 } };
    run.t = 50;
    run.streak = 2;
    dialogue.clear(run, drone);
    expect(log[2]).toBe('band1');
    run.t += 0.5;
    dialogue.hit(run, swing);
    run.t += 4;
    dialogue.update(run);
    run.t = 120;
    run.streak = 4;
    dialogue.clear(run, swing);
    expect(log).not.toContain('band2');
    expect(log).not.toContain('drums1');
  });
});

describe('Cardio route', () => {
  it('gives Story the same six minutes as Cardio for the same seed', () => {
    const openings = new Set<number>();
    for (let seed = 0; seed < 32; seed++) {
      const story = Array.from({ length: 12 }, (_, n) => phrase(n, 'Story', seed)).flat();
      const cardio = Array.from({ length: 12 }, (_, n) => phrase(n, 'Workout', seed)).flat();
      expect(story).toEqual(cardio);
      expect(story.slice(0, 3).map((b) => [b.kind, b.at])).toEqual([
        ['jump', 2.5],
        ['slide', 4.375],
        ['punch', 6.25],
      ]);
      const sets = story.filter((b) => b.combo?.hit === 1).map((b) => b.combo!.size);
      expect(sets).toHaveLength(8);
      expect([...sets.slice(0, 7)].sort()).toEqual([2, 3, 4, 5, 6, 7, 8]);
      expect(sets[7]).not.toBe(sets[6]);
      openings.add(sets[0]);
    }
    expect(openings.size).toBe(7);
  });
  it('retains three lives in Story and replenishes them in Workout', () => {
    for (const mode of ['Story', 'Workout'] as const) {
      const r = new Run(physics, mode, mode === 'Story' ? 360 : 600);
      expect(r.hearts).toBe(3);
      advance(r, 6.3);
      expect(r.hits).toBe(3);
      expect(r.hearts).toBe(mode === 'Story' ? 0 : 3);
      expect(r.over).toBe(mode === 'Story');
    }
  });
  it.each([360, 600, 1200, 1800])(
    'reaches the tower once in the last minute of a %is chase',
    (duration) => {
      const r = new Run(physics, duration === 360 ? 'Story' : 'Workout', duration);
      const chapters = ['crane', 'canyon', 'train', 'broadway', 'tower'];
      const heard: string[] = [];
      r.onLine = (line) => {
        if (chapters.includes(line)) heard.push(line);
      };
      trace(r, duration - 60.1);
      expect(r.stage).toBe(4);
      expect(heard).not.toContain('tower');
      trace(r, duration);
      expect(r.stage).toBe(5);
      expect(heard).toEqual(chapters);
      expect(r.victory).toBe(true);
    },
  );
  it('keeps the relaxed Steady and legacy Endless schedules', () => {
    const steady = Array.from({ length: 20 }, (_, n) => phrase(n, 'Workout', 4, 'Steady')).flat();
    expect(steady.some((b) => b.combo)).toBe(false);
    const opening = phrase(0, 'Endless', 4);
    expect(opening.map((b) => b.at)).toEqual([4, 6.5, 9, 11.5, 14, 16.5, 19, 24, 26.5, 29]);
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
          if (b.combo && b.combo.hit > 1) {
            expect(prev.combo?.hit).toBe(b.combo.hit - 1);
            expect(gap).toBe(1.25);
          } else if (prev.kind === 'swing') expect(gap).toBeGreaterThanOrEqual(5);
          else if (prev.kind === 'slide' && isJump(b.kind)) expect(gap).toBeGreaterThanOrEqual(2);
          else expect(gap).toBeGreaterThanOrEqual(1.875);
        }
      }
    }
  });
  it('keeps Cardio busy on foot and gives each landing or stand-up room', () => {
    // Exercise every cycle boundary, including the last contact on each timer.
    for (let seed = 0; seed < 16; seed++) {
      const beats = Array.from({ length: 60 }, (_, n) => phrase(n, 'Workout', seed)).flat();
      for (const duration of [360, 600, 1200, 1800]) {
        const route = beats.filter((b) => b.at < duration);
        const margin = duration - route[route.length - 1].at;
        expect(margin).toBeGreaterThanOrEqual(1.875);
        expect(margin).toBeLessThanOrEqual(2.5);
        expect(route.filter((b) => isJump(b.kind)).length).toBeGreaterThan(duration * 0.13);
        expect(route.filter((b) => b.kind === 'slide').length).toBeGreaterThan(duration * 0.09);
      }
      const normal = new Set<number>();
      const afterDuck = new Set<number>();
      for (let k = 1; k < beats.length; k++) {
        const b = beats[k],
          previous = beats[k - 1];
        const gap = b.at - previous.at;
        if (previous.kind === 'swing' || (b.combo && b.combo.hit > 1)) continue;
        normal.add(gap);
        if (previous.kind === 'slide' && canJump(b)) afterDuck.add(gap);
      }
      expect(normal).toEqual(new Set([1.875, 2.5]));
      expect(afterDuck).toEqual(new Set([2.5]));
    }
  });
  it('fits complete sets of two through eight between neighboring moves', () => {
    for (let seed = 0; seed < 8; seed++) {
      const beats = Array.from({ length: 60 }, (_, n) => phrase(n, 'Workout', seed)).flat();
      const sizes = new Set<number>();
      for (let i = 0; i < beats.length; i++) {
        if (beats[i].kind !== 'punch') continue;
        const first = i;
        while (beats[i + 1]?.kind === 'punch') i++;
        const size = i - first + 1;
        sizes.add(size);
        expect(beats[first].at - beats[first - 1].at).toBeGreaterThanOrEqual(1.875);
        expect(beats[i + 1].at - beats[i].at).toBeGreaterThanOrEqual(1.875);
        for (let j = first; j <= i; j++) {
          expect(beats[j].combo).toEqual({ hit: j - first + 1, size });
          expect(beats[j].at - beats[first].at).toBe((j - first) * 1.25);
        }
      }
      expect(sizes).toEqual(new Set([2, 3, 4, 5, 6, 7, 8]));
    }
  });
  it('does not bank a second jab, and can recover on the third after missing the middle', () => {
    const r = new Run(physics, 'Workout', 600);
    // Use an explicit triple so this still exercises a miss on a real middle hit.
    r.beats = phrase(0, 'Workout', 11);
    const set = r.beats.filter((b) => b.combo?.size === 3);
    expect(set).toHaveLength(3);
    trace(r, set[0].at - 1);
    const punch = { ...jump, kind: 'punch', hand: 'left' } as const;
    const count = r.stats.punches;
    advance(r, set[0].at - 0.45);
    r.action(punch);
    advance(r, set[0].at - 0.1);
    r.action({ ...punch, hand: 'right' });
    advance(r, set[2].at - 0.35);
    r.action(punch);
    advance(r, set[2].at + 0.02);
    expect(r.stats.punches - count).toBe(2);
    expect(r.timing.entries.slice(-3).map((e) => e.combo)).toEqual(set.map((b) => b.combo));
    expect(r.timing.entries.slice(-3).map((e) => e.result)).toEqual(['clear', 'miss', 'clear']);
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
    expect(yellow.jump).toBe(yellow.slide);
    for (const kind of ['jump', 'vault'] as const) {
      for (const lead of [1.01, 0.99, 0.9, 0.75, 0.65, 0.15, 0.01]) {
        const r = encounter(kind);
        advance(r, 2 - lead);
        r.action(jump);
        advance(r, 2.02);
        expect(r.hits).toBe(lead > 1 ? 1 : 0);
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
  it('clears an amber rail by stepping or jumping, never a rider by jumping', () => {
    for (const kind of ['left', 'right', 'center'] as const) {
      for (const low of [false, true]) {
        for (const leap of [false, true]) {
          const r = encounter(kind);
          const b = r.next;
          b.low = low;
          if (kind === 'center') r.lane = -1;
          const before = r.lane;
          // Rails must accept a jump for the entire yellow lane cue.
          advance(r, 2 - yellow[kind]);
          r.action(leap ? jump : { ...jump, kind: 'lane', lane: targets[kind] });
          advance(r, 2.01);
          const pass = low || !leap;
          expect(r.cleared).toBe(Number(pass));
          expect(r.hits).toBe(Number(!pass));
          expect(r.lane).toBe(leap ? before : targets[kind]);
          expect(r.stats.steps).toBe(leap ? 0 : 1);
          expect(r.timing.entries[0]).toMatchObject({
            gate: low ? 'rail' : 'rider',
            result: pass ? 'clear' : 'miss',
          });
          if (pass) expect(r.timing.entries[0].inputKind).toBe(leap ? 'jump' : 'lane');
          else expect(r.timing.entries[0].acceptedMs).toBeUndefined();
        }
      }
    }
  });
  it('assists a fresh takeoff only over a rail, without moving the runner sideways', () => {
    for (const low of [true, false]) {
      for (const fresh of [true, false]) {
        const r = encounter('left');
        r.next.low = low;
        advance(r, 1.98);
        r.observe({
          active: true,
          isRisingForJump: true,
          timestampMs: fresh ? 1980 : 1600,
        } as LiveMotionIntent);
        advance(r, 2.01);
        expect(r.timing.entries[0].result).toBe(low && fresh ? 'motion-assist' : 'miss');
        expect(r.lane).toBe(0);
        expect(r.stats.steps).toBe(0);
        expect(r.stats.jumps).toBe(low && fresh ? 1 : 0);
      }
    }
  });
  it('preserves one-step openings and their times as the player mixes jumps and dodges', () => {
    const r = new Run(physics, 'Workout', 600);
    let rails = 0;
    while (!r.over && r.next) {
      const b = r.next;
      const target = targets[b.kind];
      if (target === undefined) {
        trace(r, b.at);
        continue;
      }
      expect(Math.abs(target - r.lane)).toBe(1);
      const label = b.kind;
      advance(r, b.at - 0.4);
      if (b.low && rails++ % 2 === 0) r.action(jump);
      else r.action({ ...jump, kind: 'lane', lane: target });
      expect(b.kind).toBe(label);
      advance(r, b.at + 0.01);
    }
    expect(rails).toBeGreaterThan(5);
    expect(r.hits).toBe(0);
    expect(r.timing.entries.map((b) => b.targetSec)).toEqual(
      Array.from({ length: 20 }, (_, n) => phrase(n, 'Workout', r.seed))
        .flat()
        .map((b) => b.at),
    );
  });
  it('does not bank a duck or a takeoff for a separate obstacle', () => {
    for (const kind of ['left', 'slide'] as const) {
      const r = encounter(kind);
      r.next.low = kind === 'left';
      advance(r, 2 - yellow[kind] - 0.15);
      if (kind === 'left') r.action(jump);
      else {
        r.action({ ...jump, kind: 'duck-start' });
        r.action({ ...jump, kind: 'duck-end' });
      }
      advance(r, 2.01);
      expect(r.hits).toBe(1);
    }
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
    const r = drill();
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

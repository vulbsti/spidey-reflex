import { afterEach, expect, it, vi } from 'vitest';
import { Music } from './music';
import type { Run } from './run';

const frames = Math.round((40 * 4 * 60 * 32000) / 104);
const seconds = frames / 32000;

async function prepare(lengths = [frames, frames]) {
  vi.stubGlobal('fetch', async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(0) }));
  vi.stubGlobal(
    'OfflineAudioContext',
    class {
      async decodeAudioData() {
        const length = lengths.shift()!;
        return { length, duration: length / 32000 };
      }
    },
  );
  const music = new Music();
  await music.prepare();
  return music;
}

afterEach(() => vi.unstubAllGlobals());

it.each([360, 600, 1200, 1800])(
  'lines up both chase layers through the last minute of a %is run',
  async (duration) => {
    const music = await prepare();
    const starts: number[][] = [];
    const context = {
      currentTime: 5,
      createBufferSource: () => ({
        context,
        loop: false,
        loopStart: 0,
        connect: (target: GainNode) => target,
        start(when: number, offset: number) {
          expect(this.loop).toBe(true);
          starts.push([when, offset, this.loopStart]);
        },
        stop: vi.fn(),
      }),
      createGain: () => ({
        connect: vi.fn(),
        disconnect: vi.fn(),
        gain: { setTargetAtTime: vi.fn() },
      }),
    };
    const bus = { context } as unknown as GainNode;
    const run = {
      t: 100,
      duration,
      mode: duration === 360 ? 'Story' : 'Workout',
      pace: 'Cardio',
      stage: 1,
    } as Run;
    expect(music.play(bus, run, false)).toBe(true);
    music.play(bus, run, false);
    expect(starts).toHaveLength(2);
    expect(starts[0]).toEqual(starts[1]);
    expect(starts[0][1]).toBeCloseTo(100 - seconds);
    run.t = duration - 60;
    music.play(bus, run, true);
    expect(starts[2]).toEqual(starts[3]);
    expect(starts[2][1]).toBeCloseTo(seconds - 60);
    expect(starts[2][2]).toBe(0);
    music.stop();
    run.t += 23;
    music.play(bus, run, true);
    expect(starts[4]).toEqual(starts[5]);
    expect(starts[4][1]).toBeCloseTo(seconds - 37);
  },
);
it('keeps the fallback if the layers drift or still contain the old loop', async () => {
  for (const lengths of [
    [frames, frames - 20],
    [3200000, 3200000],
  ]) {
    const music = await prepare(lengths);
    expect(music.play({} as GainNode, {} as Run, false)).toBe(false);
  }
});

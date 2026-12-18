/// <reference types="vite/client" />
import rhythm from './music/rhythm.ogg?url';
import theme from './music/theme.ogg?url';
import type { Run } from './run';

function rhythmLevel(r: Run, final: boolean) {
  if (final) return 1.12;
  if (r.mode === 'Workout' && r.pace === 'Steady') return 0.8;
  if (r.stage === 2) return 0.86;
  return r.stage >= 3 ? 1.04 : 0.94;
}

// Both layers share one Web Audio clock. The transport follows the run on
// start/resume, but a late download or a missed downbeat cannot delay a cue.
export class Music {
  private buffers?: AudioBuffer[];
  private loading = false;
  private voices: { source: AudioBufferSourceNode; gain: GainNode }[] = [];
  private final = false;
  private airborne?: boolean;
  private intensity = 0;

  async prepare() {
    if (this.loading || this.buffers) return;
    this.loading = true;
    try {
      // Cap the two decoded stereo layers at ~49 MiB, even on 96 kHz devices.
      const decoder = new OfflineAudioContext(2, 1, 32000);
      const buffers = await Promise.all(
        [rhythm, theme].map(async (url) => {
          const response = await fetch(url);
          if (!response.ok) throw new Error('Missing music');
          return decoder.decodeAudioData(await response.arrayBuffer());
        }),
      );
      if (buffers.every((b) => Math.abs(b.duration - 100) < 0.01)) this.buffers = buffers;
    } catch {
      // Score keeps its procedural backing if offline or unable to decode Opus.
    } finally {
      this.loading = false;
    }
  }

  stop() {
    for (const { source, gain } of this.voices) {
      source.stop();
      gain.disconnect();
    }
    this.voices = [];
    this.airborne = undefined;
  }

  play(bus: GainNode, r: Run, final: boolean) {
    if (!this.buffers) return false;
    const c = bus.context;
    if (!this.voices.length || this.final !== final) {
      this.stop();
      this.final = final;
      const when = c.currentTime + 0.015;
      // Cut to the exposed guitar break, then build through the final drum fill.
      const offset = final ? 40 + (r.t - 300) : r.t % 100;
      this.voices = this.buffers.map((buffer) => {
        const source = c.createBufferSource();
        const gain = c.createGain();
        gain.gain.value = 0;
        source.buffer = buffer;
        // If the frame clock stalls, repeat the final eight bars rather than
        // running out of music before the finish. Both layers stop on victory.
        source.loop = true;
        source.loopStart = final ? 80 : 0;
        source.connect(gain).connect(bus);
        source.start(when, offset);
        return { source, gain };
      });
    }
    const air = r.flight?.kind === 'swing';
    const intensity = rhythmLevel(r, final);
    if (air !== this.airborne || intensity !== this.intensity) {
      this.airborne = air;
      this.intensity = intensity;
      const [beat, melody] = this.voices;
      beat.gain.gain.setTargetAtTime(
        (air ? 0.09 : 0.4) * intensity,
        c.currentTime,
        air ? 0.11 : 0.032,
      );
      melody.gain.gain.setTargetAtTime(air ? 0.54 : 0.43, c.currentTime, 0.09);
    }
    return true;
  }
}

import type { Run } from './run';

// Wind follows the swing arc. Each enemy has a distinct sound tied to the
// visible approach, including when the player has the music turned down.
export class Chase {
  private wind: AudioBufferSourceNode;
  private air: GainNode;
  private filter: BiquadFilterNode;
  private drive: OscillatorNode;
  private motor: GainNode;
  private pan: StereoPannerNode;
  private lastTooth = -1;

  constructor(
    private c: AudioContext,
    private bus: GainNode,
  ) {
    const noise = c.createBuffer(1, c.sampleRate * 4, c.sampleRate);
    const samples = noise.getChannelData(0);
    for (let i = 0; i < samples.length; i++) samples[i] = 2 * Math.random() - 1;
    this.wind = c.createBufferSource();
    this.wind.buffer = noise;
    this.wind.loop = true;
    this.filter = c.createBiquadFilter();
    this.filter.type = 'lowpass';
    this.air = c.createGain();
    this.air.gain.value = 0;
    this.wind.connect(this.filter).connect(this.air).connect(bus);
    this.wind.start();
    this.drive = c.createOscillator();
    this.drive.type = 'sawtooth';
    const exhaust = c.createBiquadFilter();
    exhaust.frequency.value = 480;
    this.motor = c.createGain();
    this.motor.gain.value = 0;
    this.pan = c.createStereoPanner();
    this.drive.connect(exhaust).connect(this.motor).connect(this.pan).connect(bus);
    this.drive.start();
  }
  update(r: Run, intro: number | null) {
    const now = this.c.currentTime;
    const swing = r.flight?.kind === 'swing' ? Math.sin(r.phase * Math.PI) : 0;
    const b = r.next;
    const eta = intro !== null ? (intro < 6.1 ? 6.1 : 9) - intro : b ? b.at - r.t : Infinity;
    const close = Math.min(1, Math.max(0, 1 - eta / 2.6));
    const arm =
      intro !== null ? intro >= 6.1 && intro < 9 : b?.kind === 'slide' || b?.kind === 'vault';
    const drone = intro === null && b?.kind === 'punch';
    const glider = intro !== null ? intro < 6.1 : !!b && !b.width && !b.low && !arm;
    const rush = drone && r.strike?.beat === b ? 0 : glider || arm ? close * close : 0;
    const side =
      intro !== null
        ? 1
        : drone
          ? b.side * (1 - close)
          : arm
            ? -b.side
            : b?.kind === 'left'
              ? 1
              : -1;
    this.air.gain.setTargetAtTime(0.085 + swing * 0.15 + rush * 0.1, now, 0.12);
    this.filter.frequency.setTargetAtTime(
      380 + 90 * Math.sin(now * 2) + 1350 * swing + 750 * rush,
      now,
      0.08,
    );
    this.pan.pan.setTargetAtTime(side * (0.85 - rush * 0.7), now, 0.13);
    this.motor.gain.setTargetAtTime(rush * (arm ? 0.032 : 0.078), now, 0.08);
    this.drive.frequency.setTargetAtTime(
      (arm ? 215 : drone ? 136 : 58) + 88 * close + 5 * Math.sin(now * 23),
      now,
      0.05,
    );
    const tooth = Math.floor(close * 14);
    if (arm && close > 0.25 && tooth !== this.lastTooth) {
      // Sequential metal links engaging as the arm extends.
      const link = this.c.createOscillator(),
        gain = this.c.createGain();
      link.type = 'triangle';
      link.frequency.setValueAtTime(tooth % 2 ? 1390 : 980, now);
      link.frequency.exponentialRampToValueAtTime(260, now + 0.055);
      gain.gain.setValueAtTime(0.043 * close, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.085);
      link.connect(gain).connect(this.pan);
      link.start();
      link.stop(now + 0.09);
    }
    this.lastTooth = tooth;
  }
  stop() {
    this.wind.stop();
    this.drive.stop();
    this.bus.disconnect();
  }
}

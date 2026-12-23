/// <reference types="vite/client" />
import { SoundEffects } from '../game/audio';
import { Music, chaseBpm } from './music';
import { finaleSeconds } from './route';
import { Chase } from './chase';
import lines from './lines.json';
import type { Line, Run } from './run';

const clips = import.meta.glob('./vo/*.mp3', { query: '?url', import: 'default', eager: true });
const tracks = import.meta.glob('./music/*.{mp3,ogg,wav}', {
  query: '?url',
  import: 'default',
  eager: true,
});
const hasFinal = Object.keys(tracks).some((path) => path.startsWith('./music/oscorp.'));
type Cue = 'intro' | 'pursuit' | 'oscorp' | 'victory';

export class Score {
  fx = new SoundEffects();
  private layers = new Music();
  private ctx?: AudioContext;
  private voice?: HTMLAudioElement;
  private music?: HTMLAudioElement;
  private bed?: GainNode;
  private atmosphere?: GainNode;
  private chase?: Chase;
  private cue?: Cue;
  private next = 0;
  private step = 0;
  private speaking = false;
  get isSpeaking() {
    return this.speaking;
  }
  start() {
    this.ctx ??= new AudioContext();
    void this.ctx.resume();
    void this.layers.prepare();
    this.fx.playStart();
  }
  stop() {
    this.voice?.pause();
    this.voice = undefined;
    window.speechSynthesis?.cancel();
    this.speaking = false;
    this.layers.stop();
    this.music?.pause();
    this.music = undefined;
    this.bed?.disconnect();
    this.bed = undefined;
    this.chase?.stop();
    this.chase = undefined;
    this.atmosphere = undefined;
    this.cue = undefined;
  }
  private get duckLevel() {
    // Compensate for the louder chase, keeping speech at its original level.
    return this.cue === 'pursuit' ? 0.27 : 0.35;
  }
  private duck(on: boolean) {
    this.speaking = on;
    for (const bus of [this.bed, this.atmosphere]) {
      if (!bus) continue;
      const level = bus === this.bed ? this.duckLevel : 0.35;
      bus.gain.setTargetAtTime(on ? level : 1, bus.context.currentTime, on ? 0.025 : 0.23);
    }
  }
  say(id: Line) {
    if (this.fx.isMuted) return;
    this.voice?.pause();
    window.speechSynthesis?.cancel();
    const [who, text] = lines[id];
    const clip = clips['./vo/' + id + '.mp3'];
    const voice = (this.voice = new Audio());
    const done = () => {
      if (voice === this.voice) this.duck(false);
    };
    const fallback = () => {
      if (voice !== this.voice) return;
      const voices = window.speechSynthesis
        ?.getVoices()
        .filter((v) => v.localService && v.lang.startsWith('en'));
      if (!voices?.length) return done();
      const u = new SpeechSynthesisUtterance(text);
      u.voice = voices[who === 'Gwen' ? 1 : 0] ?? voices[0];
      u.rate = 1.12;
      u.onend = u.onerror = done;
      speechSynthesis.speak(u);
    };
    this.duck(true);
    if (typeof clip !== 'string') return fallback();
    voice.src = clip;
    voice.volume = who === 'Goblin' || who === 'Octavius' ? 0.72 : 0.94;
    voice.onended = done;
    void voice.play().catch(fallback);
  }
  effect(sound: Parameters<Run['onSound']>[0]) {
    switch (sound) {
      case 'smash':
        this.fx.playPunch();
        return this.fx.playSmash();
      case 'duck':
        return this.fx.playDuck();
      case 'jump':
        return this.fx.playJump();
      case 'swing':
        return this.fx.playWebSwing();
      case 'hit':
        return this.fx.playStumble();
      case 'restore':
      case 'win':
        return this.fx.playShieldRestore();
    }
  }
  private score(c: AudioContext, cue: Cue, elapsed: number) {
    if (this.cue === cue) return;
    this.cue = cue;
    this.layers.stop();
    this.music?.pause();
    this.music = undefined;
    this.bed?.disconnect();
    this.bed = c.createGain();
    this.bed.gain.value = this.speaking ? this.duckLevel : 1;
    this.bed.connect(c.destination);
    this.step = Math.floor((elapsed * (cue === 'intro' ? 96 : chaseBpm)) / 15);
    this.next = c.currentTime;
    const entry = Object.entries(tracks).find(([path]) => path.startsWith('./music/' + cue + '.'));
    if (typeof entry?.[1] !== 'string') return;
    const m = (this.music = new Audio(entry[1]));
    m.loop = cue === 'pursuit' || cue === 'oscorp';
    m.volume = 0.32;
    c.createMediaElementSource(m).connect(this.bed);
    m.onloadedmetadata = () => {
      if (m.loop && m.duration) m.currentTime = elapsed % m.duration;
    };
    void m.play().catch(() => {
      if (this.music === m) this.music = undefined;
    });
  }
  update(r: Run, intro: number | null) {
    const c = this.ctx;
    if (!c || this.fx.isMuted) return;
    if (!this.chase) {
      this.atmosphere = c.createGain();
      this.atmosphere.gain.value = this.speaking ? 0.35 : 1;
      this.atmosphere.connect(c.destination);
      this.chase = new Chase(c, this.atmosphere);
    }
    this.chase.update(r, intro);
    const remaining = r.duration - r.t;
    const final = r.cardio && remaining <= finaleSeconds;
    const climax = final && hasFinal;
    this.score(
      c,
      intro !== null ? 'intro' : climax ? 'oscorp' : 'pursuit',
      intro ?? (climax ? finaleSeconds - remaining : r.t),
    );
    if (this.music || (intro === null && this.layers.play(this.bed!, r, final))) return;
    // The fallback shares the music tempo, independent of the obstacle clock.
    if (this.next < c.currentTime) this.next = c.currentTime + 0.005;
    while (this.next < c.currentTime + 0.14) {
      this.beat(c, this.next, this.step++ % 64, r.hero, intro !== null, final);
      this.next += 15 / (intro !== null ? 96 : chaseBpm);
    }
  }
  victory() {
    if (!this.ctx || this.fx.isMuted) return;
    this.score(this.ctx, 'victory', 0);
    if (!this.music) {
      const now = this.ctx.currentTime;
      [174.61, 220, 261.63, 329.63, 523.25].forEach((f, i) =>
        this.note(this.ctx!, now + i * 0.16, f, 2.6, 0.06, 'triangle'),
      );
    }
  }
  private note(
    c: AudioContext,
    t: number,
    freq: number,
    d: number,
    vol: number,
    w: OscillatorType = 'sine',
    to?: number,
  ) {
    const o = c.createOscillator(),
      g = c.createGain();
    o.type = w;
    o.frequency.setValueAtTime(freq, t);
    if (to) o.frequency.exponentialRampToValueAtTime(to, t + d * 0.66);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.007);
    g.gain.exponentialRampToValueAtTime(0.0001, t + d);
    o.connect(g).connect(this.bed!);
    o.start(t);
    o.stop(t + d);
  }
  private beat(
    c: AudioContext,
    t: number,
    tick: number,
    hero: number,
    intro: boolean,
    final: boolean,
  ) {
    const root = [73.416, 58.27, 87.31, 65.406][tick >> 4];
    if (tick % 8 === 0)
      for (const mul of [2, 3, 4.75]) this.note(c, t, root * mul, 1.9, 0.027, 'triangle');
    if (intro) return;
    const b = tick % 16;
    if ([0, 3, 7, 10, 14].includes(b)) this.note(c, t, 151, 0.24, 0.2, 'sine', 42);
    if ([0, 3, 6, 10, 13].includes(b))
      this.note(c, t, root * (b === 6 ? 2 : 1), 0.55, hero ? 0.075 : 0.115, 'triangle');
    if (b % 8 === 4) {
      this.note(c, t, 230, 0.16, 0.12, 'triangle', 109);
      this.note(c, t, 2480, 0.12, 0.035, 'triangle', 217);
    }
    this.note(c, t, b % 2 ? 6400 : 4800, 0.05, hero ? 0.018 : 0.009, 'triangle', 3100);
    const n = [2, 5, 8, 13].indexOf(b);
    if (n >= 0) this.note(c, t, [293.66, 349.23, 440, 329.63][n], 0.41, 0.04);
    if (final && b % 2 === 0) this.note(c, t, root * 4, 0.19, 0.042, 'triangle');
  }
}

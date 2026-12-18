import type { Lane } from '../types';

export type Mode = 'Story' | 'Endless' | 'Workout';
export type Pace = 'Cardio' | 'Steady';
export type Challenge =
  'left' | 'right' | 'center' | 'slide' | 'jump' | 'swing' | 'vault' | 'punch';
export type Beat = {
  at: number;
  kind: Challenge;
  width: number;
  side: number;
  pair?: 1 | 2;
};

export const targets: Partial<Record<Challenge, Lane>> = { left: -1, center: 0, right: 1 };
export const isJump = (kind: Challenge) => kind === 'jump' || kind === 'vault';
export const preview = 1.85;
export const yellow: Record<Challenge, number> = {
  left: 1.15,
  center: 1.15,
  right: 1.15,
  jump: 0.81,
  vault: 0.81,
  slide: 0.72,
  punch: 0.7,
  swing: 1.25,
};

// One row per 30 seconds, one slot per four beats at 96 BPM. A dash holds
// space for the 42 m swing or a breather. X splits a slot into two jabs.
// Each phrase returns to center, even when remixed in a different order.
const story = [
  'LCJPVDS-JPV-',
  'RCJVPDS-JPV-', // Midtown, the one-minute rehearsal
  'VDRCPJVS-DJP',
  'LPVCJDPS-JV-', // Crane row, switch between high and low
  'S-LCJPDS-VP-',
  'RCS-JPVS-DJ-', // Glass canyon, recover in the air
  'JPVLCXS-JPDV',
  'RCJVPDXJS-V-', // Express, first two-drone passes
  'LJCPVDS-JXVP',
  'DVRCPJXVS-J-', // Broadway, jump between side steps
  'JXVLCDJPS-VP',
  'RCVJXDS-JPV-', // Oscorp, final push
];
const recovery = ['L-C-JP-S-DP-', 'P-J-R-C-S-V-', 'V-D-S-LPC-J-'];
const kinds: Record<string, Challenge> = {
  L: 'left',
  C: 'center',
  R: 'right',
  D: 'slide',
  V: 'vault',
  J: 'jump',
  S: 'swing',
  P: 'punch',
};

export function phrase(n: number, mode: Mode, seed: number, pace: Pace = 'Cardio'): Beat[] {
  const light = mode === 'Workout' && (pace === 'Steady' || n % 3 === 2);
  const pick = Math.sin(n * 97 + seed) * 0.5 + 0.5;
  const section = light
    ? recovery[(pace === 'Steady' ? n : Math.floor(n / 3)) % recovery.length]
    : mode === 'Story' || n < 2
      ? story[n % story.length]
      : story[Math.min(story.length - 1, Math.floor(pick * story.length))];
  const beats: Beat[] = [];
  for (let i = 0; i < section.length; i++) {
    const c = section[i];
    if (c === '-') continue;
    const at = n * 30 + 2.5 * (i + 1) + (n === 0 ? 1.5 : 0);
    const side = (i + n) % 2 ? 1 : -1;
    if (c === 'X') {
      beats.push(
        { at: at - 0.625, kind: 'punch', width: 0, side, pair: 1 },
        { at: at + 0.625, kind: 'punch', width: 0, side: -side, pair: 2 },
      );
    } else {
      const kind = kinds[c];
      beats.push({ at, kind, width: kind === 'jump' ? 5.8 : kind === 'swing' ? 42 : 0, side });
    }
  }
  return beats;
}

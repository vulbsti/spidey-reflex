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
  combo?: { hit: number; size: 2 | 3 };
  low?: boolean;
};

export const targets: Partial<Record<Challenge, Lane>> = { left: -1, center: 0, right: 1 };
export const isJump = (kind: Challenge) => kind === 'jump' || kind === 'vault';
export const canJump = (b: Beat) => isJump(b.kind) || !!b.low;
export const preview = 1.85;
const pulseSec = 60 / 96;
export const finishMargin = 3 * pulseSec;
const verticalLead = 0.9;
export const yellow: Record<Challenge, number> = {
  left: 1.15,
  center: 1.15,
  right: 1.15,
  jump: verticalLead,
  vault: verticalLead,
  slide: verticalLead,
  punch: 0.75,
  swing: 1.25,
};

// L/R/C are rider sweeps. Lowercase l/r are low rails with the same opening
// and an optional jump. These are the default lanes for a dodging player.
// After a jump, Run adjusts the following opening to be one step away.
const kinds: Record<string, Challenge> = {
  L: 'left',
  l: 'left',
  C: 'center',
  R: 'right',
  r: 'right',
  D: 'slide',
  V: 'vault',
  J: 'jump',
  S: 'swing',
  P: 'punch',
};

// Story, Endless and Steady use four beats per slot. A dash leaves a slot open.
const story = [
  'LCJPVDS-JPV-',
  'rCJVPDS-JPV-', // Midtown
  'VDrCPJVS-DJP',
  'LPVCJDPS-JV-', // Crane row
  'S-lCJPDS-VP-',
  'RCS-JPVS-DJ-', // Glass canyon
  'JPVLCXS-JPDV',
  'rCJVPDXJS-V-', // Express
  'lJCPVDS-JXVP',
  'DVRCPJXVS-J-', // Broadway
  'JXVlCDJPS-VP',
  'RCVJXDS-JPV-', // Oscorp
];
const steady = ['l-C-JP-S-DP-', 'P-J-R-C-S-V-', 'V-D-S-LPC-J-'];

// Cardio uses 48 beats per 30 seconds at 96 BPM. Most moves take three beats.
// A dot adds one beat for recovery. A swing needs eight. Each half-minute
// contains one boxing set (X = two hits, T = three) with two beats per jab
// and at least three beats from the last hit to the next move.
const work = ['JVDXJD.rCVDSJV.', 'VDLJDCXJDSVD.J.', 'JXrVDCJVD.SJD.V', 'JD.VlDCJVDSXJV.'];
const push = ['RD.JVDCJDTVJD.VD', 'lVD.JDTCJVD.JVJD', 'LJD.VD.CJDX.VJD.VD', 'rJD.XVDCJD.JVD.VJ.'];
const recovery = ['L.J.DX.V.C.J.DSV.D.', 'X.rJ.D.C.J.DSV.J.D.', 'R.D.XJ.C.DSV.J.V.D.'];

const cardioPulses: Record<string, number> = { '.': 1, S: 8 };
const intervals = [
  { name: 'Cardio', rows: work },
  { name: 'Push', rows: push },
  { name: 'Recovery', rows: recovery },
];
export const cardioPhase = (n: number) => intervals[n % intervals.length];

function cardioRow(n: number, pick: number) {
  // Start four beats in. Teach a double, a choice of jump or dodge, then a
  // mandatory dodge. The first Push introduces the triple.
  if (n === 0) return 'JDX.lVDCJSJVD';
  if (n === 1) return push[0];
  const pool = cardioPhase(n).rows;
  return pool[Math.min(pool.length - 1, Math.floor(pick * pool.length))];
}

export function phrase(n: number, mode: Mode, seed: number, pace: Pace = 'Cardio'): Beat[] {
  const cardio = mode === 'Workout' && pace === 'Cardio';
  const pick = Math.sin(n * 97 + seed) * 0.5 + 0.5;
  const section = cardio
    ? cardioRow(n, pick)
    : mode === 'Workout'
      ? steady[n % steady.length]
      : mode === 'Story' || n < 2
        ? story[n % story.length]
        : story[Math.min(story.length - 1, Math.floor(pick * story.length))];

  const beats: Beat[] = [];
  const start = n * 30 + (!cardio && n === 0 ? 1.5 : 0);
  let pulse = cardio && n > 0 ? 0 : 4;
  for (let i = 0; i < section.length; i++) {
    const c = section[i];
    const at = start + pulse * pulseSec;
    const side = (i + n) % 2 ? 1 : -1;
    if (c === 'X' || c === 'T') {
      // Story pairs straddle their original slot. Cardio starts on the beat.
      const first = cardio ? at : at - pulseSec;
      const size = c === 'X' ? 2 : 3;
      for (let j = 0; j < size; j++) {
        beats.push({
          at: first + j * 2 * pulseSec,
          kind: 'punch',
          width: 0,
          side: j % 2 ? -side : side,
          combo: { hit: j + 1, size },
        });
      }
      pulse += cardio ? (size - 1) * 2 + 3 : 4;
      continue;
    }
    pulse += cardio ? (cardioPulses[c] ?? 3) : 4;
    if (c === '-' || c === '.') continue;
    const kind = kinds[c];
    const width = kind === 'jump' ? 5.8 : kind === 'swing' ? 42 : 0;
    const beat: Beat = { at, kind, width, side };
    if (c === 'l' || c === 'r') beat.low = true;
    beats.push(beat);
  }
  return beats;
}

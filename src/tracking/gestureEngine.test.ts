import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { BodySample } from '../types';
import { GestureEngine } from './gestureEngine';

function makeSample(
  timestampMs: number,
  overrides: Partial<BodySample> = {}
): BodySample {
  return {
    timestampMs,
    detected: true,
    confidence: 0.92,
    centerX: 0.5,
    topY: 0.28,
    centerY: 0.46,
    bodySpan: 0.36,
    verticalFlux: 0,
    horizontalFlux: 0,
    processMs: 4.5,
    ...overrides,
  };
}

function calibrateNeutral(
  engine: GestureEngine,
  startMs = 0,
  overrides: Partial<BodySample> = {}
): number {
  engine.beginCalibration(startMs, 200);
  let t = startMs;
  for (let i = 0; i <= 18; i++) {
    t = startMs + i * 16;
    const res = engine.process(makeSample(t, overrides));
    if (res.calibrationDone) return t;
  }
  throw new Error('Calibration did not complete');
}

describe('GestureEngine (biomechanics-tuned cardio tracking)', () => {
  it('calibrates to the standing baseline only after enough detected frames', () => {
    const engine = new GestureEngine();
    calibrateNeutral(engine, 100, {
      centerX: 0.48,
      topY: 0.3,
      centerY: 0.48,
      bodySpan: 0.32,
    });

    const profile = engine.getProfile();
    expect(engine.calibrated).toBe(true);
    expect(profile.neutralX).toBeCloseTo(0.48, 2);
    expect(profile.neutralTopY).toBeCloseTo(0.3, 2);
    expect(profile.bodySpan).toBeCloseTo(0.32, 2);
  });

  it('triggers jump cleanly even after a natural counter-movement knee-bend dip', () => {
    const engine = new GestureEngine();
    let t = calibrateNeutral(engine, 0);

    // Standing calm
    t += 16;
    engine.process(makeSample(t));
    t += 16;
    engine.process(makeSample(t));

    // Brief 48ms counter-movement dip (~0.065 downward) before jumping
    const allActions: string[] = [];
    for (const dy of [0.03, 0.06, 0.05]) {
      t += 16;
      const res = engine.process(
        makeSample(t, { topY: 0.28 + dy, centerY: 0.46 + dy })
      );
      allActions.push(...res.actions.map((a) => a.kind));
    }

    // Explosive upward launch out of the dip
    for (const dy of [-0.01, -0.045, -0.075]) {
      t += 16;
      const res = engine.process(
        makeSample(t, { topY: 0.28 + dy, centerY: 0.46 + dy })
      );
      allActions.push(...res.actions.map((a) => a.kind));
    }

    // Must trigger jump and MUST NOT falsely duck on the knee-bend windup!
    expect(allActions).toContain('jump');
    expect(allActions).not.toContain('duck-start');
  });

  it('rejects a 1-frame landmark glitch without firing a false jump', () => {
    const engine = new GestureEngine();
    let t = calibrateNeutral(engine, 0);

    t += 16;
    engine.process(makeSample(t));

    // Single glitch frame jumping up 0.035 then immediately returning
    t += 16;
    const glitchRes = engine.process(
      makeSample(t, { topY: 0.245, centerY: 0.425 })
    );
    t += 16;
    const recoverRes = engine.process(makeSample(t));

    expect(glitchRes.actions).toHaveLength(0);
    expect(recoverRes.actions).toHaveLength(0);
  });

  it('triggers duck on a real squat, holds it, and suppresses false jump on stand-up', () => {
    const engine = new GestureEngine();
    let t = calibrateNeutral(engine, 0);

    t += 16;
    engine.process(makeSample(t));

    // Drop into a sustained squat (> 65ms)
    const duckActions: string[] = [];
    for (let i = 0; i < 6; i++) {
      t += 16;
      const res = engine.process(
        makeSample(t, { topY: 0.41, centerY: 0.59 })
      );
      duckActions.push(...res.actions.map((a) => a.kind));
    }
    expect(duckActions).toContain('duck-start');
    expect(engine.ducking).toBe(true);

    // Hold squat for 180ms
    for (let i = 0; i < 11; i++) {
      t += 16;
      const holdRes = engine.process(
        makeSample(t, { topY: 0.41, centerY: 0.59 })
      );
      expect(holdRes.actions).toHaveLength(0);
    }

    // Stand smoothly back up to neutral (0.28)
    const standupActions: string[] = [];
    for (let i = 1; i <= 5; i++) {
      t += 16;
      const y = 0.41 - i * 0.026;
      const res = engine.process(makeSample(t, { topY: y, centerY: y + 0.18 }));
      standupActions.push(...res.actions.map((a) => a.kind));
    }

    expect(standupActions).toContain('duck-end');
    expect(standupActions).not.toContain('jump');
  });

  it('switches lanes Left -> Center -> Right cleanly with hysteresis', () => {
    const engine = new GestureEngine();
    let t = calibrateNeutral(engine, 0);

    t += 16;
    engine.process(makeSample(t, { centerX: 0.5 }));

    // Step left (~15% frame width)
    t += 16;
    const leftRes = engine.process(makeSample(t, { centerX: 0.34 }));
    expect(
      leftRes.actions.some((a) => a.kind === 'lane' && a.lane === -1)
    ).toBe(true);
    expect(engine.lane).toBe(-1);

    // Small wobble near boundary should stay in left lane (hysteresis)
    t += 140;
    const wobbleRes = engine.process(makeSample(t, { centerX: 0.41 }));
    expect(wobbleRes.actions).toHaveLength(0);
    expect(engine.lane).toBe(-1);

    // Step back to center
    t += 140;
    const centerRes = engine.process(makeSample(t, { centerX: 0.5 }));
    expect(
      centerRes.actions.some((a) => a.kind === 'lane' && a.lane === 0)
    ).toBe(true);

    // Step right
    t += 140;
    const rightRes = engine.process(makeSample(t, { centerX: 0.66 }));
    expect(
      rightRes.actions.some((a) => a.kind === 'lane' && a.lane === 1)
    ).toBe(true);
  });

  it('adapts jump thresholds when standing further away from webcam (small bodySpan)', () => {
    const farEngine = new GestureEngine();
    let t = calibrateNeutral(farEngine, 0, {
      topY: 0.34,
      centerY: 0.46,
      bodySpan: 0.2,
    });

    t += 16;
    farEngine.process(
      makeSample(t, { topY: 0.34, centerY: 0.46, bodySpan: 0.2 })
    );

    // Standing far back: a 0.04 normalized jump is 20% of bodySpan
    const triggered: string[] = [];
    for (const dy of [-0.02, -0.042]) {
      t += 16;
      const res = farEngine.process(
        makeSample(t, {
          topY: 0.34 + dy,
          centerY: 0.46 + dy,
          bodySpan: 0.2,
        })
      );
      triggered.push(...res.actions.map((a) => a.kind));
    }
    expect(triggered).toContain('jump');
  });

  it('ignores normal standing webcam jitter without false triggers', () => {
    const engine = new GestureEngine();
    let t = calibrateNeutral(engine, 0);

    const triggered: string[] = [];
    for (let i = 0; i < 60; i++) {
      t += 16;
      const jitterX = Math.sin(i * 1.7) * 0.008;
      const jitterY = Math.cos(i * 2.3) * 0.006;
      const res = engine.process(
        makeSample(t, {
          centerX: 0.5 + jitterX,
          topY: 0.28 + jitterY,
          centerY: 0.46 + jitterY,
        })
      );
      triggered.push(...res.actions.map((a) => a.kind));
    }
    expect(triggered).toHaveLength(0);
  });

  it('never fires a double-jump while descending from an airborne jump', () => {
    const engine = new GestureEngine();
    let t = calibrateNeutral(engine, 0, {
      topY: 0.26,
      centerY: 0.46,
      bodySpan: 0.48,
    });

    const events: string[] = [];
    // Realistic full jump arc lasting 550ms
    const arc = [
      0.26, 0.34, 0.34, 0.27, 0.16, 0.07, 0.03, 0.05, 0.11, 0.19, 0.27, 0.31,
      0.26,
    ];
    for (const y of arc) {
      t += 55;
      const res = engine.process(
        makeSample(t, { topY: y, centerY: y + 0.2, bodySpan: 0.48 })
      );
      events.push(...res.actions.map((a) => a.kind));
    }

    expect(events.filter((e) => e === 'jump')).toHaveLength(1);
    expect(events).not.toContain('duck-start');
  });

  it('treats a sideways hop as a clean lane switch without a false vertical jump', () => {
    const engine = new GestureEngine();
    let t = calibrateNeutral(engine, 0, {
      centerX: 0.46,
      topY: 0.26,
      centerY: 0.46,
      bodySpan: 0.48,
    });

    const events: string[] = [];
    // Real sideways hop from center (0.46) to right (0.75) with moderate vertical bounce (0.26 -> 0.13)
    const hop: Array<[number, number]> = [
      [0.46, 0.26],
      [0.48, 0.32],
      [0.53, 0.3],
      [0.59, 0.14],
      [0.65, 0.13],
      [0.71, 0.27],
      [0.75, 0.27],
    ];
    for (const [x, y] of hop) {
      t += 120;
      const res = engine.process(
        makeSample(t, {
          centerX: x,
          topY: y,
          centerY: y + 0.2,
          bodySpan: 0.48,
        })
      );
      events.push(
        ...res.actions.map((a) =>
          a.lane !== undefined ? `${a.kind}:${a.lane}` : a.kind
        )
      );
    }

    expect(events).toContain('lane:1');
    expect(events).not.toContain('jump');
    expect(events).not.toContain('duck-start');
  });

  it('triggers rapid continuous back-to-back jumps at 30 FPS without locking out Jump #2', () => {
    const engine = new GestureEngine();
    let t = calibrateNeutral(engine, 0, {
      topY: 0.26,
      centerY: 0.46,
      bodySpan: 0.44,
    });

    // Two fast consecutive jumps at 30 FPS (33ms per frame), ~500ms apart with instant touch-and-go bounce
    const arc = [
      // Standing
      0.26, 0.26,
      // Jump #1: dip -> launch -> apex -> descend -> touch ground
      0.32, 0.22, 0.1, 0.06, 0.08, 0.16, 0.27, 0.31,
      // Immediate bounce into Jump #2!
      0.21, 0.09, 0.05, 0.09, 0.19, 0.26,
    ];

    const jumpTimes: number[] = [];
    for (const y of arc) {
      t += 33;
      const res = engine.process(
        makeSample(t, { topY: y, centerY: y + 0.2, bodySpan: 0.44 })
      );
      if (res.actions.some((a) => a.kind === 'jump')) {
        jumpTimes.push(t);
      }
    }

    expect(jumpTimes).toHaveLength(2);
    // Second jump must fire rapidly (~300-460ms after Jump #1) with no lockout lag
    expect(jumpTimes[1] - jumpTimes[0]).toBeLessThan(480);
  });

  it('triggers fast Jump -> Duck combo immediately upon crouching after landing', () => {
    const engine = new GestureEngine();
    let t = calibrateNeutral(engine, 0, {
      topY: 0.26,
      centerY: 0.46,
      bodySpan: 0.44,
    });

    // Jump #1 -> land -> immediately drop into squat for overhead laser gate (30 FPS)
    const sequence = [
      0.26, 0.26,
      // Jump #1
      0.2, 0.09, 0.06, 0.11, 0.22,
      // Land straight into squat (topY drops to 0.40)
      0.35, 0.4, 0.42, 0.42, 0.42,
    ];

    const events: string[] = [];
    for (const y of sequence) {
      t += 33;
      const res = engine.process(
        makeSample(t, { topY: y, centerY: y + 0.2, bodySpan: 0.44 })
      );
      events.push(...res.actions.map((a) => a.kind));
    }

    expect(events).toEqual(['jump', 'duck-start']);
  });

  it('supports a single fast Far-Left -> Far-Right athletic leap without Center cooldown lock', () => {
    const engine = new GestureEngine();
    let t = calibrateNeutral(engine, 0, {
      centerX: 0.5,
      topY: 0.26,
      centerY: 0.46,
      bodySpan: 0.44,
    });

    // Move to Left lane first
    t += 33;
    engine.process(makeSample(t, { centerX: 0.28, topY: 0.26, centerY: 0.46 }));
    t += 200;
    engine.process(makeSample(t, { centerX: 0.22, topY: 0.26, centerY: 0.46 }));
    expect(engine.lane).toBe(-1);

    // Big continuous leap from Far Left (0.22) all the way to Far Right (0.76) in ~260ms
    const leapFrames: Array<[number, number]> = [
      [0.26, 0.29],
      [0.36, 0.21],
      [0.48, 0.16],
      [0.6, 0.16],
      [0.7, 0.22],
      [0.76, 0.26],
    ];
    const events: string[] = [];
    for (const [x, y] of leapFrames) {
      t += 45;
      const res = engine.process(
        makeSample(t, { centerX: x, topY: y, centerY: y + 0.2, bodySpan: 0.44 })
      );
      events.push(
        ...res.actions.map((a) =>
          a.lane !== undefined ? `${a.kind}:${a.lane}` : a.kind
        )
      );
    }

    expect(engine.lane).toBe(1);
    expect(events).toContain('lane:1');
    // Must not misfire a vertical jump during the sideways leap!
    expect(events).not.toContain('jump');
  });

  it('fires 4 continuous jumps in a row even when Jumps #3 and #4 are slightly lower from fatigue', () => {
    const engine = new GestureEngine();
    let t = calibrateNeutral(engine, 0, {
      topY: 0.26,
      centerY: 0.46,
      bodySpan: 0.44,
    });

    const seq = [
      0.26, 0.26,
      // Jump 1 (big)
      0.32, 0.2, 0.08, 0.12, 0.25, 0.3,
      // Jump 2 (big)
      0.19, 0.09, 0.14, 0.26, 0.31,
      // Jump 3 (lower bounce from slightly bent knees: rises to 0.195 -> +0.148 above neutral)
      0.24, 0.195, 0.21, 0.28, 0.32,
      // Jump 4 (lower bounce again)
      0.24, 0.195, 0.22, 0.27,
    ];

    let jumpCount = 0;
    for (const y of seq) {
      t += 40;
      const res = engine.process(
        makeSample(t, { topY: y, centerY: y + 0.2, bodySpan: 0.44 })
      );
      if (res.actions.some((a) => a.kind === 'jump')) jumpCount++;
    }

    expect(jumpCount).toBe(4);
  });

  it('does NOT fire a false Chain-Jump when standing up from a Duck right after a Jump', () => {
    const engine = new GestureEngine();
    let t = calibrateNeutral(engine, 0, {
      topY: 0.26,
      centerY: 0.46,
      bodySpan: 0.44,
    });

    // Jump -> land -> Duck -> Stand back up to neutral (0.26) all within ~1.0s!
    const seq = [
      0.26, 0.26,
      // Jump
      0.19, 0.08, 0.11, 0.23,
      // Duck
      0.38, 0.42, 0.43, 0.43, 0.43, 0.43,
      // Stand rapidly back up to neutral 0.26 (must NOT trigger Chain-Jump!)
      0.36, 0.31, 0.27, 0.26, 0.26,
    ];

    const events: string[] = [];
    for (const y of seq) {
      t += 35;
      const res = engine.process(
        makeSample(t, { topY: y, centerY: y + 0.2, bodySpan: 0.44 })
      );
      events.push(...res.actions.map((a) => a.kind));
    }

    expect(events).toEqual(['jump', 'duck-start', 'duck-end']);
  });

  it('reports zero evasive motion intent when standing calmly doing nothing', () => {
    const engine = new GestureEngine();
    let t = calibrateNeutral(engine, 0);

    for (let i = 0; i < 10; i++) {
      t += 33;
      engine.process(makeSample(t));
    }

    const intent = engine.getLiveMotionIntent(t);
    expect(intent.active).toBe(true);
    expect(intent.isRisingForJump).toBe(false);
    expect(intent.isDroppingForDuck).toBe(false);
    expect(intent.shiftingLaneDir).toBe(0);
    expect(intent.handsOverhead).toBe(false);
    expect(intent.isPunchingForward).toBe(false);
  });

  it('detects rapid 1-2 Left-Right Boxing Punches via 3D forward thrust with zero locomotion cross-talk', () => {
    const engine = new GestureEngine();
    let t = calibrateNeutral(engine, 0, {
      topY: 0.26,
      centerY: 0.46,
      bodySpan: 0.44,
    });

    const neutralArm = {
      leftWristAboveNose: -0.5,
      rightWristAboveNose: -0.5,
      leftWristAboveShoulder: -0.25,
      rightWristAboveShoulder: -0.25,
      leftForwardM: 0.08,
      rightForwardM: 0.08,
      leftElbowDeg: 88,
      rightElbowDeg: 88,
      leftVisible: true,
      rightVisible: true,
    };

    const events: string[] = [];
    const pushFrame = (armOverrides: Partial<typeof neutralArm>) => {
      t += 33;
      const res = engine.process(
        makeSample(t, {
          topY: 0.26,
          centerY: 0.46,
          bodySpan: 0.44,
          armData: { ...neutralArm, ...armOverrides },
        })
      );
      events.push(
        ...res.actions.map((a) => (a.hand ? `${a.kind}:${a.hand}` : a.kind))
      );
    };

    // Guard stance
    pushFrame({});
    pushFrame({});
    // Left jab forward toward camera!
    pushFrame({ leftForwardM: 0.22, leftElbowDeg: 122 });
    pushFrame({ leftForwardM: 0.38, leftElbowDeg: 158 });
    // Pull left back + right cross forward!
    pushFrame({ leftForwardM: 0.14, leftElbowDeg: 95, rightForwardM: 0.24, rightElbowDeg: 128 });
    pushFrame({ rightForwardM: 0.42, rightElbowDeg: 164 });

    expect(events).toEqual(['punch:left', 'punch:right']);
  });

  it('does not credit a fast return to guard as another jab or a live strike', () => {
    const engine = new GestureEngine();
    const start = calibrateNeutral(engine);
    const guard = {
      leftWristAboveNose: -0.3, rightWristAboveNose: -0.3,
      leftWristAboveShoulder: -0.1, rightWristAboveShoulder: -0.1,
      leftForwardM: 0.12, rightForwardM: 0.12,
      leftElbowDeg: 95, rightElbowDeg: 95,
      leftVisible: true, rightVisible: true,
    };
    const move = (ms: number, leftForwardM: number) =>
      engine.process(makeSample(start + ms, { armData: { ...guard, leftForwardM } })).actions;
    move(33, 0.12);
    expect(move(66, 0.36)).toMatchObject([{ kind: 'punch', hand: 'left' }]);
    for (let t = 99; t <= 495; t += 33) move(t, 0.42);
    expect(move(528, 0.24)).toEqual([]);
    expect(engine.getLiveMotionIntent(start + 528).isPunchingForward).toBe(false);
    expect(move(561, 0.39)).toMatchObject([{ kind: 'punch', hand: 'left' }]);
    engine.process(makeSample(start + 700, { detected: false }));
    expect(engine.getLiveMotionIntent(start + 700).timestampMs).toBe(start + 561);
  });

  it('detects Spider-Man Web-Swing (hands high + pull) without triggering shoulder-shrug jump or false punch', () => {
    const engine = new GestureEngine();
    let t = calibrateNeutral(engine, 0, {
      topY: 0.26,
      centerY: 0.46,
      bodySpan: 0.44,
    });

    const events: string[] = [];
    // Simulate raising both hands high overhead (causing realistic ~0.045 shoulder shrug!)
    // AND extending elbows forward/upward, then pulling down like Spider-Man!
    const frames = [
      { topY: 0.26, above: -0.5, fwd: 0.08, deg: 90 },
      { topY: 0.24, above: 0.02, fwd: 0.18, deg: 130 },
      { topY: 0.215, above: 0.26, fwd: 0.34, deg: 162 }, // overhead + shoulder shrug!
      { topY: 0.22, above: 0.3, fwd: 0.32, deg: 165 },
      { topY: 0.25, above: 0.05, fwd: 0.18, deg: 118 }, // pull-down!
      { topY: 0.26, above: -0.35, fwd: 0.1, deg: 90 },
    ];

    for (const f of frames) {
      t += 33;
      const res = engine.process(
        makeSample(t, {
          topY: f.topY,
          centerY: f.topY + 0.2,
          bodySpan: 0.44,
          armData: {
            leftWristAboveNose: f.above,
            rightWristAboveNose: f.above,
            leftWristAboveShoulder: f.above + 0.25,
            rightWristAboveShoulder: f.above + 0.25,
            leftForwardM: f.fwd,
            rightForwardM: f.fwd,
            leftElbowDeg: f.deg,
            rightElbowDeg: f.deg,
            leftVisible: true,
            rightVisible: true,
          },
        })
      );
      events.push(...res.actions.map((a) => a.kind));
    }

    expect(events).toEqual(['swing']);
  });

  it('never fires a false Web-Swing or Punch when jumping high with arms at sides', () => {
    const engine = new GestureEngine();
    let t = calibrateNeutral(engine, 0, {
      topY: 0.26,
      centerY: 0.46,
      bodySpan: 0.44,
    });

    const events: string[] = [];
    for (const y of [0.26, 0.31, 0.21, 0.09, 0.05, 0.14, 0.26]) {
      t += 35;
      const res = engine.process(
        makeSample(t, {
          topY: y,
          centerY: y + 0.2,
          bodySpan: 0.44,
          armData: {
            // Wrists move up WITH body, so relative to nose they stay negative!
            leftWristAboveNose: -0.42,
            rightWristAboveNose: -0.42,
            leftWristAboveShoulder: -0.18,
            rightWristAboveShoulder: -0.18,
            leftForwardM: 0.12,
            rightForwardM: 0.12,
            leftElbowDeg: 95,
            rightElbowDeg: 95,
            leftVisible: true,
            rightVisible: true,
          },
        })
      );
      events.push(...res.actions.map((a) => a.kind));
    }

    expect(events).toEqual(['jump']);
  });

  it('detects foreshortened chin-height webcam jabs and curved boxing hooks from guard stance', () => {
    const engine = new GestureEngine();
    let t = calibrateNeutral(engine, 0, {
      topY: 0.26,
      centerY: 0.46,
      bodySpan: 0.44,
    });

    const guardArm = {
      leftWristAboveNose: -0.15,
      rightWristAboveNose: -0.15,
      leftWristAboveShoulder: 0.08,
      rightWristAboveShoulder: 0.08,
      leftForwardM: 0.24, // holding fists up in real boxing guard!
      rightForwardM: 0.24,
      leftRelX: 0.04,
      leftRelY: -0.04,
      rightRelX: -0.04,
      rightRelY: -0.04,
      leftReachM: 0.25,
      rightReachM: 0.25,
      leftElbowDeg: 85,
      rightElbowDeg: 85,
      leftVisible: true,
      rightVisible: true,
    };

    const events: string[] = [];
    const step = (ov: Partial<typeof guardArm>) => {
      t += 33;
      const res = engine.process(
        makeSample(t, {
          topY: 0.26,
          centerY: 0.46,
          bodySpan: 0.44,
          armData: { ...guardArm, ...ov },
        })
      );
      events.push(
        ...res.actions.map((a) => (a.hand ? `${a.kind}:${a.hand}` : a.kind))
      );
    };

    // Holding stationary boxing guard for 6 frames -> MUST fire 0 false punches!
    for (let i = 0; i < 6; i++) step({});
    expect(events).toHaveLength(0);

    // 1) Chin/eye-height foreshortened jab (elbowDeg only 108°, aboveNose +0.18!)
    step({
      leftWristAboveNose: 0.18,
      leftWristAboveShoulder: 0.35,
      leftForwardM: 0.34,
      leftReachM: 0.38,
      leftElbowDeg: 108,
    });
    // Return to guard (0.24m — never drops below 0.21m!)
    step({ leftForwardM: 0.24, leftElbowDeg: 86 });
    step({ leftForwardM: 0.24, leftElbowDeg: 86 });

    // 2) Curved boxing hook across chest with right arm (strong lateral relX snap!)
    step({
      rightForwardM: 0.25,
      rightRelX: -0.12,
      rightRelY: -0.06,
      rightReachM: 0.45,
      rightElbowDeg: 98,
    });

    expect(events).toEqual(['punch:left', 'punch:right']);
  });

  it('replays real recorded webcam session cleanly when present locally', () => {
    const file = path.resolve(
      process.cwd(),
      'diagnostics/session-2026-12-13T06-21-29.json'
    );
    if (!fs.existsSync(file)) return;

    const raw = JSON.parse(fs.readFileSync(file, 'utf8')) as {
      frames: Array<{
        tMs: number;
        detected: boolean;
        confidence: number;
        centerX: number;
        topY: number;
        centerY: number;
        bodySpan: number;
        processMs: number;
      }>;
    };

    const engine = new GestureEngine();
    engine.beginCalibration(0, 800);
    const log: string[] = [];
    for (const f of raw.frames) {
      const res = engine.process({
        timestampMs: f.tMs,
        detected: f.detected,
        confidence: f.confidence,
        centerX: f.centerX,
        topY: f.topY,
        centerY: f.centerY,
        bodySpan: f.bodySpan,
        verticalFlux: 0,
        horizontalFlux: 0,
        processMs: f.processMs,
      });
      if (res.calibrationDone) {
        log.push(
          `CAL@${f.tMs}ms x=${engine.getProfile().neutralX.toFixed(2)} y=${engine.getProfile().neutralTopY.toFixed(2)} span=${engine.getProfile().bodySpan.toFixed(2)}`
        );
      }
      for (const a of res.actions) {
        log.push(
          `${f.tMs}ms:${a.kind}${a.lane !== undefined ? `:${a.lane}` : ''}`
        );
      }
    }
    console.log('REAL SESSION 06-21-29 REPLAY:', log.join(' | '));
    // Must calibrate cleanly after walking back from laptop (around 1.8-2.3s)
    expect(engine.calibrated).toBe(true);
    // Must detect the 2 pure vertical jumps (~2.6s and ~6.6s) without double-jumping or false ducking
    const jumps = log.filter((l) => l.endsWith(':jump'));
    const ducks = log.filter((l) => l.endsWith(':duck-start'));
    const lanes = log
      .filter((l) => l.includes(':lane:'))
      .map((l) => l.slice(l.indexOf(':lane:') + 1));
    expect(jumps.length).toBe(2);
    expect(ducks.length).toBe(0);
    // Exact clean sequence of your 5 physical lane moves: Right -> Center -> Left -> Center -> Right
    expect(lanes).toEqual([
      'lane:1',
      'lane:0',
      'lane:-1',
      'lane:0',
      'lane:1',
    ]);
  });
});

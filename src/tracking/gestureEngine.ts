import type {
  BodySample,
  CalibrationProfile,
  Lane,
  LiveMotionIntent,
  PlayerActionEvent,
} from '../types';
import { OneEuroFilter } from './oneEuroFilter';

export interface GestureConfig {
  sensitivity: number; // 0.6 (less sensitive) .. 1.6 (more sensitive), default 1.0
}

export type CalibrationPhase =
  | 'idle'
  | 'waiting-body'
  | 'moving'
  | 'holding-still'
  | 'done';

export interface GestureDebugState {
  lane: Lane;
  isDucking: boolean;
  handsOverhead: boolean;
  leftPunchCharge: number; // 0..1 visual meter for PiP
  rightPunchCharge: number; // 0..1 visual meter for PiP
  filteredX: number;
  filteredTopY: number;
  filteredCenterY: number;
  vx: number;
  vy: number;
  upDisp: number;
  dxNorm: number;
  leftBoundaryX: number;
  rightBoundaryX: number;
  jumpLineY: number;
  duckLineY: number;
}

const DEFAULT_PROFILE: CalibrationProfile = {
  neutralX: 0.5,
  neutralTopY: 0.27,
  neutralCenterY: 0.46,
  bodySpan: 0.45,
  calibratedAtMs: 0,
};

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[mid - 1] + sorted[mid]) * 0.5
    : sorted[mid];
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

// A wrist moving back to guard can be faster than the jab. Only credit a
// backward-moving hook when the cross-body component dominates retraction.
function strikeSpeed(speed3D: number, forward: number): number {
  return forward < -Math.SQRT1_2 * speed3D ? 0 : speed3D;
}

export class GestureEngine {
  private profile: CalibrationProfile = { ...DEFAULT_PROFILE };
  private sensitivity = 1.0;

  // One-Euro filters tuned for normalized 0..1 coordinates at 30-60 FPS
  private readonly xFilter = new OneEuroFilter(4.5, 7.0, 4.0);
  private readonly topYFilter = new OneEuroFilter(4.8, 8.0, 4.0);
  private readonly centerYFilter = new OneEuroFilter(4.8, 8.0, 4.0);

  private currentLane: Lane = 0;
  private isDucking = false;

  // Jump re-arm latch: prevents double-jumping while airborne or descending!
  private jumpArmed = true;
  private lastJumpAtMs = -10000;
  private lastDuckStartAtMs = -10000;
  private lastDuckEndAtMs = -10000;
  private lastLaneChangeAtMs = -10000;
  private lastLaneChangeDir: -1 | 0 | 1 = 0;
  private lastLateralBurstAtMs = -10000;
  private lastDetectedAtMs = -10000;

  // Orthogonal Upper-Body States (Boxing Punch + Spider-Man Web-Swing)
  private leftPunchArmed = true;
  private rightPunchArmed = true;
  private lastLeftPunchAtMs = -10000;
  private lastRightPunchAtMs = -10000;
  private lastAnyPunchAtMs = -10000;
  private leftPeakForwardM = 0;
  private rightPeakForwardM = 0;
  private prevLeftForwardM: number | null = null;
  private prevRightForwardM: number | null = null;
  private prevLeftRelX: number | null = null;
  private prevLeftRelY: number | null = null;
  private prevRightRelX: number | null = null;
  private prevRightRelY: number | null = null;
  private leftForwardVel = 0;
  private rightForwardVel = 0;
  private leftRelSpeed3D = 0;
  private rightRelSpeed3D = 0;
  private lastLeftForwardM = 0;
  private lastRightForwardM = 0;
  private lastLeftReachM = 0;
  private lastRightReachM = 0;
  private lastLeftElbowDeg = 90;
  private lastRightElbowDeg = 90;
  private lastLeftAboveNose = -1;
  private lastRightAboveNose = -1;
  private lastLeftAboveShoulder = -1;
  private lastRightAboveShoulder = -1;
  private lastLeftArmVisible = false;
  private lastRightArmVisible = false;

  private swingArmed = true;
  private lastSwingAtMs = -10000;
  private lastOverheadAtMs = -10000;
  private handsOverheadNow = false;
  private prevMaxWristAboveNose: number | null = null;

  // Biomechanics streaks & persistence timers
  private upwardStreak = 0;
  private lateralLeftStreak = 0;
  private lateralRightStreak = 0;
  private duckCandidateSinceMs: number | null = null;

  private prevTimestampMs: number | null = null;
  private prevRawTopY: number | null = null;
  private prevRawCenterY: number | null = null;
  private prevRawX: number | null = null;

  private filteredX = 0.5;
  private filteredTopY = 0.27;
  private filteredCenterY = 0.46;
  private vx = 0;
  private vy = 0;
  private lastUpDisp = 0;
  private lastDxNorm = 0;

  // Stillness-gated sliding-window calibration (lets player step back from laptop before locking!)
  private calibrating = false;
  private calibPhase: CalibrationPhase = 'idle';
  private calibDurationMs = 750;
  private calibMinSamples = 10;
  private calibSamples: BodySample[] = [];
  private isCalibrated = false;

  constructor(config?: Partial<GestureConfig>) {
    if (config?.sensitivity !== undefined) {
      this.sensitivity = clamp(config.sensitivity, 0.6, 1.6);
    }
  }

  setSensitivity(value: number): void {
    this.sensitivity = clamp(value, 0.6, 1.6);
  }

  getSensitivity(): number {
    return this.sensitivity;
  }

  getProfile(): CalibrationProfile {
    return { ...this.profile };
  }

  get calibrated(): boolean {
    return this.isCalibrated;
  }

  get isCalibrating(): boolean {
    return this.calibrating;
  }

  get calibrationPhase(): CalibrationPhase {
    return this.calibPhase;
  }

  get lane(): Lane {
    return this.currentLane;
  }

  get ducking(): boolean {
    return this.isDucking;
  }

  get handsOverhead(): boolean {
    return this.handsOverheadNow;
  }

  resetMotionState(): void {
    this.xFilter.reset();
    this.topYFilter.reset();
    this.centerYFilter.reset();
    this.currentLane = 0;
    this.isDucking = false;
    this.jumpArmed = true;
    this.upwardStreak = 0;
    this.lateralLeftStreak = 0;
    this.lateralRightStreak = 0;
    this.lastLaneChangeDir = 0;
    this.duckCandidateSinceMs = null;
    this.prevTimestampMs = null;
    this.prevRawTopY = null;
    this.prevRawCenterY = null;
    this.prevRawX = null;
    this.vx = 0;
    this.vy = 0;
    this.lastUpDisp = 0;
    this.lastDxNorm = 0;

    // Reset arm kinematics state
    this.leftPunchArmed = true;
    this.rightPunchArmed = true;
    this.leftPeakForwardM = 0;
    this.rightPeakForwardM = 0;
    this.prevLeftForwardM = null;
    this.prevRightForwardM = null;
    this.prevLeftRelX = null;
    this.prevLeftRelY = null;
    this.prevRightRelX = null;
    this.prevRightRelY = null;
    this.leftForwardVel = 0;
    this.rightForwardVel = 0;
    this.leftRelSpeed3D = 0;
    this.rightRelSpeed3D = 0;
    this.lastLeftForwardM = 0;
    this.lastRightForwardM = 0;
    this.lastLeftReachM = 0;
    this.lastRightReachM = 0;
    this.swingArmed = true;
    this.handsOverheadNow = false;
    this.prevMaxWristAboveNose = null;
  }

  beginCalibration(_nowMs: number, durationMs = 750): void {
    this.calibrating = true;
    this.calibPhase = 'waiting-body';
    this.calibDurationMs = durationMs;
    this.calibSamples = [];
    this.resetMotionState();
  }

  cancelCalibration(): void {
    this.calibrating = false;
    this.calibPhase = 'idle';
    this.calibSamples = [];
  }

  getCalibrationProgress(nowMs: number): number {
    if (!this.calibrating) return this.isCalibrated ? 1 : 0;
    if (this.calibSamples.length < 2) {
      return 0;
    }
    const windowSpanMs = Math.max(
      0,
      nowMs - this.calibSamples[0].timestampMs
    );
    const timeProgress = clamp(windowSpanMs / this.calibDurationMs, 0, 1);
    const sampleProgress = clamp(
      this.calibSamples.length / this.calibMinSamples,
      0,
      1
    );
    return Math.min(timeProgress, sampleProgress);
  }

  setProfile(profile: CalibrationProfile): void {
    this.profile = { ...profile };
    this.isCalibrated = true;
    this.calibrating = false;
    this.calibPhase = 'done';
    this.resetMotionState();
  }

  private getLaneThresholds(): {
    enterFrameX: number;
    exitFrameX: number;
    snapMinFrameX: number;
  } {
    const scale = clamp(this.profile.bodySpan, 0.15, 0.48);
    const invSens = 1 / this.sensitivity;
    // Calibrated from real full-body footage: ~12.5%-15% frame offset for crisp 3-lane stepping/hopping
    const enterFrameX = clamp(Math.max(0.11, scale * 0.31) * invSens, 0.085, 0.19);
    const exitFrameX = enterFrameX * 0.62;
    const snapMinFrameX = enterFrameX * 0.34;
    return { enterFrameX, exitFrameX, snapMinFrameX };
  }

  /**
   * Processes one BodySample and returns any triggered actions.
   */
  process(sample: BodySample): {
    actions: PlayerActionEvent[];
    calibrationDone: boolean;
    calibrationProgress: number;
    calibrationPhase: CalibrationPhase;
  } {
    const actions: PlayerActionEvent[] = [];
    const now = sample.timestampMs;

    if (!sample.detected || sample.confidence < 0.2) {
      if (this.calibrating) {
        this.calibPhase = 'waiting-body';
        this.calibSamples = [];
      }
      return {
        actions,
        calibrationDone: false,
        calibrationProgress: this.getCalibrationProgress(now),
        calibrationPhase: this.calibPhase,
      };
    }

    // -----------------------------------------------------------------------
    // STILLNESS-GATED SLIDING-WINDOW CALIBRATION
    // Waits while the player walks back from their laptop, then locks cleanly
    // once their standing window stays steady for calibDurationMs (~0.75s).
    // -----------------------------------------------------------------------
    if (this.calibrating) {
      const inStandingZone =
        sample.centerX > 0.2 &&
        sample.centerX < 0.8 &&
        sample.topY > 0.08 &&
        sample.topY < 0.72;

      if (!inStandingZone) {
        this.calibPhase = 'moving';
        this.calibSamples = [];
        return {
          actions,
          calibrationDone: false,
          calibrationProgress: 0,
          calibrationPhase: this.calibPhase,
        };
      }

      this.calibSamples.push(sample);
      // Trim samples older than calibDurationMs + 150ms
      const cutoffMs = now - (this.calibDurationMs + 150);
      while (
        this.calibSamples.length > 0 &&
        this.calibSamples[0].timestampMs < cutoffMs
      ) {
        this.calibSamples.shift();
      }

      // Check stability over the collected window (immune to 1-frame 30fps derivative jitter!)
      let minX = Infinity;
      let maxX = -Infinity;
      let minY = Infinity;
      let maxY = -Infinity;
      for (const s of this.calibSamples) {
        if (s.centerX < minX) minX = s.centerX;
        if (s.centerX > maxX) maxX = s.centerX;
        if (s.topY < minY) minY = s.topY;
        if (s.topY > maxY) maxY = s.topY;
      }

      const rangeX = maxX - minX;
      const rangeY = maxY - minY;
      if (rangeX > 0.095 || rangeY > 0.075) {
        // Player is still walking back into spot — slide window forward instead of hard-resetting
        while (this.calibSamples.length > 3) {
          this.calibSamples.shift();
        }
        this.calibPhase = 'moving';
        return {
          actions,
          calibrationDone: false,
          calibrationProgress: 0,
          calibrationPhase: this.calibPhase,
        };
      }

      this.calibPhase = 'holding-still';
      const progress = this.getCalibrationProgress(now);
      if (progress >= 1 && this.calibSamples.length >= this.calibMinSamples) {
        const neutralX = median(this.calibSamples.map((s) => s.centerX));
        const neutralTopY = median(this.calibSamples.map((s) => s.topY));
        const neutralCenterY = median(this.calibSamples.map((s) => s.centerY));
        const rawSpan = median(this.calibSamples.map((s) => s.bodySpan));
        this.profile = {
          neutralX: clamp(neutralX, 0.22, 0.78),
          neutralTopY: clamp(neutralTopY, 0.08, 0.7),
          neutralCenterY: clamp(neutralCenterY, 0.16, 0.84),
          bodySpan: clamp(rawSpan, 0.14, 0.62),
          calibratedAtMs: now,
        };
        this.isCalibrated = true;
        this.calibrating = false;
        this.calibPhase = 'done';
        this.calibSamples = [];
        this.resetMotionState();
        this.filteredX = this.profile.neutralX;
        this.filteredTopY = this.profile.neutralTopY;
        this.filteredCenterY = this.profile.neutralCenterY;
        return {
          actions,
          calibrationDone: true,
          calibrationProgress: 1,
          calibrationPhase: 'done',
        };
      }

      return {
        actions,
        calibrationDone: false,
        calibrationProgress: progress,
        calibrationPhase: this.calibPhase,
      };
    }

    // Smooth positions with One-Euro filter
    this.lastDetectedAtMs = now;
    const fx = this.xFilter.filter(sample.centerX, now);
    const fTopY = this.topYFilter.filter(sample.topY, now);
    const fCenterY = this.centerYFilter.filter(sample.centerY, now);

    // Zero-lag instantaneous velocities from raw frame-to-frame delta
    let vx = 0;
    let vy = 0;
    let dtSec = 0.033;
    if (
      this.prevTimestampMs !== null &&
      this.prevRawX !== null &&
      this.prevRawTopY !== null &&
      this.prevRawCenterY !== null
    ) {
      dtSec = clamp((now - this.prevTimestampMs) / 1000, 0.008, 0.12);
      vx = (sample.centerX - this.prevRawX) / dtSec;
      const vyTop = (sample.topY - this.prevRawTopY) / dtSec;
      const vyCenter = (sample.centerY - this.prevRawCenterY) / dtSec;
      vy = vyTop * 0.65 + vyCenter * 0.35;
    }

    this.prevTimestampMs = now;
    this.prevRawX = sample.centerX;
    this.prevRawTopY = sample.topY;
    this.prevRawCenterY = sample.centerY;
    this.filteredX = fx;
    this.filteredTopY = fTopY;
    this.filteredCenterY = fCenterY;
    this.vx = vx;
    this.vy = vy;

    // Normalize vertical motion by calibrated bodySpan (capped at 0.48 so close framing
    // never pushes jump/duck thresholds unrealistically far)
    const scale = clamp(this.profile.bodySpan, 0.15, 0.48);
    const invSens = 1 / this.sensitivity;

    // -----------------------------------------------------------------------
    // 0. ORTHOGONAL UPPER-BODY DETECTION (Spider-Man Web-Swing & Boxing Punch)
    //    Runs before torso jump so raising arms overhead protects against
    //    shoulder-shrug false jumps!
    // -----------------------------------------------------------------------
    if (sample.armData) {
      const arm = sample.armData;
      this.lastLeftForwardM = arm.leftForwardM;
      this.lastRightForwardM = arm.rightForwardM;
      this.lastLeftReachM = arm.leftReachM ?? Math.max(0, arm.leftForwardM);
      this.lastRightReachM = arm.rightReachM ?? Math.max(0, arm.rightForwardM);
      this.lastLeftElbowDeg = arm.leftElbowDeg;
      this.lastRightElbowDeg = arm.rightElbowDeg;
      this.lastLeftAboveNose = arm.leftWristAboveNose;
      this.lastRightAboveNose = arm.rightWristAboveNose;
      this.lastLeftAboveShoulder = arm.leftWristAboveShoulder;
      this.lastRightAboveShoulder = arm.rightWristAboveShoulder;
      this.lastLeftArmVisible = arm.leftVisible;
      this.lastRightArmVisible = arm.rightVisible;

      // Compute per-hand 3D forward punch velocity AND total 3D relative wrist speed
      // (relative to shoulder, so jumping/sidestepping doesn't inflate arm speed,
      //  while straight jabs, crosses, AND boxing hooks all spike cleanly!)
      this.leftForwardVel =
        this.prevLeftForwardM !== null && arm.leftVisible
          ? (arm.leftForwardM - this.prevLeftForwardM) / dtSec
          : 0;
      this.rightForwardVel =
        this.prevRightForwardM !== null && arm.rightVisible
          ? (arm.rightForwardM - this.prevRightForwardM) / dtSec
          : 0;

      if (
        arm.leftVisible &&
        this.prevLeftForwardM !== null &&
        arm.leftRelX !== undefined &&
        arm.leftRelY !== undefined &&
        this.prevLeftRelX !== null &&
        this.prevLeftRelY !== null
      ) {
        const dx = arm.leftRelX - this.prevLeftRelX;
        const dy = arm.leftRelY - this.prevLeftRelY;
        const dz = arm.leftForwardM - this.prevLeftForwardM;
        this.leftRelSpeed3D = Math.hypot(dx, dy, dz) / dtSec;
      } else {
        this.leftRelSpeed3D = Math.abs(this.leftForwardVel);
      }

      if (
        arm.rightVisible &&
        this.prevRightForwardM !== null &&
        arm.rightRelX !== undefined &&
        arm.rightRelY !== undefined &&
        this.prevRightRelX !== null &&
        this.prevRightRelY !== null
      ) {
        const dx = arm.rightRelX - this.prevRightRelX;
        const dy = arm.rightRelY - this.prevRightRelY;
        const dz = arm.rightForwardM - this.prevRightForwardM;
        this.rightRelSpeed3D = Math.hypot(dx, dy, dz) / dtSec;
      } else {
        this.rightRelSpeed3D = Math.abs(this.rightForwardVel);
      }

      this.prevLeftForwardM = arm.leftVisible ? arm.leftForwardM : null;
      this.prevRightForwardM = arm.rightVisible ? arm.rightForwardM : null;
      this.prevLeftRelX =
        arm.leftVisible && arm.leftRelX !== undefined ? arm.leftRelX : null;
      this.prevLeftRelY =
        arm.leftVisible && arm.leftRelY !== undefined ? arm.leftRelY : null;
      this.prevRightRelX =
        arm.rightVisible && arm.rightRelX !== undefined ? arm.rightRelX : null;
      this.prevRightRelY =
        arm.rightVisible && arm.rightRelY !== undefined ? arm.rightRelY : null;

      // --- A. SPIDER-MAN WEB-SWING (Hands high overhead + pull-down or double-hand web-reach) ---
      const leftHigh = arm.leftVisible ? arm.leftWristAboveNose : -2;
      const rightHigh = arm.rightVisible ? arm.rightWristAboveNose : -2;
      const maxHigh = Math.max(leftHigh, rightHigh);
      const bothHandsAboveNose =
        arm.leftVisible &&
        arm.rightVisible &&
        leftHigh > 0.14 * invSens &&
        rightHigh > 0.14 * invSens;
      // Require genuinely overhead (>0.22 single-hand, or >0.14 both hands) so eye-level jabs
      // retracting back to boxing guard never misfire a Web-Swing!
      this.handsOverheadNow = bothHandsAboveNose || maxHigh > 0.22 * invSens;
      if (this.handsOverheadNow) {
        this.lastOverheadAtMs = now;
      }

      const wristVertVel =
        this.prevMaxWristAboveNose !== null && maxHigh > -1.5
          ? (maxHigh - this.prevMaxWristAboveNose) / dtSec
          : 0;
      this.prevMaxWristAboveNose = maxHigh > -1.5 ? maxHigh : null;

      if (!this.swingArmed && maxHigh < 0.04 && now - this.lastSwingAtMs > 280) {
        this.swingArmed = true;
      }

      const swingCooldownOk = now - this.lastSwingAtMs >= 420;
      const recentSinglePunchGuard =
        !bothHandsAboveNose && now - this.lastAnyPunchAtMs < 220;
      if (this.swingArmed && swingCooldownOk && !recentSinglePunchGuard) {
        // Mode 1: Classic Spider-Man pull-down from hands-high overhead!
        const wasRecentlyOverhead = now - this.lastOverheadAtMs <= 460;
        const overheadPullDown =
          wasRecentlyOverhead &&
          wristVertVel < -1.1 * invSens &&
          maxHigh > -0.45;

        // Mode 2: Instant web-shoot reach (both hands clearly above head, or one hand shot high up!)
        const bothHandsHigh =
          arm.leftVisible &&
          arm.rightVisible &&
          leftHigh > 0.16 * invSens &&
          rightHigh > 0.16 * invSens;
        const oneHandHighShoot =
          maxHigh > 0.28 * invSens && wristVertVel > 0.55 * invSens;

        if (overheadPullDown || bothHandsHigh || oneHandHighShoot) {
          this.swingArmed = false;
          this.lastSwingAtMs = now;
          const hand =
            arm.leftVisible && arm.rightVisible && leftHigh > 0.1 && rightHigh > 0.1
              ? 'both'
              : leftHigh >= rightHigh
                ? 'left'
                : 'right';
          actions.push({
            kind: 'swing',
            hand,
            source: 'webcam',
            timestampMs: now,
            strength: Math.max(1, maxHigh / 0.25),
          });
        }
      }

      // --- B. BOXING PUNCH (Jabs, Crosses, AND Hooks — guard-stance & foreshortening friendly!) ---
      // Track peak forward reach after a punch so pulling back to a boxing guard (~0.24m)
      // cleanly re-arms the fist without requiring dropping hands to your waist!
      if (!this.leftPunchArmed) {
        this.leftPeakForwardM = Math.max(this.leftPeakForwardM, arm.leftForwardM);
        if (
          arm.leftForwardM < 0.22 ||
          arm.leftForwardM < this.leftPeakForwardM - 0.055 ||
          this.leftForwardVel < -0.25 ||
          now - this.lastLeftPunchAtMs >= 260
        ) {
          this.leftPunchArmed = true;
        }
      }
      if (!this.rightPunchArmed) {
        this.rightPeakForwardM = Math.max(
          this.rightPeakForwardM,
          arm.rightForwardM
        );
        if (
          arm.rightForwardM < 0.22 ||
          arm.rightForwardM < this.rightPeakForwardM - 0.055 ||
          this.rightForwardVel < -0.25 ||
          now - this.lastRightPunchAtMs >= 260
        ) {
          this.rightPunchArmed = true;
        }
      }

      // Only suppress punches during an active Spider-Man overhead web-swing or while
      // raising BOTH hands straight upward toward an overhead web-shoot!
      const raisingBothHandsUp =
        arm.leftVisible &&
        arm.rightVisible &&
        leftHigh > -0.1 &&
        rightHigh > -0.1 &&
        wristVertVel > 2.4 * invSens;
      const activeOverheadSwingPose =
        bothHandsAboveNose ||
        raisingBothHandsUp ||
        now - this.lastSwingAtMs < 240;

      const tryHandPunch = (
        side: 'left' | 'right',
        visible: boolean,
        armed: boolean,
        lastSideAtMs: number,
        forwardM: number,
        forwardVel: number,
        relSpeed3D: number,
        reachM: number,
        elbowDeg: number,
        aboveNose: number,
        aboveShoulder: number
      ): boolean => {
        if (!visible || !armed || activeOverheadSwingPose) return false;
        // Must be in boxing strike zone: chest-to-forehead height (blocks waist/running arm swing
        // AND blocks reaching way overhead for a Spider-Man web-swing!)
        if (aboveShoulder < -0.38 || aboveNose > 0.34) return false;
        if (now - lastSideAtMs < 190 || now - this.lastAnyPunchAtMs < 45) {
          return false;
        }

        // 1) Crisp forward jab / cross (works even when 2D webcam foreshortens elbow angle to ~95-125deg!)
        const forwardJab =
          forwardM > 0.23 * invSens &&
          forwardVel > 0.55 * invSens &&
          elbowDeg > 90;

        // 2) Boxing hook / cross snap (fast 3D wrist snap relative to shoulder in front of chest/face)
        const hookSnap =
          strikeSpeed(relSpeed3D, forwardVel) > 1.35 * invSens &&
          (forwardM > 0.17 * invSens || reachM > 0.42 * invSens) &&
          elbowDeg > 82;

        // 3) Deep forward thrust extension
        const fullExtension =
          forwardM > 0.32 * invSens &&
          forwardVel > 0.18 * invSens &&
          elbowDeg > 110;

        if (!forwardJab && !hookSnap && !fullExtension) return false;

        actions.push({
          kind: 'punch',
          hand: side,
          source: 'webcam',
          timestampMs: now,
          strength: Math.max(forwardM / 0.32, relSpeed3D / 1.4),
        });
        return true;
      };

      if (
        tryHandPunch(
          'left',
          arm.leftVisible,
          this.leftPunchArmed,
          this.lastLeftPunchAtMs,
          arm.leftForwardM,
          this.leftForwardVel,
          this.leftRelSpeed3D,
          this.lastLeftReachM,
          arm.leftElbowDeg,
          arm.leftWristAboveNose,
          arm.leftWristAboveShoulder
        )
      ) {
        this.leftPunchArmed = false;
        this.leftPeakForwardM = arm.leftForwardM;
        this.lastLeftPunchAtMs = now;
        this.lastAnyPunchAtMs = now;
      }

      if (
        tryHandPunch(
          'right',
          arm.rightVisible,
          this.rightPunchArmed,
          this.lastRightPunchAtMs,
          arm.rightForwardM,
          this.rightForwardVel,
          this.rightRelSpeed3D,
          this.lastRightReachM,
          arm.rightElbowDeg,
          arm.rightWristAboveNose,
          arm.rightWristAboveShoulder
        )
      ) {
        this.rightPunchArmed = false;
        this.rightPeakForwardM = arm.rightForwardM;
        this.lastRightPunchAtMs = now;
        this.lastAnyPunchAtMs = now;
      }
    } else {
      this.handsOverheadNow = false;
      this.leftForwardVel = 0;
      this.rightForwardVel = 0;
      this.leftRelSpeed3D = 0;
      this.rightRelSpeed3D = 0;
      this.lastLeftArmVisible = false;
      this.lastRightArmVisible = false;
    }

    const upDisp =
      ((this.profile.neutralTopY - fTopY) * 0.65 +
        (this.profile.neutralCenterY - fCenterY) * 0.35) /
      scale;
    const rawUpDisp =
      ((this.profile.neutralTopY - sample.topY) * 0.65 +
        (this.profile.neutralCenterY - sample.centerY) * 0.35) /
      scale;
    const downDisp = -upDisp;
    const rawDownDisp = -rawUpDisp;

    const upVel = -vy / scale + Math.max(0, -sample.verticalFlux);
    this.lastUpDisp = upDisp;

    // Track consecutive upward velocity frames for soft hops
    if (upVel > 0.85 * invSens) {
      this.upwardStreak++;
    } else {
      this.upwardStreak = 0;
    }

    // Track consecutive lateral velocity frames (plus Frame-1 instant snap for fast sidesteps/hops)
    const snapVelThresh = 0.3 * invSens;
    const instantSnapVelThresh = 0.62 * invSens;
    if (vx < -snapVelThresh) {
      this.lateralLeftStreak++;
      this.lateralRightStreak = 0;
    } else if (vx > snapVelThresh) {
      this.lateralRightStreak++;
      this.lateralLeftStreak = 0;
    } else {
      this.lateralLeftStreak = 0;
      this.lateralRightStreak = 0;
    }

    if (Math.abs(vx) > 0.24 * invSens) {
      this.lastLateralBurstAtMs = now;
    }

    // -----------------------------------------------------------------------
    // 1. LEFT / RIGHT LANE DETECTION FIRST
    //    Runs before jump so sideways hops immediately switch lanes without
    //    firing a false vertical jump!
    // -----------------------------------------------------------------------
    const { enterFrameX, exitFrameX, snapMinFrameX } = this.getLaneThresholds();
    const dxFrame = fx - this.profile.neutralX;
    const rawDxFrame = sample.centerX - this.profile.neutralX;
    this.lastDxNorm = dxFrame / enterFrameX;

    let targetLane: Lane = this.currentLane;
    const fastLeft =
      this.lateralLeftStreak >= 2 || vx < -instantSnapVelThresh;
    const fastRight =
      this.lateralRightStreak >= 2 || vx > instantSnapVelThresh;

    // Direct 2-lane leap pass-through: a strong full-body leap from Far Left -> Far Right
    // (or vice versa) skips straight across without getting caught in Center!
    const leapCrossVel = 0.54 * invSens;

    if (this.currentLane === 0) {
      // Never get pulled back into Left while actively flying Right (and vice versa)!
      if (
        (dxFrame < -enterFrameX && vx <= 0.12) ||
        (fastLeft && rawDxFrame < -snapMinFrameX)
      ) {
        targetLane = -1;
      } else if (
        (dxFrame > enterFrameX && vx >= -0.12) ||
        (fastRight && rawDxFrame > snapMinFrameX)
      ) {
        targetLane = 1;
      }
    } else if (this.currentLane === -1) {
      if (
        (dxFrame > enterFrameX && vx >= -0.12) ||
        (vx > leapCrossVel && rawDxFrame > snapMinFrameX * 0.6)
      ) {
        targetLane = 1;
      } else if (
        (dxFrame > -exitFrameX && vx >= -0.12) ||
        (fastRight && rawDxFrame > -enterFrameX * 1.45)
      ) {
        targetLane = 0;
      }
    } else if (this.currentLane === 1) {
      if (
        (dxFrame < -enterFrameX && vx <= 0.12) ||
        (vx < -leapCrossVel && rawDxFrame < -snapMinFrameX * 0.6)
      ) {
        targetLane = -1;
      } else if (
        (dxFrame < exitFrameX && vx <= 0.12) ||
        (fastLeft && rawDxFrame < enterFrameX * 1.45)
      ) {
        targetLane = 0;
      }
    }

    // Directional lane cooldown:
    // Continuing in the SAME direction (e.g. Left -> Center -> Right in one big leap) has
    // ZERO cooldown penalty, while reversing direction keeps a 140ms anti-bounce guard!
    let laneChangedThisFrame = false;
    if (targetLane !== this.currentLane) {
      const moveDir: -1 | 1 = targetLane > this.currentLane ? 1 : -1;
      const sameDirection = moveDir === this.lastLaneChangeDir;
      const requiredCooldownMs = sameDirection ? 0 : 140;
      if (now - this.lastLaneChangeAtMs >= requiredCooldownMs) {
        this.currentLane = targetLane;
        this.lastLaneChangeAtMs = now;
        this.lastLaneChangeDir = moveDir;
        this.lastLateralBurstAtMs = now;
        laneChangedThisFrame = true;
        actions.push({
          kind: 'lane',
          lane: targetLane,
          source: 'webcam',
          timestampMs: now,
        });
      }
    }

    // -----------------------------------------------------------------------
    // 2. DUCK / CROUCH / FALL-BACK DETECTION
    //    Fast response on Jump -> Duck combos (no 350ms post-jump lockout!),
    //    while still ignoring shallow rising jump knee-bend windups.
    // -----------------------------------------------------------------------
    const duckDeepDisp = 0.34 * invSens;
    const duckModDisp = 0.24 * invSens;
    const duckExitDisp = 0.13 * invSens;
    const justLaunchedJump = now - this.lastJumpAtMs < 180;
    const isRising = vy < -0.1;

    if (!this.isDucking) {
      const belowMod =
        Math.max(downDisp, rawDownDisp) > duckModDisp && !isRising;
      if (belowMod && !justLaunchedJump) {
        if (this.duckCandidateSinceMs === null) {
          this.duckCandidateSinceMs = now;
        }
      } else {
        this.duckCandidateSinceMs = null;
      }

      const sustainedDuck =
        this.duckCandidateSinceMs !== null &&
        now - this.duckCandidateSinceMs >= 65 &&
        Math.max(downDisp, rawDownDisp) > duckModDisp * 0.92 &&
        !isRising;
      const deepInstantDuck =
        !justLaunchedJump &&
        Math.max(downDisp, rawDownDisp) > duckDeepDisp &&
        !isRising;

      if (sustainedDuck || deepInstantDuck) {
        this.isDucking = true;
        this.duckCandidateSinceMs = null;
        this.lastDuckStartAtMs = now;
        actions.push({
          kind: 'duck-start',
          source: 'webcam',
          timestampMs: now,
          strength: Math.max(downDisp, rawDownDisp) / duckDeepDisp,
        });
      }
    } else {
      const heldLongEnough = now - this.lastDuckStartAtMs >= 120;
      if (heldLongEnough && downDisp < duckExitDisp) {
        this.isDucking = false;
        this.lastDuckEndAtMs = now;
        actions.push({
          kind: 'duck-end',
          source: 'webcam',
          timestampMs: now,
        });
      }
    }

    // -----------------------------------------------------------------------
    // 3. JUMP DETECTION
    //    - Instant re-arm on raw landing height so rapid continuous/pogo jumps
    //      NEVER lock out Jump #2!
    //    - Frame-1 launch trigger for crisp athletic takeoffs (cuts 33-66ms lag at 30 FPS).
    //    - Sideways hop suppression keeps lane hops clean with zero false vertical jumps.
    // -----------------------------------------------------------------------
    const jumpRearmDisp = 0.11 * invSens;
    if (!this.jumpArmed && Math.min(upDisp, rawUpDisp) < jumpRearmDisp) {
      this.jumpArmed = true;
    }

    const jumpHeightThresh = 0.2 * invSens;
    const jumpMinDisp = 0.06 * invSens;
    const crispJumpMinDisp = 0.115 * invSens;
    const crispJumpVelThresh = 1.95 * invSens;
    const softJumpVelThresh = 1.35 * invSens;
    // Since jumpArmed already requires physically landing before re-arming, a 140ms
    // debounce prevents glitches without ever dropping rapid continuous pogo jumps!
    const jumpCooldownOk = now - this.lastJumpAtMs >= 140;
    const postDuckStandupGuard = now - this.lastDuckEndAtMs < 220;

    const isSidewaysHop =
      laneChangedThisFrame ||
      Math.abs(vx) > 0.24 * invSens ||
      now - this.lastLaneChangeAtMs < 240 ||
      now - this.lastLateralBurstAtMs < 110;

    // Shoulder-shrug guard: raising both arms high overhead naturally lifts shoulders ~3-5cm.
    // Suppress soft/velocity jumps while hands are overhead so web-swinging never fires a false jump!
    const overheadShoulderShrugGuard =
      this.handsOverheadNow ||
      now - this.lastOverheadAtMs < 220 ||
      now - this.lastSwingAtMs < 260;

    if (this.jumpArmed && !this.isDucking && jumpCooldownOk) {
      // Frame-1 instant trigger on unmistakable athletic takeoff (eliminates 30fps streak lag
      // while rejecting small 1-frame landmark glitches)
      const crispLaunch =
        !postDuckStandupGuard &&
        !isSidewaysHop &&
        !overheadShoulderShrugGuard &&
        upVel > crispJumpVelThresh &&
        Math.max(upDisp, rawUpDisp) > crispJumpMinDisp;

      // 2-frame streak trigger for softer hops
      const softLaunch =
        !postDuckStandupGuard &&
        !isSidewaysHop &&
        !overheadShoulderShrugGuard &&
        this.upwardStreak >= 2 &&
        upVel > softJumpVelThresh &&
        Math.max(upDisp, rawUpDisp) > jumpMinDisp;

      // Neutral-gated Chain-Jump: when bouncing repeatedly in rhythm (within 1.15s of prior jump),
      // lower the height bar while STILL requiring crossing clearly above calibrated neutral
      // (so standing up from a duck or standing idle NEVER false-triggers!).
      const inJumpChainWindow = now - this.lastJumpAtMs <= 1150;
      const chainJump =
        inJumpChainWindow &&
        !postDuckStandupGuard &&
        !isSidewaysHop &&
        !overheadShoulderShrugGuard &&
        upVel > 1.05 * invSens &&
        Math.max(upDisp, rawUpDisp) > 0.08 * invSens;

      // Clear airborne height (rising or near apex only — never fires while falling!)
      const clearHeight =
        vy < 0.35 &&
        (isSidewaysHop
          ? upDisp > 0.48 * invSens
          : overheadShoulderShrugGuard
            ? upDisp > 0.3 * invSens
            : upDisp > jumpHeightThresh);

      if (crispLaunch || softLaunch || chainJump || clearHeight) {
        this.jumpArmed = false;
        this.lastJumpAtMs = now;
        this.upwardStreak = 0;
        this.duckCandidateSinceMs = null;
        actions.push({
          kind: 'jump',
          source: 'webcam',
          timestampMs: now,
          strength: Math.max(
            upDisp / jumpHeightThresh,
            upVel / crispJumpVelThresh
          ),
        });
      }
    }

    // Gentle vertical baseline drift adaptation only when standing completely still in center
    const calmStanding =
      this.isCalibrated &&
      this.currentLane === 0 &&
      !this.isDucking &&
      this.jumpArmed &&
      Math.abs(upDisp) < 0.06 &&
      Math.abs(dxFrame) < exitFrameX * 0.7 &&
      Math.abs(vy) < 0.08 &&
      Math.abs(vx) < 0.08;

    if (calmStanding) {
      const alpha = 0.005;
      this.profile.neutralTopY += (fTopY - this.profile.neutralTopY) * alpha;
      this.profile.neutralCenterY +=
        (fCenterY - this.profile.neutralCenterY) * alpha;
    }

    return {
      actions,
      calibrationDone: false,
      calibrationProgress: 1,
      calibrationPhase: this.calibPhase,
    };
  }

  /**
   * Live continuous motion intent snapshot used by GameEngine for:
   * 1) Immediate visual lean-preview (0ms connection as shoulders shift weight)
   * 2) Motion-Intent Auto-Complete (honors in-progress real launches on contact,
   *    while crashing honestly with 0ms delay when the player does nothing!)
   */
  getLiveMotionIntent(nowMs: number): LiveMotionIntent {
    const active =
      this.isCalibrated &&
      !this.calibrating &&
      nowMs - this.lastDetectedAtMs < 200;
    const invSens = 1 / this.sensitivity;
    const postDuckGuard = nowMs - this.lastDuckEndAtMs < 220;

    const isRisingForJump =
      active &&
      !this.isDucking &&
      !postDuckGuard &&
      this.vy < -0.52 * invSens &&
      Math.abs(this.vx) < 0.32 * invSens &&
      this.lastUpDisp > -0.05;

    const isDroppingForDuck =
      active &&
      this.vy > 0.42 * invSens &&
      this.lastUpDisp < -0.08 * invSens;

    let shiftingLaneDir: -1 | 0 | 1 = 0;
    if (active) {
      if (this.vx < -0.26 * invSens) shiftingLaneDir = -1;
      else if (this.vx > 0.26 * invSens) shiftingLaneDir = 1;
    }

    const leftPunching =
      active &&
      this.lastLeftArmVisible &&
      this.lastLeftAboveShoulder >= -0.38 &&
      this.lastLeftAboveNose <= 0.34 &&
      this.lastLeftElbowDeg > 82 &&
      ((this.lastLeftForwardM > 0.2 * invSens &&
        this.leftForwardVel > 0.38 * invSens) ||
        (strikeSpeed(this.leftRelSpeed3D, this.leftForwardVel) > 1.15 * invSens &&
          this.lastLeftForwardM > 0.16 * invSens));
    const rightPunching =
      active &&
      this.lastRightArmVisible &&
      this.lastRightAboveShoulder >= -0.38 &&
      this.lastRightAboveNose <= 0.34 &&
      this.lastRightElbowDeg > 82 &&
      ((this.lastRightForwardM > 0.2 * invSens &&
        this.rightForwardVel > 0.38 * invSens) ||
        (strikeSpeed(this.rightRelSpeed3D, this.rightForwardVel) > 1.15 * invSens &&
          this.lastRightForwardM > 0.16 * invSens));

    const isPunchingForward = leftPunching || rightPunching;
    const punchHand: 'left' | 'right' | null = isPunchingForward
      ? leftPunching && (!rightPunching || this.leftRelSpeed3D >= this.rightRelSpeed3D)
        ? 'left'
        : 'right'
      : null;

    const handsOverhead =
      active &&
      (this.handsOverheadNow || nowMs - this.lastOverheadAtMs < 240);

    return {
      // A frame with no pose must not refresh the preceding motion.
      timestampMs: this.lastDetectedAtMs,
      active,
      vx: this.vx,
      vy: this.vy,
      upDisp: this.lastUpDisp,
      dxNorm: this.lastDxNorm,
      isRisingForJump,
      isDroppingForDuck,
      shiftingLaneDir,
      handsOverhead,
      isPunchingForward,
      punchHand,
    };
  }

  getDebugState(): GestureDebugState {
    const scale = clamp(this.profile.bodySpan, 0.15, 0.48);
    const invSens = 1 / this.sensitivity;
    const { enterFrameX } = this.getLaneThresholds();
    const jumpOffset = 0.2 * invSens * scale;
    const duckOffset = 0.24 * invSens * scale;

    return {
      lane: this.currentLane,
      isDucking: this.isDucking,
      handsOverhead: this.handsOverheadNow,
      leftPunchCharge: this.lastLeftArmVisible
        ? clamp(this.lastLeftForwardM / 0.36, 0, 1)
        : 0,
      rightPunchCharge: this.lastRightArmVisible
        ? clamp(this.lastRightForwardM / 0.36, 0, 1)
        : 0,
      filteredX: this.filteredX,
      filteredTopY: this.filteredTopY,
      filteredCenterY: this.filteredCenterY,
      vx: this.vx,
      vy: this.vy,
      upDisp: this.lastUpDisp,
      dxNorm: this.lastDxNorm,
      leftBoundaryX: clamp(this.profile.neutralX - enterFrameX, 0.06, 0.46),
      rightBoundaryX: clamp(this.profile.neutralX + enterFrameX, 0.54, 0.94),
      jumpLineY: clamp(this.profile.neutralTopY - jumpOffset, 0.03, 0.9),
      duckLineY: clamp(this.profile.neutralTopY + duckOffset, 0.1, 0.95),
    };
  }
}

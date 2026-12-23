import { FilesetResolver, PoseLandmarker } from '@mediapipe/tasks-vision';
import type { ArmKinematics, BodySample, LandmarkPoint } from '../types';

const WASM_BASE_URL = '/mediapipe/wasm';
const POSE_LITE_MODEL_URL = '/mediapipe/pose_landmarker_lite.task';

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

interface Vec3Like {
  x: number;
  y: number;
  z: number;
}

/**
 * Computes interior elbow angle in degrees (180 = fully extended straight arm, ~70 = bent guard).
 */
function elbowAngleDeg(a: Vec3Like, b: Vec3Like, c: Vec3Like): number {
  const bax = a.x - b.x;
  const bay = a.y - b.y;
  const baz = a.z - b.z;
  const bcx = c.x - b.x;
  const bcy = c.y - b.y;
  const bcz = c.z - b.z;

  const magBA = Math.hypot(bax, bay, baz);
  const magBC = Math.hypot(bcx, bcy, bcz);
  if (magBA < 1e-5 || magBC < 1e-5) return 90;

  const dot = (bax * bcx + bay * bcy + baz * bcz) / (magBA * magBC);
  return (Math.acos(clamp(dot, -1, 1)) * 180) / Math.PI;
}

/**
 * PoseLiteTracker — GPU-accelerated MediaPipe BlazePose Lite (~5-6ms on WebGL GPU).
 * Extracts BOTH torso core landmarks (Jump/Duck/Lanes) AND orthogonal 3D arm
 * kinematics from worldLandmarks (Boxing Punches + Spider-Man Web-Swings) at 0 extra ms!
 */
export class PoseLiteTracker {
  private landmarker: PoseLandmarker | null = null;
  private initPromise: Promise<void> | null = null;
  private delegate: 'GPU' | 'CPU' | null = null;
  private lastVideoTime = -1;
  private lastTimestampMs = 0;
  private lastSample: BodySample | null = null;

  get isReady(): boolean {
    return this.landmarker !== null;
  }

  get activeDelegate(): 'GPU' | 'CPU' | null {
    return this.delegate;
  }

  async init(): Promise<void> {
    if (this.landmarker) return;
    if (this.initPromise) return this.initPromise;

    this.initPromise = (async () => {
      const vision = await FilesetResolver.forVisionTasks(WASM_BASE_URL);
      try {
        this.landmarker = await PoseLandmarker.createFromOptions(vision, {
          baseOptions: {
            modelAssetPath: POSE_LITE_MODEL_URL,
            delegate: 'GPU',
          },
          runningMode: 'VIDEO',
          numPoses: 1,
          minPoseDetectionConfidence: 0.45,
          minPosePresenceConfidence: 0.45,
          minTrackingConfidence: 0.45,
        });
        this.delegate = 'GPU';
      } catch {
        this.landmarker = await PoseLandmarker.createFromOptions(vision, {
          baseOptions: {
            modelAssetPath: POSE_LITE_MODEL_URL,
            delegate: 'CPU',
          },
          runningMode: 'VIDEO',
          numPoses: 1,
          minPoseDetectionConfidence: 0.45,
          minPosePresenceConfidence: 0.45,
          minTrackingConfidence: 0.45,
        });
        this.delegate = 'CPU';
      }
    })();

    try {
      await this.initPromise;
    } catch (err) {
      this.initPromise = null;
      throw err;
    }
  }

  processFrame(video: HTMLVideoElement, timestampMs: number): BodySample {
    const t0 = performance.now();

    if (
      !this.landmarker ||
      video.readyState < 2 ||
      video.videoWidth === 0 ||
      video.videoHeight === 0
    ) {
      return this.emptySample(timestampMs, performance.now() - t0);
    }

    if (video.currentTime === this.lastVideoTime && this.lastSample) {
      return {
        ...this.lastSample,
        timestampMs,
        processMs: performance.now() - t0,
      };
    }

    const safeTs = Math.max(this.lastTimestampMs + 1, Math.round(timestampMs));
    this.lastVideoTime = video.currentTime;
    this.lastTimestampMs = safeTs;

    const result = this.landmarker.detectForVideo(video, safeTs);
    const pose = result.landmarks?.[0];
    const worldPose = result.worldLandmarks?.[0];
    const processMs = performance.now() - t0;

    if (!pose || pose.length < 25) {
      return this.emptySample(timestampMs, processMs);
    }

    const nose = pose[0];
    const lShoulder = pose[11];
    const rShoulder = pose[12];
    const lElbow = pose[13];
    const rElbow = pose[14];
    const lWrist = pose[15];
    const rWrist = pose[16];
    const lHip = pose[23];
    const rHip = pose[24];

    const shoulderVis =
      ((lShoulder.visibility ?? 0.7) + (rShoulder.visibility ?? 0.7)) * 0.5;
    if (shoulderVis < 0.25) {
      return this.emptySample(timestampMs, processMs);
    }

    // Mirror X (1 - x) so 0 = player's left, 1 = player's right
    const shoulderX = 1 - (lShoulder.x + rShoulder.x) * 0.5;
    const shoulderY = (lShoulder.y + rShoulder.y) * 0.5;
    const noseX = 1 - nose.x;
    const noseY = nose.y;

    const hipsVisible =
      (lHip.visibility ?? 0.5) > 0.4 &&
      (rHip.visibility ?? 0.5) > 0.4 &&
      lHip.y < 1.05 &&
      rHip.y < 1.05;
    const hipX = 1 - (lHip.x + rHip.x) * 0.5;
    const hipY = (lHip.y + rHip.y) * 0.5;

    const centerX = hipsVisible
      ? clamp(shoulderX * 0.6 + hipX * 0.4, 0.02, 0.98)
      : clamp(shoulderX * 0.8 + noseX * 0.2, 0.02, 0.98);

    const topY = clamp(shoulderY * 0.65 + noseY * 0.35, 0.02, 0.96);
    const centerY = hipsVisible
      ? clamp(shoulderY * 0.65 + hipY * 0.35, 0.08, 0.96)
      : clamp(shoulderY, 0.08, 0.96);

    const shoulderWidth = Math.hypot(
      lShoulder.x - rShoulder.x,
      lShoulder.y - rShoulder.y
    );
    const torsoHeight = hipsVisible
      ? Math.max(0.08, Math.abs(hipY - shoulderY))
      : shoulderWidth * 1.25;
    const bodySpan = clamp(
      hipsVisible
        ? torsoHeight * 0.92 + shoulderWidth * 0.24
        : shoulderWidth * 1.25,
      0.15,
      0.46
    );

    const confidence = clamp(
      ((lShoulder.visibility ?? 0.8) +
        (rShoulder.visibility ?? 0.8) +
        (nose.visibility ?? 0.8)) /
        3,
      0.25,
      1.0
    );

    // -----------------------------------------------------------------------
    // ORTHOGONAL 3D ARM KINEMATICS (Boxing Punch + Spider-Man Web-Swing)
    // Note: In MediaPipe, landmark 11/13/15 are the anatomical LEFT arm of the person
    // and 12/14/16 are the anatomical RIGHT arm of the person.
    // -----------------------------------------------------------------------
    const leftVisible =
      (lWrist.visibility ?? 0.5) > 0.32 && (lElbow.visibility ?? 0.5) > 0.32;
    const rightVisible =
      (rWrist.visibility ?? 0.5) > 0.32 && (rElbow.visibility ?? 0.5) > 0.32;

    let leftForwardM = 0;
    let rightForwardM = 0;
    let leftRelX = 0;
    let leftRelY = 0;
    let rightRelX = 0;
    let rightRelY = 0;
    let leftReachM = 0;
    let rightReachM = 0;
    let leftElbowDeg = 90;
    let rightElbowDeg = 90;

    if (worldPose && worldPose.length >= 17) {
      const wlS = worldPose[11];
      const wrS = worldPose[12];
      const wlE = worldPose[13];
      const wrE = worldPose[14];
      const wlW = worldPose[15];
      const wrW = worldPose[16];

      // In MediaPipe worldLandmarks, -z points toward the camera.
      // So (shoulder.z - wrist.z) > 0 means the fist is thrust forward toward the webcam!
      leftForwardM = wlS.z - wlW.z;
      rightForwardM = wrS.z - wrW.z;
      leftRelX = wlW.x - wlS.x;
      leftRelY = wlW.y - wlS.y;
      rightRelX = wrW.x - wrS.x;
      rightRelY = wrW.y - wrS.y;
      leftReachM = Math.hypot(leftRelX, leftRelY, leftForwardM);
      rightReachM = Math.hypot(rightRelX, rightRelY, rightForwardM);
      leftElbowDeg = elbowAngleDeg(wlS, wlE, wlW);
      rightElbowDeg = elbowAngleDeg(wrS, wrE, wrW);
    } else {
      // Fallback using image-space coordinates if worldLandmarks is unavailable
      leftForwardM = (lShoulder.z - lWrist.z) * 0.65;
      rightForwardM = (rShoulder.z - rWrist.z) * 0.65;
      leftRelX = (lWrist.x - lShoulder.x) * 1.1;
      leftRelY = (lWrist.y - lShoulder.y) * 1.1;
      rightRelX = (rWrist.x - rShoulder.x) * 1.1;
      rightRelY = (rWrist.y - rShoulder.y) * 1.1;
      leftReachM = Math.hypot(leftRelX, leftRelY, leftForwardM);
      rightReachM = Math.hypot(rightRelX, rightRelY, rightForwardM);
      leftElbowDeg = elbowAngleDeg(lShoulder, lElbow, lWrist);
      rightElbowDeg = elbowAngleDeg(rShoulder, rElbow, rWrist);
    }

    const armData: ArmKinematics = {
      leftWristAboveNose: (noseY - lWrist.y) / bodySpan,
      rightWristAboveNose: (noseY - rWrist.y) / bodySpan,
      leftWristAboveShoulder: (lShoulder.y - lWrist.y) / bodySpan,
      rightWristAboveShoulder: (rShoulder.y - rWrist.y) / bodySpan,
      leftForwardM,
      rightForwardM,
      leftRelX,
      leftRelY,
      rightRelX,
      rightRelY,
      leftReachM,
      rightReachM,
      leftElbowDeg,
      rightElbowDeg,
      leftVisible,
      rightVisible,
    };

    const landmarks: LandmarkPoint[] = [
      { x: 1 - nose.x, y: nose.y, name: 'nose' },
      { x: 1 - lShoulder.x, y: lShoulder.y, name: 'lShoulder' },
      { x: 1 - rShoulder.x, y: rShoulder.y, name: 'rShoulder' },
      { x: 1 - lElbow.x, y: lElbow.y, name: 'lElbow' },
      { x: 1 - rElbow.x, y: rElbow.y, name: 'rElbow' },
      { x: 1 - lWrist.x, y: lWrist.y, name: 'lWrist' },
      { x: 1 - rWrist.x, y: rWrist.y, name: 'rWrist' },
      { x: 1 - lHip.x, y: lHip.y, name: 'lHip' },
      { x: 1 - rHip.x, y: rHip.y, name: 'rHip' },
    ];

    const sample: BodySample = {
      timestampMs,
      detected: true,
      confidence,
      centerX,
      topY,
      centerY,
      bodySpan,
      verticalFlux: 0,
      horizontalFlux: 0,
      armData,
      landmarks,
      processMs,
    };

    this.lastSample = sample;
    return sample;
  }

  private emptySample(timestampMs: number, processMs: number): BodySample {
    return {
      timestampMs,
      detected: false,
      confidence: 0,
      centerX: this.lastSample?.centerX ?? 0.5,
      topY: this.lastSample?.topY ?? 0.3,
      centerY: this.lastSample?.centerY ?? 0.45,
      bodySpan: this.lastSample?.bodySpan ?? 0.32,
      verticalFlux: 0,
      horizontalFlux: 0,
      processMs,
    };
  }

  dispose(): void {
    this.landmarker?.close();
    this.landmarker = null;
    this.initPromise = null;
    this.lastSample = null;
  }
}

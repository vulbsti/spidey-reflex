import { DEV_TOOLS } from '../devTools';
import type {
  BodySample,
  CalibrationProfile,
  Lane,
  LiveMotionIntent,
  PlayerActionEvent,
  TrackerEngineId,
  TrackerTelemetry,
} from '../types';
import { type CalibrationPhase, GestureEngine } from './gestureEngine';
import { PoseLiteTracker } from './poseLiteTracker';
import { TurboCvTracker } from './turboCvTracker';

export interface DiagnosticFrameLog {
  tMs: number;
  detected: boolean;
  confidence: number;
  centerX: number;
  topY: number;
  centerY: number;
  bodySpan: number;
  filteredX: number;
  filteredTopY: number;
  vx: number;
  vy: number;
  upDisp: number;
  dxNorm: number;
  lane: Lane;
  isDucking: boolean;
  handsOverhead: boolean;
  leftForwardM?: number;
  rightForwardM?: number;
  leftElbowDeg?: number;
  rightElbowDeg?: number;
  leftWristAboveNose?: number;
  rightWristAboveNose?: number;
  processMs: number;
  actions: Array<{ kind: string; lane?: Lane; hand?: string }>;
}

export interface DiagnosticRecordingResult {
  sessionId: string;
  frameCount: number;
  videoSavedPath?: string;
  jsonSavedPath?: string;
  error?: string;
}

export interface WebcamCallbacks {
  onActions: (actions: PlayerActionEvent[]) => void;
  onMotionIntent?: (intent: LiveMotionIntent) => void;
  onCalibrationProgress?: (
    progress: number,
    detected: boolean,
    phase: CalibrationPhase
  ) => void;
  onCalibrationComplete?: () => void;
  onTelemetry?: (telemetry: TrackerTelemetry) => void;
  onRecordingState?: (state: {
    recording: boolean;
    remainingSec: number;
    statusText: string;
  }) => void;
}

type VideoFrameCallbackVideo = HTMLVideoElement & {
  requestVideoFrameCallback?: (
    cb: (now: number, metadata: unknown) => void
  ) => number;
  cancelVideoFrameCallback?: (handle: number) => void;
};

export class WebcamController {
  private readonly video: VideoFrameCallbackVideo;
  private readonly overlay: HTMLCanvasElement;
  private readonly overlayCtx: CanvasRenderingContext2D;
  private readonly callbacks: WebcamCallbacks;

  private readonly gesture = new GestureEngine();
  private readonly turboTracker = new TurboCvTracker();
  private readonly poseTracker = new PoseLiteTracker();

  // Default to Pose GPU for reliable real-room human landmark tracking (~5-10ms GPU).
  // Never silently auto-fallback to Turbo CV; only switch if the user explicitly opts in.
  private engine: TrackerEngineId = 'pose-lite-gpu';
  private stream: MediaStream | null = null;
  private running = false;
  private loadingEngine = false;
  private poseInitFailed = false;
  private errorMsg: string | undefined;

  private rafId: number | null = null;
  private vfcId: number | null = null;

  // Performance telemetry
  private avgProcessMs = 0;
  private lastProcessMs = 0;
  private fpsFrameCount = 0;
  private fpsWindowStartMs = 0;
  private currentFps = 0;
  private lastTelemetryEmitMs = 0;
  private lastTriggerLabel = '';
  private lastTriggerAtMs = 0;

  // Diagnostic recording state
  private isRecording = false;
  private recordStartMs = 0;
  private recordDurationMs = 10000;
  private recordFrames: DiagnosticFrameLog[] = [];
  private mediaRecorder: MediaRecorder | null = null;
  private recordedChunks: Blob[] = [];
  private recordTimerId: number | null = null;
  private recordResolve: ((res: DiagnosticRecordingResult) => void) | null = null;

  constructor(
    video: HTMLVideoElement,
    overlay: HTMLCanvasElement,
    callbacks: WebcamCallbacks
  ) {
    this.video = video as VideoFrameCallbackVideo;
    this.overlay = overlay;
    const ctx = overlay.getContext('2d');
    if (!ctx) {
      throw new Error('Could not initialize tracker overlay canvas');
    }
    this.overlayCtx = ctx;
    this.callbacks = callbacks;
  }

  get isActive(): boolean {
    return this.running && this.stream !== null;
  }

  get currentEngine(): TrackerEngineId {
    return this.engine;
  }

  get isCalibrated(): boolean {
    return this.gesture.calibrated;
  }

  get recordingActive(): boolean {
    return this.isRecording;
  }

  get poseFailed(): boolean {
    return this.poseInitFailed;
  }

  get lastError(): string | undefined {
    return this.errorMsg;
  }

  getProfile(): CalibrationProfile {
    return this.gesture.getProfile();
  }

  setSensitivity(value: number): void {
    this.gesture.setSensitivity(value);
  }

  /**
   * Warms up Pose GPU WASM & model in the background on the title screen so
   * clicking "Start with webcam" starts calibration immediately.
   */
  preloadEngine(): void {
    if (this.engine === 'pose-lite-gpu' && !this.poseTracker.isReady) {
      void this.poseTracker.init().catch(() => {
        // Defer error reporting until the user actually enables the camera.
      });
    }
  }

  async ensureEngineReady(): Promise<boolean> {
    if (this.engine === 'pose-lite-gpu' && !this.poseTracker.isReady) {
      this.loadingEngine = true;
      this.emitTelemetry(false, 0);
      try {
        await this.poseTracker.init();
        this.poseInitFailed = false;
        this.errorMsg = undefined;
      } catch (err) {
        this.poseInitFailed = true;
        this.errorMsg =
          err instanceof Error
            ? `Pose GPU failed (${err.message})`
            : 'Pose GPU unavailable on this device';
        return false;
      } finally {
        this.loadingEngine = false;
        this.emitTelemetry(false, 0);
      }
    }
    return true;
  }

  async setEngine(nextEngine: TrackerEngineId): Promise<boolean> {
    if (nextEngine === this.engine && !this.errorMsg) {
      return this.ensureEngineReady();
    }
    const prevEngine = this.engine;
    this.engine = nextEngine;
    this.errorMsg = undefined;
    if (nextEngine === 'pose-lite-gpu') {
      this.poseInitFailed = false;
    }

    const ready = await this.ensureEngineReady();
    if (!ready) {
      if (this.running) {
        this.engine = prevEngine;
      }
      this.emitTelemetry(false, 0);
      return false;
    }

    if (this.engine === 'turbo-cv') {
      this.turboTracker.beginModelCalibration();
    }
    this.gesture.resetMotionState();
    this.emitTelemetry(false, 0);
    return true;
  }

  private async requestCameraStream(): Promise<MediaStream> {
    try {
      return await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: 'user',
          width: { ideal: 320, max: 640 },
          height: { ideal: 240, max: 480 },
          frameRate: { ideal: 60, min: 24 },
        },
        audio: false,
      });
    } catch (err) {
      if (
        err instanceof Error &&
        (err.name === 'OverconstrainedError' || err.name === 'ConstraintNotSatisfiedError')
      ) {
        return navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: 'user',
            width: { ideal: 320 },
            height: { ideal: 240 },
          },
          audio: false,
        });
      }
      throw err;
    }
  }

  async startCamera(): Promise<boolean> {
    if (this.stream && this.running) {
      return this.ensureEngineReady();
    }
    this.errorMsg = undefined;
    this.poseInitFailed = false;

    if (!navigator.mediaDevices?.getUserMedia) {
      this.errorMsg = 'Webcam API unavailable in this browser';
      this.emitTelemetry(false, 0);
      return false;
    }

    try {
      this.stream = await this.requestCameraStream();

      this.video.srcObject = this.stream;
      await this.video.play();

      this.running = true;
      this.fpsFrameCount = 0;
      this.fpsWindowStartMs = performance.now();
      this.avgProcessMs = 0;
      this.lastProcessMs = 0;
      this.turboTracker.reset();

      // Ensure Pose GPU model finishes loading BEFORE calibration begins.
      // Never auto-fallback to Turbo CV if Pose GPU fails.
      const ready = await this.ensureEngineReady();
      if (!ready) {
        this.stopCamera();
        return false;
      }

      this.scheduleNextFrame();
      this.emitTelemetry(false, 0);
      return true;
    } catch (err) {
      this.errorMsg =
        err instanceof Error
          ? err.message
          : 'Camera permission denied or no webcam found';
      this.stopCamera();
      return false;
    }
  }

  stopCamera(): void {
    if (this.isRecording) {
      this.stopDiagnosticRecording();
    }
    this.running = false;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this.vfcId !== null && this.video.cancelVideoFrameCallback) {
      this.video.cancelVideoFrameCallback(this.vfcId);
      this.vfcId = null;
    }
    if (this.stream) {
      for (const track of this.stream.getTracks()) {
        track.stop();
      }
      this.stream = null;
    }
    this.video.srcObject = null;
    this.overlayCtx.clearRect(0, 0, this.overlay.width, this.overlay.height);
    this.emitTelemetry(false, 0);
  }

  beginCalibration(durationMs = 1150): void {
    if (this.engine === 'turbo-cv') {
      this.turboTracker.beginModelCalibration();
    }
    this.gesture.beginCalibration(performance.now(), durationMs);
  }

  cancelCalibration(): void {
    this.gesture.cancelCalibration();
  }

  /**
   * Records 10 seconds of webcam video + per-frame tracking telemetry and saves
   * both files to diagnostics/ via the Vite dev server so we can analyze exact motions!
   */
  async startDiagnosticRecording(
    durationMs = 10000
  ): Promise<DiagnosticRecordingResult> {
    if (!DEV_TOOLS) {
      return {
        sessionId: '',
        frameCount: 0,
        error: 'Diagnostic recording is only enabled in development builds',
      };
    }
    if (this.isRecording) {
      return {
        sessionId: '',
        frameCount: 0,
        error: 'Recording already in progress',
      };
    }
    if (!this.stream || !this.running) {
      const ok = await this.startCamera();
      if (!ok || !this.stream) {
        return {
          sessionId: '',
          frameCount: 0,
          error: 'Could not start webcam for diagnostic recording',
        };
      }
    }

    this.isRecording = true;
    this.recordStartMs = performance.now();
    this.recordDurationMs = durationMs;
    this.recordFrames = [];
    this.recordedChunks = [];

    // Start MediaRecorder on the live webcam stream
    if (typeof MediaRecorder !== 'undefined' && this.stream) {
      const mimeType = MediaRecorder.isTypeSupported('video/webm;codecs=vp8')
        ? 'video/webm;codecs=vp8'
        : MediaRecorder.isTypeSupported('video/webm')
          ? 'video/webm'
          : '';
      this.mediaRecorder = mimeType
        ? new MediaRecorder(this.stream, {
            mimeType,
            videoBitsPerSecond: 450_000,
          })
        : new MediaRecorder(this.stream);
      this.mediaRecorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          this.recordedChunks.push(ev.data);
        }
      };
      this.mediaRecorder.start(250);
    }

    this.callbacks.onRecordingState?.({
      recording: true,
      remainingSec: Math.ceil(durationMs / 1000),
      statusText: 'Stand still → Jump → Duck → Step Left → Step Right',
    });

    return new Promise<DiagnosticRecordingResult>((resolve) => {
      this.recordResolve = resolve;
      this.recordTimerId = window.setInterval(() => {
        const elapsed = performance.now() - this.recordStartMs;
        const remainMs = Math.max(0, this.recordDurationMs - elapsed);
        if (remainMs <= 0) {
          this.stopDiagnosticRecording();
        } else {
          const sec = Math.ceil(remainMs / 1000);
          const prompt =
            elapsed < 1800
              ? '1) Stand centered & still...'
              : elapsed < 4000
                ? '2) Throw 2 JABS (Punch!)'
                : elapsed < 6500
                  ? '3) Reach HIGH & PULL (Web-Swing!)'
                  : '4) Jump, Duck, Step Left & Right!';
          this.callbacks.onRecordingState?.({
            recording: true,
            remainingSec: sec,
            statusText: prompt,
          });
        }
      }, 200);
    });
  }

  stopDiagnosticRecording(): void {
    if (!this.isRecording) return;
    this.isRecording = false;
    if (this.recordTimerId !== null) {
      window.clearInterval(this.recordTimerId);
      this.recordTimerId = null;
    }

    const sessionId = new Date()
      .toISOString()
      .replace(/[:.]/g, '-')
      .slice(0, 19);
    const framesSnapshot = [...this.recordFrames];
    const resolve = this.recordResolve;
    this.recordResolve = null;

    const finalizeUpload = async (videoBlob: Blob | null) => {
      this.callbacks.onRecordingState?.({
        recording: false,
        remainingSec: 0,
        statusText: 'Saving diagnostic files...',
      });

      const payload = {
        sessionId,
        recordedAt: new Date().toISOString(),
        engine: this.engine,
        videoResolution: {
          width: this.video.videoWidth,
          height: this.video.videoHeight,
        },
        sensitivity: this.gesture.getSensitivity(),
        calibrationProfile: this.gesture.getProfile(),
        frameCount: framesSnapshot.length,
        frames: framesSnapshot,
      };

      let jsonSavedPath: string | undefined;
      let videoSavedPath: string | undefined;
      let error: string | undefined;

      if (DEV_TOOLS) {
        try {
          const jRes = await fetch(
            `/api/save-diagnostic-json?id=${encodeURIComponent(sessionId)}`,
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(payload, null, 2),
            }
          );
          if (jRes.ok) {
            const data = (await jRes.json()) as { filePath?: string };
            jsonSavedPath = data.filePath;
          }
          if (videoBlob && videoBlob.size > 0) {
            const vRes = await fetch(
              `/api/save-diagnostic-video?id=${encodeURIComponent(sessionId)}`,
              {
                method: 'POST',
                headers: { 'Content-Type': 'video/webm' },
                body: videoBlob,
              }
            );
            if (vRes.ok) {
              const data = (await vRes.json()) as { filePath?: string };
              videoSavedPath = data.filePath;
            }
          }
        } catch (err) {
          error =
            err instanceof Error ? err.message : 'Failed to save diagnostics';
        }
      }

      this.callbacks.onRecordingState?.({
        recording: false,
        remainingSec: 0,
        statusText: jsonSavedPath
          ? `Saved ${framesSnapshot.length} frames to diagnostics/`
          : error ?? 'Recording finished',
      });

      resolve?.({
        sessionId,
        frameCount: framesSnapshot.length,
        videoSavedPath,
        jsonSavedPath,
        error,
      });
    };

    if (this.mediaRecorder && this.mediaRecorder.state !== 'inactive') {
      const mr = this.mediaRecorder;
      this.mediaRecorder = null;
      mr.onstop = () => {
        const blob = new Blob(this.recordedChunks, { type: 'video/webm' });
        this.recordedChunks = [];
        void finalizeUpload(blob);
      };
      mr.stop();
    } else {
      this.mediaRecorder = null;
      void finalizeUpload(null);
    }
  }

  private scheduleNextFrame(): void {
    if (!this.running) return;

    if (typeof this.video.requestVideoFrameCallback === 'function') {
      this.vfcId = this.video.requestVideoFrameCallback((now) => {
        this.vfcId = null;
        this.onFrame(now);
        this.scheduleNextFrame();
      });
    } else {
      this.rafId = requestAnimationFrame((now) => {
        this.rafId = null;
        this.onFrame(now);
        this.scheduleNextFrame();
      });
    }
  }

  private onFrame(nowMs: number): void {
    if (!this.running || this.loadingEngine) return;
    if (this.engine === 'pose-lite-gpu' && !this.poseTracker.isReady) return;

    const sample: BodySample =
      this.engine === 'pose-lite-gpu'
        ? this.poseTracker.processFrame(this.video, nowMs)
        : this.turboTracker.processFrame(this.video, nowMs);

    const { actions, calibrationDone, calibrationProgress, calibrationPhase } =
      this.gesture.process(sample);

    this.callbacks.onMotionIntent?.(this.gesture.getLiveMotionIntent(nowMs));

    if (this.gesture.isCalibrating) {
      this.callbacks.onCalibrationProgress?.(
        calibrationProgress,
        sample.detected,
        calibrationPhase
      );
    }
    if (calibrationDone) {
      this.callbacks.onCalibrationProgress?.(1, true, 'done');
      this.callbacks.onCalibrationComplete?.();
    }

    if (actions.length > 0) {
      const latest = actions[actions.length - 1];
      if (latest.kind === 'jump') {
        this.lastTriggerLabel = 'JUMP';
        this.lastTriggerAtMs = nowMs;
      } else if (latest.kind === 'duck-start') {
        this.lastTriggerLabel = 'DUCK';
        this.lastTriggerAtMs = nowMs;
      } else if (latest.kind === 'punch') {
        this.lastTriggerLabel = latest.hand === 'left' ? 'L-PUNCH' : 'R-PUNCH';
        this.lastTriggerAtMs = nowMs;
      } else if (latest.kind === 'swing') {
        this.lastTriggerLabel = 'WEB SWING';
        this.lastTriggerAtMs = nowMs;
      } else if (latest.kind === 'lane') {
        this.lastTriggerLabel =
          latest.lane === -1 ? 'LEFT' : latest.lane === 1 ? 'RIGHT' : 'CENTER';
        this.lastTriggerAtMs = nowMs;
      }
      this.callbacks.onActions(actions);
    }

    // Record per-frame diagnostic log when recording (dev only)
    if (DEV_TOOLS && this.isRecording) {
      const dbg = this.gesture.getDebugState();
      const arm = sample.armData;
      this.recordFrames.push({
        tMs: Math.round(nowMs - this.recordStartMs),
        detected: sample.detected,
        confidence: Number(sample.confidence.toFixed(3)),
        centerX: Number(sample.centerX.toFixed(4)),
        topY: Number(sample.topY.toFixed(4)),
        centerY: Number(sample.centerY.toFixed(4)),
        bodySpan: Number(sample.bodySpan.toFixed(4)),
        filteredX: Number(dbg.filteredX.toFixed(4)),
        filteredTopY: Number(dbg.filteredTopY.toFixed(4)),
        vx: Number(dbg.vx.toFixed(3)),
        vy: Number(dbg.vy.toFixed(3)),
        upDisp: Number(dbg.upDisp.toFixed(3)),
        dxNorm: Number(dbg.dxNorm.toFixed(3)),
        lane: dbg.lane,
        isDucking: dbg.isDucking,
        handsOverhead: dbg.handsOverhead,
        leftForwardM: arm ? Number(arm.leftForwardM.toFixed(3)) : undefined,
        rightForwardM: arm ? Number(arm.rightForwardM.toFixed(3)) : undefined,
        leftElbowDeg: arm ? Math.round(arm.leftElbowDeg) : undefined,
        rightElbowDeg: arm ? Math.round(arm.rightElbowDeg) : undefined,
        leftWristAboveNose: arm
          ? Number(arm.leftWristAboveNose.toFixed(3))
          : undefined,
        rightWristAboveNose: arm
          ? Number(arm.rightWristAboveNose.toFixed(3))
          : undefined,
        processMs: Number(sample.processMs.toFixed(2)),
        actions: actions.map((a) => ({
          kind: a.kind,
          lane: a.lane,
          hand: a.hand,
        })),
      });
    }

    this.lastProcessMs = sample.processMs;
    this.avgProcessMs =
      this.avgProcessMs === 0
        ? sample.processMs
        : this.avgProcessMs * 0.85 + sample.processMs * 0.15;

    this.fpsFrameCount++;
    const elapsedFps = nowMs - this.fpsWindowStartMs;
    if (elapsedFps >= 500) {
      this.currentFps = Math.round((this.fpsFrameCount * 1000) / elapsedFps);
      this.fpsFrameCount = 0;
      this.fpsWindowStartMs = nowMs;
    }

    if (this.overlay.getClientRects().length > 0) {
      this.drawOverlay(sample, nowMs);
    }

    if (nowMs - this.lastTelemetryEmitMs >= 80) {
      this.lastTelemetryEmitMs = nowMs;
      this.emitTelemetry(sample.detected, sample.confidence);
    }
  }

  private drawOverlay(sample: BodySample, nowMs: number): void {
    const ctx = this.overlayCtx;
    const w = this.overlay.width;
    const h = this.overlay.height;
    ctx.clearRect(0, 0, w, h);

    const dbg = this.gesture.getDebugState();
    const leftX = dbg.leftBoundaryX * w;
    const rightX = dbg.rightBoundaryX * w;
    const jumpY = dbg.jumpLineY * h;
    const duckY = dbg.duckLineY * h;

    const activeLane = dbg.lane;
    ctx.fillStyle = 'rgba(56, 189, 248, 0.15)';
    if (activeLane === -1) {
      ctx.fillRect(0, 0, leftX, h);
    } else if (activeLane === 0) {
      ctx.fillRect(leftX, 0, rightX - leftX, h);
    } else {
      ctx.fillRect(rightX, 0, w - rightX, h);
    }

    ctx.save();
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.5)';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([5, 5]);
    ctx.beginPath();
    ctx.moveTo(leftX, 0);
    ctx.lineTo(leftX, h);
    ctx.moveTo(rightX, 0);
    ctx.lineTo(rightX, h);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(52, 211, 153, 0.7)';
    ctx.beginPath();
    ctx.moveTo(0, jumpY);
    ctx.lineTo(w, jumpY);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(251, 146, 60, 0.7)';
    ctx.beginPath();
    ctx.moveTo(0, duckY);
    ctx.lineTo(w, duckY);
    ctx.stroke();
    ctx.restore();

    ctx.font = '700 10px ui-monospace, SFMono-Regular, monospace';
    ctx.fillStyle = 'rgba(52, 211, 153, 0.95)';
    ctx.fillText('JUMP', 6, Math.max(11, jumpY - 3));
    ctx.fillStyle = 'rgba(251, 146, 60, 0.95)';
    ctx.fillText('DUCK', 6, Math.min(h - 4, duckY + 11));

    // Recording indicator dot on PiP
    if (this.isRecording) {
      ctx.fillStyle = '#ef4444';
      ctx.beginPath();
      ctx.arc(w - 14, 14, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#f8fafc';
      ctx.fillText('REC', w - 42, 17);
    }

    if (!sample.detected) {
      ctx.fillStyle = 'rgba(248, 113, 113, 0.9)';
      ctx.fillText('NO BODY DETECTED', 8, h - 8);
      return;
    }

    if (sample.bbox) {
      const b = sample.bbox;
      ctx.strokeStyle = dbg.isDucking
        ? '#fb923c'
        : nowMs - this.lastTriggerAtMs < 240 && this.lastTriggerLabel === 'JUMP'
          ? '#34d399'
          : '#38bdf8';
      ctx.lineWidth = 2;
      ctx.strokeRect(b.x * w, b.y * h, b.w * w, b.h * h);
    }

    if (sample.landmarks && sample.landmarks.length >= 9) {
      const lms = sample.landmarks;
      const byName = new Map(lms.map((p) => [p.name, p]));
      const pairs: Array<[string, string]> = [
        ['lShoulder', 'rShoulder'],
        ['lShoulder', 'lElbow'],
        ['lElbow', 'lWrist'],
        ['rShoulder', 'rElbow'],
        ['rElbow', 'rWrist'],
        ['lShoulder', 'lHip'],
        ['rShoulder', 'rHip'],
        ['lHip', 'rHip'],
      ];

      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      for (const [a, b] of pairs) {
        const pa = byName.get(a);
        const pb = byName.get(b);
        if (pa && pb) {
          ctx.moveTo(pa.x * w, pa.y * h);
          ctx.lineTo(pb.x * w, pb.y * h);
        }
      }
      ctx.stroke();

      ctx.fillStyle = '#f8fafc';
      for (const pt of lms) {
        const isLeftWrist = pt.name === 'lWrist';
        const isRightWrist = pt.name === 'rWrist';
        let radius = 3.2;
        if (isLeftWrist || isRightWrist) {
          const charge = isLeftWrist
            ? dbg.leftPunchCharge
            : dbg.rightPunchCharge;
          if (dbg.handsOverhead) {
            ctx.fillStyle = '#c084fc'; // violet-cyan glow when hands high for web-swing!
            radius = 6;
          } else if (charge > 0.65) {
            ctx.fillStyle = '#facc15'; // gold glow when fist thrusting forward!
            radius = 6;
          } else {
            ctx.fillStyle = '#38bdf8';
            radius = 4;
          }
        } else {
          ctx.fillStyle = '#f8fafc';
        }
        ctx.beginPath();
        ctx.arc(pt.x * w, pt.y * h, radius, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    const cx = dbg.filteredX * w;
    const ty = dbg.filteredTopY * h;
    const cy = dbg.filteredCenterY * h;

    ctx.fillStyle = '#34d399';
    ctx.beginPath();
    ctx.arc(cx, ty, 5.5, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = '#facc15';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx, cy, 6, 0, Math.PI * 2);
    ctx.stroke();
  }

  private emitTelemetry(detected: boolean, confidence: number): void {
    this.callbacks.onTelemetry?.({
      engine: this.engine,
      active: this.isActive,
      loading: this.loadingEngine,
      error: this.errorMsg,
      processMs: this.lastProcessMs,
      avgProcessMs: this.avgProcessMs,
      fps: this.currentFps,
      detected,
      confidence,
      lane: this.gesture.lane,
      isDucking: this.gesture.ducking,
      handsOverhead: this.gesture.handsOverhead,
      supportsArmActions: this.engine === 'pose-lite-gpu',
      lastTriggerLabel: this.lastTriggerLabel,
      lastTriggerAtMs: this.lastTriggerAtMs,
    });
  }
}

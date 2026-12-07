import type { SensorSource } from '@shared/protocol';
import {
  ComplementarySteeringFilter,
  deviceOrientationToQuat,
  wheelAngleFromQuaternion,
  type Quaternion,
} from '@shared/steeringMath';

export type PreferredSensorMode = 'auto' | SensorSource;

export interface SensorAvailability {
  isSecureContext: boolean;
  requiresIosPermission: boolean;
  hasGenericRotationVector: boolean;
  hasDeviceOrientation: boolean;
  hasDeviceMotion: boolean;
  isLikelyMobile: boolean;
}

interface GenericOrientationSensorLike {
  quaternion?: [number, number, number, number] | null;
  addEventListener(type: string, cb: () => void): void;
  removeEventListener(type: string, cb: () => void): void;
  start(): void;
  stop(): void;
}

type GenericOrientationCtor = new (opts?: {
  frequency?: number;
  referenceFrame?: 'device' | 'screen';
}) => GenericOrientationSensorLike;

type PermissionRequestFn = () => Promise<'granted' | 'denied'>;

function getOrientationPermissionFn(): PermissionRequestFn | null {
  const ctor = window.DeviceOrientationEvent as unknown as
    | { requestPermission?: PermissionRequestFn }
    | undefined;
  return typeof ctor?.requestPermission === 'function' ? ctor.requestPermission.bind(ctor) : null;
}

function getMotionPermissionFn(): PermissionRequestFn | null {
  const ctor = window.DeviceMotionEvent as unknown as
    | { requestPermission?: PermissionRequestFn }
    | undefined;
  return typeof ctor?.requestPermission === 'function' ? ctor.requestPermission.bind(ctor) : null;
}

export function detectSensorAvailability(): SensorAvailability {
  const win = window as unknown as Record<string, unknown>;
  const ua = navigator.userAgent || '';
  const isLikelyMobile =
    /Android|iPhone|iPad|iPod|Mobile|HarmonyOS/i.test(ua) ||
    (navigator.maxTouchPoints > 1 && window.innerWidth < 1100);

  return {
    isSecureContext: Boolean(window.isSecureContext),
    requiresIosPermission: Boolean(getOrientationPermissionFn() || getMotionPermissionFn()),
    hasGenericRotationVector:
      typeof win.RelativeOrientationSensor === 'function' ||
      typeof win.AbsoluteOrientationSensor === 'function',
    hasDeviceOrientation: 'DeviceOrientationEvent' in window,
    hasDeviceMotion: 'DeviceMotionEvent' in window,
    isLikelyMobile,
  };
}

export interface MotionSensorResult {
  activeSource: SensorSource;
  permissionDenied: boolean;
  notice: string | null;
}

/**
 * Unified mobile steering sensor manager:
 *   1. W3C RelativeOrientationSensor / AbsoluteOrientationSensor (Rotation Vector quaternion)
 *   2. DeviceOrientationEvent (iOS/Android sensor-fused Euler -> quaternion swing-twist around +Z)
 *   3. DeviceMotionEvent (accel + gyro Z complementary filter, zero compass dependency)
 *   4. Touch / virtual wheel simulator fallback
 */
export class SteeringMotionSensor {
  private preferredMode: PreferredSensorMode = 'auto';
  private activeSource: SensorSource = 'none';
  private started = false;
  private onSourceChange?: (source: SensorSource, notice: string | null) => void;

  // Generic Orientation Sensor (Rotation Vector)
  private genericSensor: GenericOrientationSensorLike | null = null;
  private genericCurrentQuat: Quaternion | null = null;
  private genericRefQuat: Quaternion | null = null;
  private genericReadingCount = 0;

  // DeviceOrientation (Euler -> Quaternion)
  private orientCurrentQuat: Quaternion | null = null;
  private orientRefQuat: Quaternion | null = null;
  private orientReadingCount = 0;

  // DeviceMotion (Complementary filter)
  private compFilter = new ComplementarySteeringFilter(0.06);
  private lastAx = 0;
  private lastAy = 0;
  private motionReadingCount = 0;

  // Latest raw wheel angle (degrees, CW/right positive)
  private currentAngleDeg = 0;
  private lastSensorTs = 0;
  private probeTimer: number | null = null;

  // Touch simulator angle override
  private touchAngleDeg = 0;

  private readonly handleOrientBound: (ev: DeviceOrientationEvent) => void;
  private readonly handleMotionBound: (ev: DeviceMotionEvent) => void;

  constructor(onSourceChange?: (source: SensorSource, notice: string | null) => void) {
    this.onSourceChange = onSourceChange;
    this.handleOrientBound = (ev) => this.onDeviceOrientation(ev);
    this.handleMotionBound = (ev) => this.onDeviceMotion(ev);
  }

  public getActiveSource(): SensorSource {
    return this.activeSource;
  }

  public getPreferredMode(): PreferredSensorMode {
    return this.preferredMode;
  }

  public setPreferredMode(mode: PreferredSensorMode): void {
    this.preferredMode = mode;
    if (mode === 'touch-sim') {
      this.setSource('touch-sim', null);
      return;
    }
    this.reselectBestSource();
  }

  public setTouchAngleDeg(deg: number): void {
    this.touchAngleDeg = deg;
  }

  public getRawAngleDeg(): number {
    if (this.activeSource === 'touch-sim' || this.preferredMode === 'touch-sim') {
      return this.touchAngleDeg;
    }
    return this.currentAngleDeg;
  }

  public isCalibrated(): boolean {
    if (this.activeSource === 'rotation-vector') return this.genericRefQuat !== null;
    if (this.activeSource === 'device-orientation') return this.orientRefQuat !== null;
    if (this.activeSource === 'complementary-imu') return this.compFilter.isCalibrated();
    if (this.activeSource === 'touch-sim') return true;
    return false;
  }

  public hasRecentHardwareSignal(): boolean {
    return (
      this.activeSource !== 'touch-sim' &&
      this.activeSource !== 'none' &&
      performance.now() - this.lastSensorTs < 1500
    );
  }

  /**
   * Must be invoked inside a user gesture handler (click/tap) so iOS 13+ Safari
   * presents the native Motion & Orientation permission dialog.
   */
  public async startWithUserGesture(forceSimulator = false): Promise<MotionSensorResult> {
    this.stop();
    this.started = true;

    if (forceSimulator || this.preferredMode === 'touch-sim') {
      this.setSource('touch-sim', '已进入触控模拟方向盘模式，可在桌面或无陀螺仪设备上直接试玩');
      return { activeSource: 'touch-sim', permissionDenied: false, notice: null };
    }

    const avail = detectSensorAvailability();
    if (!avail.isSecureContext) {
      this.setSource(
        'touch-sim',
        '当前为非 HTTPS 局域网地址，浏览器已限制读取陀螺仪；已自动切换触控方向盘。真机体感请用 npm run start:https 启动。'
      );
      return {
        activeSource: 'touch-sim',
        permissionDenied: false,
        notice: '需要 HTTPS 才能读取手机陀螺仪',
      };
    }

    // Request iOS 13+ permissions in parallel inside the click gesture
    let denied = false;
    const reqOrient = getOrientationPermissionFn();
    const reqMotion = getMotionPermissionFn();
    try {
      const results = await Promise.all([
        reqOrient ? reqOrient().catch(() => 'denied' as const) : Promise.resolve('granted' as const),
        reqMotion ? reqMotion().catch(() => 'denied' as const) : Promise.resolve('granted' as const),
      ]);
      if (results[0] === 'denied' && results[1] === 'denied') {
        denied = true;
      }
    } catch {
      denied = true;
    }

    if (denied) {
      this.setSource(
        'touch-sim',
        '陀螺仪权限被拒绝（iOS 可关闭标签页重开或重新扫码授权），已切换为触控模拟方向盘。'
      );
      return {
        activeSource: 'touch-sim',
        permissionDenied: true,
        notice: '陀螺仪权限被拒绝',
      };
    }

    // 1. Try W3C RelativeOrientationSensor (hardware rotation vector without magnetometer jump)
    this.tryStartGenericRotationVector();

    // 2. Attach DeviceOrientation (fused Euler -> quaternion swing-twist)
    if (avail.hasDeviceOrientation) {
      window.addEventListener('deviceorientation', this.handleOrientBound, { passive: true });
    }

    // 3. Attach DeviceMotion (accel + gyro Z complementary filter)
    if (avail.hasDeviceMotion) {
      window.addEventListener('devicemotion', this.handleMotionBound, { passive: true });
    }

    // 4. If no real hardware events arrive within 1100ms (e.g. desktop browser), auto-switch to touch simulator
    this.probeTimer = window.setTimeout(() => {
      if (!this.started) return;
      if (
        this.genericReadingCount === 0 &&
        this.orientReadingCount === 0 &&
        this.motionReadingCount === 0
      ) {
        this.setSource(
          'touch-sim',
          '未检测到硬件陀螺仪数据，已自动启用触控/滑块方向盘（支持拖动旋转）'
        );
      } else {
        this.reselectBestSource();
      }
    }, 1100);

    return {
      activeSource: this.activeSource,
      permissionDenied: false,
      notice: null,
    };
  }

  /** Lock current physical holding pose as neutral straight-ahead (0°). */
  public calibrateCenter(): void {
    if (this.genericCurrentQuat) {
      this.genericRefQuat = { ...this.genericCurrentQuat };
    }
    if (this.orientCurrentQuat) {
      this.orientRefQuat = { ...this.orientCurrentQuat };
    }
    if (Math.hypot(this.lastAx, this.lastAy) >= 2.0) {
      this.compFilter.calibrate(this.lastAx, this.lastAy);
    }
    this.currentAngleDeg = 0;
    this.touchAngleDeg = 0;
  }

  public stop(): void {
    this.started = false;
    if (this.probeTimer !== null) {
      window.clearTimeout(this.probeTimer);
      this.probeTimer = null;
    }
    if (this.genericSensor) {
      try {
        this.genericSensor.stop();
      } catch {
        // ignore
      }
      this.genericSensor = null;
    }
    window.removeEventListener('deviceorientation', this.handleOrientBound);
    window.removeEventListener('devicemotion', this.handleMotionBound);

    this.genericReadingCount = 0;
    this.orientReadingCount = 0;
    this.motionReadingCount = 0;
    this.genericCurrentQuat = null;
    this.genericRefQuat = null;
    this.orientCurrentQuat = null;
    this.orientRefQuat = null;
    this.compFilter.reset();
    this.currentAngleDeg = 0;
    this.activeSource = 'none';
  }

  private tryStartGenericRotationVector(): void {
    const win = window as unknown as {
      RelativeOrientationSensor?: GenericOrientationCtor;
      AbsoluteOrientationSensor?: GenericOrientationCtor;
    };
    const Ctor = win.RelativeOrientationSensor || win.AbsoluteOrientationSensor;
    if (!Ctor) return;

    try {
      const sensor = new Ctor({ frequency: 60, referenceFrame: 'device' });
      const onReading = () => {
        const q = sensor.quaternion;
        if (!q || q.length < 4) return;
        const curr: Quaternion = { x: q[0], y: q[1], z: q[2], w: q[3] };
        this.genericCurrentQuat = curr;
        if (!this.genericRefQuat) {
          this.genericRefQuat = { ...curr };
        }
        this.genericReadingCount += 1;
        this.lastSensorTs = performance.now();

        if (this.preferredMode === 'auto' || this.preferredMode === 'rotation-vector') {
          if (this.activeSource !== 'rotation-vector') {
            this.setSource('rotation-vector', null);
          }
          this.currentAngleDeg = wheelAngleFromQuaternion(curr, this.genericRefQuat);
        }
      };
      sensor.addEventListener('reading', onReading);
      sensor.addEventListener('error', () => {
        try {
          sensor.stop();
        } catch {
          // ignore
        }
        if (this.genericSensor === sensor) {
          this.genericSensor = null;
          this.reselectBestSource();
        }
      });
      sensor.start();
      this.genericSensor = sensor;
    } catch {
      this.genericSensor = null;
    }
  }

  private onDeviceOrientation(ev: DeviceOrientationEvent): void {
    if (ev.beta === null || ev.gamma === null) return;
    const alpha = ev.alpha ?? 0;
    const curr = deviceOrientationToQuat(alpha, ev.beta, ev.gamma);
    this.orientCurrentQuat = curr;
    if (!this.orientRefQuat) {
      this.orientRefQuat = { ...curr };
    }
    this.orientReadingCount += 1;
    this.lastSensorTs = performance.now();

    const shouldUse =
      this.preferredMode === 'device-orientation' ||
      (this.preferredMode === 'auto' && this.genericReadingCount === 0);

    if (shouldUse) {
      if (this.activeSource !== 'device-orientation') {
        this.setSource('device-orientation', null);
      }
      this.currentAngleDeg = wheelAngleFromQuaternion(curr, this.orientRefQuat);
    }
  }

  private onDeviceMotion(ev: DeviceMotionEvent): void {
    const acc = ev.accelerationIncludingGravity;
    if (!acc || acc.x === null || acc.y === null) return;
    this.lastAx = acc.x;
    this.lastAy = acc.y;
    this.motionReadingCount += 1;
    this.lastSensorTs = performance.now();

    // W3C DeviceMotionEvent: rotationRate.alpha is angular velocity around device +Z (screen normal)
    const gyroZ =
      ev.rotationRate && typeof ev.rotationRate.alpha === 'number'
        ? ev.rotationRate.alpha
        : null;

    const angle = this.compFilter.update(acc.x, acc.y, gyroZ, performance.now());

    const shouldUse =
      this.preferredMode === 'complementary-imu' ||
      (this.preferredMode === 'auto' &&
        this.genericReadingCount === 0 &&
        this.orientReadingCount === 0);

    if (shouldUse) {
      if (this.activeSource !== 'complementary-imu') {
        this.setSource('complementary-imu', null);
      }
      this.currentAngleDeg = angle;
    }
  }

  private reselectBestSource(): void {
    if (this.preferredMode === 'touch-sim') {
      this.setSource('touch-sim', null);
      return;
    }
    if (this.preferredMode === 'rotation-vector' && this.genericReadingCount > 0) {
      this.setSource('rotation-vector', null);
      return;
    }
    if (this.preferredMode === 'device-orientation' && this.orientReadingCount > 0) {
      this.setSource('device-orientation', null);
      return;
    }
    if (this.preferredMode === 'complementary-imu' && this.motionReadingCount > 0) {
      this.setSource('complementary-imu', null);
      return;
    }

    // Auto fallback chain
    if (this.genericReadingCount > 0) {
      this.setSource('rotation-vector', null);
    } else if (this.orientReadingCount > 0) {
      this.setSource('device-orientation', null);
    } else if (this.motionReadingCount > 0) {
      this.setSource('complementary-imu', null);
    } else if (this.started) {
      this.setSource('touch-sim', null);
    }
  }

  private setSource(next: SensorSource, notice: string | null): void {
    if (this.activeSource === next && notice === null) return;
    this.activeSource = next;
    this.onSourceChange?.(next, notice);
  }
}

export function formatSensorLabel(source: SensorSource): string {
  switch (source) {
    case 'rotation-vector':
      return '旋转矢量 (四元数)';
    case 'device-orientation':
      return '姿态融合 (四元数)';
    case 'complementary-imu':
      return 'IMU 互补滤波';
    case 'touch-sim':
      return '触控模拟';
    default:
      return '未激活';
  }
}

import {
  DEFAULT_STEERING_CONFIG,
  SteeringConfig,
  SteeringCurveMode,
  clamp,
} from './protocol.js';

export interface Quaternion {
  x: number;
  y: number;
  z: number;
  w: number;
}

const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;

export function wrapAngleDeg(deg: number): number {
  let a = ((deg + 180) % 360 + 360) % 360 - 180;
  if (a === -180) a = 180;
  return a;
}

export function quatNormalize(q: Quaternion): Quaternion {
  const len = Math.hypot(q.x, q.y, q.z, q.w);
  if (len < 1e-12) return { x: 0, y: 0, z: 0, w: 1 };
  return { x: q.x / len, y: q.y / len, z: q.z / len, w: q.w / len };
}

export function quatConjugate(q: Quaternion): Quaternion {
  return { x: -q.x, y: -q.y, z: -q.z, w: q.w };
}

export function quatMultiply(a: Quaternion, b: Quaternion): Quaternion {
  return {
    x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
    y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
    z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
    w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z,
  };
}

/**
 * Convert W3C DeviceOrientation Euler angles (intrinsic Z-X'-Y'' order)
 * to a unit quaternion mapping device-local vectors into world ENU frame.
 */
export function deviceOrientationToQuat(
  alphaDeg: number,
  betaDeg: number,
  gammaDeg: number
): Quaternion {
  const a = alphaDeg * DEG2RAD * 0.5;
  const b = betaDeg * DEG2RAD * 0.5;
  const g = gammaDeg * DEG2RAD * 0.5;

  const cZ = Math.cos(a);
  const sZ = Math.sin(a);
  const cX = Math.cos(b);
  const sX = Math.sin(b);
  const cY = Math.cos(g);
  const sY = Math.sin(g);

  // q = qZ(alpha) * qX(beta) * qY(gamma)
  return quatNormalize({
    x: cZ * sX * cY - sZ * cX * sY,
    y: cZ * cX * sY + sZ * sX * cY,
    z: sZ * cX * cY + cZ * sX * sY,
    w: cZ * cX * cY - sZ * sX * sY,
  });
}

/**
 * Compute steering-wheel rotation angle (in degrees, clockwise/right = positive,
 * counter-clockwise/left = negative) from a Rotation Vector quaternion relative to
 * the calibrated neutral quaternion `ref`.
 *
 * Uses swing-twist decomposition around the device's local +Z axis (normal pointing
 * out of the screen toward the driver), so it works identically regardless of whether
 * the phone is held in landscape-left, landscape-right, portrait, or tilted back like
 * a real racing wheel.
 */
export function wheelAngleFromQuaternion(current: Quaternion, ref: Quaternion): number {
  const qRel = quatMultiply(quatConjugate(quatNormalize(ref)), quatNormalize(current));
  // Swing-twist around local +Z = (0, 0, 1): twist = normalize(0, 0, qRel.z, qRel.w)
  const twistLen = Math.hypot(qRel.z, qRel.w);
  if (twistLen < 1e-8) return 0;
  const z = qRel.z / twistLen;
  const w = qRel.w / twistLen;
  // Right-hand rule around +Z (facing user): CCW is positive, so negate for CW = steer right (+)
  const thetaRad = 2 * Math.atan2(z, w);
  return wrapAngleDeg(-thetaRad * RAD2DEG);
}

/**
 * Gravity-projected in-plane wheel angle relative to a calibrated gravity vector.
 * Invariant to initial holding orientation (portrait / landscape-left / landscape-right)
 * AND invariant to Android (+g) vs iOS (-g) proper-acceleration sign differences!
 *
 * Returns null if the phone is nearly flat on a horizontal surface (insufficient in-plane gravity).
 */
export function wheelAngleFromGravity(
  ax: number,
  ay: number,
  refAx: number,
  refAy: number,
  minPlaneAccel = 2.4
): number | null {
  const currMag = Math.hypot(ax, ay);
  const refMag = Math.hypot(refAx, refAy);
  if (currMag < minPlaneAccel || refMag < minPlaneAccel) return null;

  const cross = refAx * ay - refAy * ax;
  const dot = refAx * ax + refAy * ay;
  return wrapAngleDeg(Math.atan2(cross, dot) * RAD2DEG);
}

/**
 * Smooth deadzone normalization:
 *   |angle| <= deadzone  -> 0
 *   |angle| >= maxAngle  -> ±1
 *   linear ramp in between with zero step discontinuity at the deadzone edge.
 */
export function applyDeadzone(
  angleDeg: number,
  deadzoneDeg: number,
  maxAngleDeg: number
): number {
  const safeMax = Math.max(10, maxAngleDeg);
  const safeDz = clamp(deadzoneDeg, 0, safeMax - 5);
  const abs = Math.abs(angleDeg);
  if (abs <= safeDz) return 0;
  const normalized = (abs - safeDz) / (safeMax - safeDz);
  return Math.sign(angleDeg) * clamp(normalized, 0, 1);
}

/**
 * Non-linear steering response curve mapping [-1, 1] -> [-1, 1].
 *
 * - `center-sensitive` (default, 中心灵敏·大角度渐钝):
 *   Rational concave curve `y = sign(x) * (k * |x|) / (1 + (k - 1) * |x|)`.
 *   At x=0 slope is `k` (>1, snappy turn-in around straight ahead);
 *   At x=1 slope is `1/k` (<1, progressively gentler near full lock).
 * - `linear`: y = x
 * - `center-smooth` (中心柔和·大角度渐锐):
 *   Convex curve `y = sign(x) * |x|^k` for precision high-speed straights.
 */
export function applySteeringCurve(
  normalized: number,
  mode: SteeringCurveMode,
  strength: number
): number {
  const x = clamp(normalized, -1, 1);
  const ax = Math.abs(x);
  if (ax === 0 || mode === 'linear') return x;

  const k = clamp(strength, 1, 3.5);
  if (mode === 'center-sensitive') {
    const y = (k * ax) / (1 + (k - 1) * ax);
    return Math.sign(x) * clamp(y, 0, 1);
  }
  // center-smooth
  return Math.sign(x) * clamp(Math.pow(ax, k), 0, 1);
}

/**
 * Time-delta-independent Exponential Moving Average (EMA) filter.
 * `tauMs = 0` disables smoothing completely.
 */
export function emaStep(prev: number, target: number, dtMs: number, tauMs: number): number {
  if (tauMs <= 0 || dtMs <= 0) return target;
  const safeDt = clamp(dtMs, 0.5, 250);
  const alpha = 1 - Math.exp(-safeDt / tauMs);
  return prev + alpha * (target - prev);
}

/**
 * Complementary filter fusing accelerometer (drift-free long term) and
 * Z-axis gyroscope rate (fast, smooth short term):
 *   angle = (1 - beta) * (angle + gyroDegPerSec * dt) + beta * accelAngle
 */
export class ComplementarySteeringFilter {
  private refAx = 0;
  private refAy = 0;
  private hasRef = false;
  private angleDeg = 0;
  private lastTsMs: number | null = null;
  private readonly accelBlend: number;

  constructor(accelBlend = 0.06) {
    this.accelBlend = clamp(accelBlend, 0.01, 0.35);
  }

  public calibrate(ax: number, ay: number): boolean {
    if (Math.hypot(ax, ay) < 2.0) return false;
    this.refAx = ax;
    this.refAy = ay;
    this.hasRef = true;
    this.angleDeg = 0;
    this.lastTsMs = null;
    return true;
  }

  public isCalibrated(): boolean {
    return this.hasRef;
  }

  public reset(): void {
    this.hasRef = false;
    this.angleDeg = 0;
    this.lastTsMs = null;
  }

  /**
   * @param ax accelerationIncludingGravity.x
   * @param ay accelerationIncludingGravity.y
   * @param gyroZDegPerSec rotationRate.alpha/gamma around screen normal (+Z, CCW positive)
   * @param timestampMs monotonic or epoch ms
   */
  public update(
    ax: number,
    ay: number,
    gyroZDegPerSec: number | null,
    timestampMs: number
  ): number {
    if (!this.hasRef) {
      if (!this.calibrate(ax, ay)) return this.angleDeg;
      this.lastTsMs = timestampMs;
      return 0;
    }

    const dtSec =
      this.lastTsMs === null ? 0 : clamp((timestampMs - this.lastTsMs) / 1000, 0, 0.1);
    this.lastTsMs = timestampMs;

    // Predict using gyro (negate because CCW around +Z is left, CW is right +)
    let predicted = this.angleDeg;
    if (gyroZDegPerSec !== null && Number.isFinite(gyroZDegPerSec) && dtSec > 0) {
      predicted = clamp(predicted - gyroZDegPerSec * dtSec, -135, 135);
    }

    const accelAngle = wheelAngleFromGravity(ax, ay, this.refAx, this.refAy);
    if (accelAngle === null) {
      this.angleDeg = predicted;
      return this.angleDeg;
    }

    if (gyroZDegPerSec === null || !Number.isFinite(gyroZDegPerSec)) {
      // Accelerometer-only fallback: gentle blend
      const diff = wrapAngleDeg(accelAngle - this.angleDeg);
      this.angleDeg = clamp(this.angleDeg + diff * 0.22, -135, 135);
    } else {
      const diff = wrapAngleDeg(accelAngle - predicted);
      this.angleDeg = clamp(predicted + diff * this.accelBlend, -135, 135);
    }

    return this.angleDeg;
  }
}

export interface SteeringSample {
  rawAngleDeg: number;
  filteredAngleDeg: number;
  linearNorm: number;
  steer: number;
}

/**
 * End-to-end stateful steering processor:
 * Raw relative wheel angle (deg) -> EMA smoothing -> deadzone -> non-linear curve -> [-1, 1].
 */
export class SteeringPipeline {
  private config: SteeringConfig;
  private filteredDeg = 0;
  private lastTsMs: number | null = null;
  private unwrappedPrevRaw = 0;
  private hasSample = false;

  constructor(initialConfig: Partial<SteeringConfig> = {}) {
    this.config = { ...DEFAULT_STEERING_CONFIG, ...initialConfig };
  }

  public setConfig(next: Partial<SteeringConfig>): void {
    this.config = { ...this.config, ...next };
  }

  public getConfig(): SteeringConfig {
    return { ...this.config };
  }

  public resetFilter(): void {
    this.filteredDeg = 0;
    this.lastTsMs = null;
    this.unwrappedPrevRaw = 0;
    this.hasSample = false;
  }

  public process(rawAngleDeg: number, timestampMs: number): SteeringSample {
    const safeRaw = Number.isFinite(rawAngleDeg) ? rawAngleDeg : 0;

    // Prevent violent wrap-around glitch near ±180° when over-rotating
    let clampedRaw = safeRaw;
    if (this.hasSample) {
      const delta = wrapAngleDeg(safeRaw - this.unwrappedPrevRaw);
      clampedRaw = clamp(this.unwrappedPrevRaw + delta, -145, 145);
    } else {
      clampedRaw = clamp(safeRaw, -145, 145);
      this.hasSample = true;
    }
    this.unwrappedPrevRaw = clampedRaw;

    const dtMs = this.lastTsMs === null ? 16.67 : timestampMs - this.lastTsMs;
    this.lastTsMs = timestampMs;

    this.filteredDeg = emaStep(this.filteredDeg, clampedRaw, dtMs, this.config.smoothingTauMs);

    const signedAngle = this.config.invertSteer ? -this.filteredDeg : this.filteredDeg;
    const linearNorm = applyDeadzone(
      signedAngle,
      this.config.deadzoneDeg,
      this.config.maxAngleDeg
    );
    const steer = applySteeringCurve(
      linearNorm,
      this.config.curveMode,
      this.config.curveStrength
    );

    return {
      rawAngleDeg: Math.round(clampedRaw * 10) / 10,
      filteredAngleDeg: Math.round(this.filteredDeg * 10) / 10,
      linearNorm,
      steer,
    };
  }
}

/**
 * Generates sample points for rendering a live SVG preview of the active steering curve.
 */
export function sampleSteeringCurve(
  mode: SteeringCurveMode,
  strength: number,
  deadzoneRatio = 0,
  steps = 48
): Array<{ x: number; y: number }> {
  const pts: Array<{ x: number; y: number }> = [];
  const dz = clamp(deadzoneRatio, 0, 0.4);
  for (let i = 0; i <= steps; i++) {
    const x = -1 + (2 * i) / steps;
    const ax = Math.abs(x);
    const afterDz = ax <= dz ? 0 : Math.sign(x) * ((ax - dz) / (1 - dz));
    const y = applySteeringCurve(afterDz, mode, strength);
    pts.push({ x, y });
  }
  return pts;
}

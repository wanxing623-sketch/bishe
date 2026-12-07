import { describe, expect, it } from 'vitest';
import {
  ComplementarySteeringFilter,
  SteeringPipeline,
  applyDeadzone,
  applySteeringCurve,
  deviceOrientationToQuat,
  quatMultiply,
  wheelAngleFromGravity,
  wheelAngleFromQuaternion,
  type Quaternion,
} from '../shared/steeringMath';

function quatAxisAngle(ax: number, ay: number, az: number, deg: number): Quaternion {
  const len = Math.hypot(ax, ay, az);
  const rad = (deg * Math.PI) / 180;
  const s = Math.sin(rad * 0.5) / len;
  return { x: ax * s, y: ay * s, z: az * s, w: Math.cos(rad * 0.5) };
}

describe('steeringMath', () => {
  it('computes exact CW(+) / CCW(-) wheel angle via quaternion swing-twist regardless of holding pose', () => {
    const poses: Quaternion[] = [
      // Portrait upright
      deviceOrientationToQuat(0, 90, 0),
      // Tilted back 35 deg like a GT steering wheel
      deviceOrientationToQuat(42, 55, 0),
      // Landscape-left upright
      deviceOrientationToQuat(15, 0, -90),
      // Landscape-right tilted 30 deg back
      deviceOrientationToQuat(120, 12, 60),
    ];

    for (const ref of poses) {
      // CW rotation around local +Z (screen normal pointing at user) is negative right-hand angle
      const turnRight32 = quatMultiply(ref, quatAxisAngle(0, 0, 1, -32));
      const turnLeft45 = quatMultiply(ref, quatAxisAngle(0, 0, 1, 45));

      expect(wheelAngleFromQuaternion(turnRight32, ref)).toBeCloseTo(32, 3);
      expect(wheelAngleFromQuaternion(turnLeft45, ref)).toBeCloseTo(-45, 3);
      expect(wheelAngleFromQuaternion(ref, ref)).toBeCloseTo(0, 5);
    }
  });

  it('computes identical gravity-projected steering angle for Android (+g), iOS (-g), portrait, and landscape', () => {
    const deg = 30;
    const rad = (deg * Math.PI) / 180;
    const g = 9.81;

    // 1. Android portrait upright: g0 = (0, +g); CW turn moves world UP to (-g sin, +g cos)
    expect(wheelAngleFromGravity(-g * Math.sin(rad), g * Math.cos(rad), 0, g)).toBeCloseTo(30, 3);
    // 2. iOS portrait upright (flipped sign): g0 = (0, -g)
    expect(wheelAngleFromGravity(g * Math.sin(rad), -g * Math.cos(rad), 0, -g)).toBeCloseTo(30, 3);
    // 3. Android landscape-left (90° CCW from portrait): +X points UP -> g0 = (+g, 0)
    //    CW turn 30° moves world UP to (+g cos, +g sin)
    expect(wheelAngleFromGravity(g * Math.cos(rad), g * Math.sin(rad), g, 0)).toBeCloseTo(30, 3);
    // 4. Android landscape-right (90° CW): -X points UP -> g0 = (-g, 0)
    //    CW turn 30° moves world UP to (-g cos, -g sin)
    expect(wheelAngleFromGravity(-g * Math.cos(rad), -g * Math.sin(rad), -g, 0)).toBeCloseTo(
      30,
      3
    );
    // 5. Left turn (-25°)
    const lrad = (25 * Math.PI) / 180;
    expect(wheelAngleFromGravity(g * Math.sin(lrad), g * Math.cos(lrad), 0, g)).toBeCloseTo(-25, 3);
    // 6. Phone lying flat on a table returns null
    expect(wheelAngleFromGravity(0.2, -0.3, 0, g)).toBeNull();
  });

  it('applies smooth continuous deadzone without step jump', () => {
    expect(applyDeadzone(0, 4, 54)).toBe(0);
    expect(applyDeadzone(3.99, 4, 54)).toBe(0);
    expect(applyDeadzone(-4.0, 4, 54)).toBe(0);
    expect(applyDeadzone(4.5, 4, 54)).toBeCloseTo(0.01, 4);
    expect(applyDeadzone(29, 4, 54)).toBeCloseTo(0.5, 4);
    expect(applyDeadzone(54, 4, 54)).toBe(1);
    expect(applyDeadzone(-70, 4, 54)).toBe(-1);
  });

  it('implements center-sensitive (中心灵敏·大角度渐钝) non-linear curve accurately', () => {
    const k = 2.0;
    // Exact endpoints and zero
    expect(applySteeringCurve(0, 'center-sensitive', k)).toBe(0);
    expect(applySteeringCurve(1, 'center-sensitive', k)).toBe(1);
    expect(applySteeringCurve(-1, 'center-sensitive', k)).toBe(-1);

    // Odd symmetry
    const pos = applySteeringCurve(0.3, 'center-sensitive', k);
    const neg = applySteeringCurve(-0.3, 'center-sensitive', k);
    expect(pos).toBeCloseTo(-neg, 6);

    // Concave: more responsive than linear near center, diminishing slope near full lock
    expect(pos).toBeGreaterThan(0.3);
    const slopeNearZero =
      (applySteeringCurve(0.1, 'center-sensitive', k) - 0) / 0.1;
    const slopeNearLock =
      (1 - applySteeringCurve(0.9, 'center-sensitive', k)) / 0.1;
    expect(slopeNearZero).toBeGreaterThan(1.5);
    expect(slopeNearLock).toBeLessThan(0.65);

    // Center-smooth is convex (< linear near center)
    expect(applySteeringCurve(0.3, 'center-smooth', k)).toBeLessThan(0.3);
    // Linear is identity
    expect(applySteeringCurve(0.42, 'linear', k)).toBeCloseTo(0.42, 6);
  });

  it('eliminates long-term gyro drift in ComplementarySteeringFilter', () => {
    const filter = new ComplementarySteeringFilter(0.08);
    filter.calibrate(0, 9.81);

    // Feed constant stationary gravity with biased gyro (+5 deg/s drift bias) for 3 seconds
    let angle = 0;
    for (let i = 1; i <= 180; i++) {
      angle = filter.update(0, 9.81, 5.0, i * 16.67);
    }
    // Pure gyro integration would have drifted to -15°; complementary filter clamps error < 1.2°
    expect(Math.abs(angle)).toBeLessThan(1.2);
  });

  it('smooths step jitter via EMA inside SteeringPipeline and respects invertSteer', () => {
    const pipe = new SteeringPipeline({
      maxAngleDeg: 50,
      deadzoneDeg: 2,
      smoothingTauMs: 40,
      curveMode: 'center-sensitive',
      curveStrength: 1.8,
      invertSteer: false,
    });
    const s1 = pipe.process(0, 0);
    expect(s1.steer).toBe(0);

    // Sudden 40° jump should be damped on the very first 16ms frame
    const s2 = pipe.process(40, 16);
    expect(s2.filteredAngleDeg).toBeGreaterThan(5);
    expect(s2.filteredAngleDeg).toBeLessThan(25);
    expect(s2.steer).toBeGreaterThan(0);

    // After settling, approaches target angle
    let last = s2;
    for (let t = 32; t <= 400; t += 16) {
      last = pipe.process(40, t);
    }
    expect(last.filteredAngleDeg).toBeGreaterThan(39);

    pipe.setConfig({ invertSteer: true });
    const inv = pipe.process(40, 416);
    expect(inv.steer).toBeLessThan(-0.7);
  });
});

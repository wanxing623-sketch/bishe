import { describe, expect, it } from 'vitest';
import { buildCoastalTrack, projectOntoTrack } from '../src/game/track';
import { VehiclePhysics } from '../src/game/vehiclePhysics';

describe('track & vehiclePhysics', () => {
  const track = buildCoastalTrack(480);

  it('builds a smooth closed circuit without self-intersections', () => {
    expect(track.totalLength).toBeGreaterThan(1000);
    expect(track.totalLength).toBeLessThan(2400);

    const n = track.samples.length;
    const minClearance = track.barrierHalfWidth * 2 + 6; // both guardrails + margin
    const minIndexSep = 35;

    for (let i = 0; i < n; i += 2) {
      const a = track.samples[i];
      for (let j = i + minIndexSep; j < n; j += 2) {
        if (n - (j - i) < minIndexSep) continue;
        const b = track.samples[j];
        const dist = Math.hypot(a.x - b.x, a.z - b.z);
        expect(dist).toBeGreaterThan(minClearance);
      }
    }
  });

  it('classifies asphalt and runoff accurately in projectOntoTrack', () => {
    const s = track.samples[0];
    const center = projectOntoTrack(track, s.x, s.z, 0);
    expect(Math.abs(center.lateralOffset)).toBeLessThan(0.05);
    expect(center.surface).toBe('asphalt');

    const offRight = projectOntoTrack(track, s.x + s.rx * 10, s.z + s.rz * 10, 0);
    expect(offRight.lateralOffset).toBeCloseTo(10, 1);
    expect(offRight.surface).toBe('runoff');
  });

  it('accelerates straight, steers RIGHT (+X when heading -Z) on positive steer, and resolves barrier collisions', () => {
    const physics = new VehiclePhysics(track, 3);
    physics.startFreeDrive();

    const startZ = physics.state.z;
    // Straight full throttle for 2 seconds
    for (let i = 0; i < 120; i++) {
      physics.step({ steer: 0, throttle: 1, brake: 0, gearMode: 'D' }, 1 / 60);
    }
    expect(physics.state.speedKmh).toBeGreaterThan(60);
    expect(physics.state.z).toBeLessThan(startZ - 15); // traveling toward -Z

    // Now steer RIGHT (+0.8) -> car must move toward +X (right side of start straight)
    const xBefore = physics.state.x;
    let collided = false;
    for (let i = 0; i < 150; i++) {
      const evs = physics.step({ steer: 0.8, throttle: 0.9, brake: 0, gearMode: 'D' }, 1 / 60);
      if (evs.some((e) => e.event === 'collision')) collided = true;
    }
    expect(physics.state.x).toBeGreaterThan(xBefore + 3);
    expect(collided).toBe(true);
    // Must stay clamped inside guardrail width (no tunneling)
    expect(Math.abs(physics.state.projection.lateralOffset)).toBeLessThanOrEqual(
      track.barrierHalfWidth
    );

    // Braking brings car cleanly to a stop
    let reachedZero = false;
    for (let i = 0; i < 150; i++) {
      physics.step({ steer: 0, throttle: 0, brake: 1, gearMode: 'D' }, 1 / 60);
      if (physics.state.speedKmh === 0) {
        reachedZero = true;
        break;
      }
    }
    expect(reachedZero).toBe(true);

    // Continuing to hold brake while stopped triggers smart auto-reverse (gear 'R')
    for (let i = 0; i < 60; i++) {
      physics.step({ steer: 0, throttle: 0, brake: 1, gearMode: 'D' }, 1 / 60);
    }
    expect(physics.state.gear).toBe('R');
    expect(physics.state.forwardSpeed).toBeLessThan(-1);
  });
});

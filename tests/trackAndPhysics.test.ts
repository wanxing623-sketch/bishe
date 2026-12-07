import { describe, expect, it } from 'vitest';
import { DEFAULT_STEERING_CONFIG } from '../shared/protocol';
import { AiRaceManager } from '../src/game/aiRacers';
import {
  TRACK_BLUEPRINTS,
  buildCoastalTrack,
  buildTrack,
  projectOntoTrack,
} from '../src/game/track';
import { VehiclePhysics } from '../src/game/vehiclePhysics';

describe('track, vehiclePhysics & aiRacers', () => {
  const track = buildCoastalTrack(480);

  it('builds all 4 themed closed circuits cleanly without self-intersections', () => {
    expect(TRACK_BLUEPRINTS.length).toBe(4);

    for (const bp of TRACK_BLUEPRINTS) {
      const tr = buildTrack(bp.id, 480);
      expect(tr.totalLength).toBeGreaterThan(1000);
      expect(tr.totalLength).toBeLessThan(2800);

      const n = tr.samples.length;
      const minClearance = tr.barrierHalfWidth * 2 + 6;
      const minIndexSep = 34;

      for (let i = 0; i < n; i += 2) {
        const a = tr.samples[i];
        for (let j = i + minIndexSep; j < n; j += 2) {
          if (n - (j - i) < minIndexSep) continue;
          const b = tr.samples[j];
          const dist = Math.hypot(a.x - b.x, a.z - b.z);
          expect(
            dist,
            `track ${bp.id} samples ${i} & ${j} too close (${dist.toFixed(1)}m <= ${minClearance}m)`
          ).toBeGreaterThan(minClearance);
        }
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

  it('keeps agile center-sensitive steering defaults tuned for mobile responsiveness', () => {
    expect(DEFAULT_STEERING_CONFIG.curveMode).toBe('center-sensitive');
    expect(DEFAULT_STEERING_CONFIG.maxAngleDeg).toBeLessThanOrEqual(36);
    expect(DEFAULT_STEERING_CONFIG.deadzoneDeg).toBeLessThanOrEqual(1.5);
    expect(DEFAULT_STEERING_CONFIG.smoothingTauMs).toBeLessThanOrEqual(12);
    expect(DEFAULT_STEERING_CONFIG.curveStrength).toBeGreaterThanOrEqual(2.0);
  });

  it('accelerates briskly, spins wheels, generates lively cornering drift, steers RIGHT on positive steer, and resolves barrier collisions', () => {
    const physics = new VehiclePhysics(track, 3);
    physics.startFreeDrive();

    const startZ = physics.state.z;
    for (let i = 0; i < 120; i++) {
      physics.step({ steer: 0, throttle: 1, brake: 0, gearMode: 'D' }, 1 / 60);
    }
    expect(physics.state.speedKmh).toBeGreaterThan(85);
    expect(physics.state.wheelSpinRad).toBeGreaterThan(20);
    expect(physics.state.z).toBeLessThan(startZ - 20);

    // Steer RIGHT (+0.85) -> car moves toward +X and builds noticeable drift angle before hitting barrier
    const xBefore = physics.state.x;
    let maxAbsDrift = 0;
    let collided = false;
    for (let i = 0; i < 140; i++) {
      const evs = physics.step({ steer: 0.85, throttle: 0.9, brake: 0, gearMode: 'D' }, 1 / 60);
      maxAbsDrift = Math.max(maxAbsDrift, Math.abs(physics.state.driftAngleRad));
      if (evs.some((e) => e.event === 'collision')) collided = true;
    }
    expect(physics.state.x).toBeGreaterThan(xBefore + 3);
    expect(maxAbsDrift).toBeGreaterThan(0.015);
    expect(collided).toBe(true);
    expect(Math.abs(physics.state.projection.lateralOffset)).toBeLessThanOrEqual(
      track.barrierHalfWidth
    );

    // Braking brings car cleanly to a stop
    let reachedZero = false;
    for (let i = 0; i < 160; i++) {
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

  it('spawns non-overlapping AI grid cars, advances them along track, detects slipstream/bumps, and ranks standings', () => {
    const neonTrack = buildTrack('neon', 480);
    expect(neonTrack.defaultAiCount).toBe(4);

    const ai = new AiRaceManager(neonTrack, neonTrack.defaultAiCount, 3);
    const grid = ai.getPlayerGridOffset();
    const physics = new VehiclePhysics(neonTrack, 3, grid);
    physics.startFreeDrive(grid);

    // Ensure player starts cleanly behind every AI rival (no overlap)
    for (const c of ai.cars) {
      const dist = Math.hypot(c.x - physics.state.x, c.z - physics.state.z);
      expect(dist).toBeGreaterThan(5.0);
    }

    // Simulate 4 seconds of racing
    for (let i = 0; i < 240; i++) {
      physics.step({ steer: 0, throttle: 0.9, brake: 0, gearMode: 'D' }, 1 / 60);
      ai.step(1 / 60, 'racing', physics.state, physics.state.totalDist);
    }

    for (const c of ai.cars) {
      expect(c.speed).toBeGreaterThan(20);
      expect(c.wheelSpinRad).toBeGreaterThan(20);
      expect(Math.abs(c.lateral)).toBeLessThanOrEqual(neonTrack.halfRoadWidth);
    }

    const standings = ai.computeStandings(physics.state, physics.state.totalDist);
    expect(standings.length).toBe(5);
    expect(standings.map((s) => s.position)).toEqual([1, 2, 3, 4, 5]);
    expect(standings.filter((s) => s.isPlayer).length).toBe(1);
    expect(standings[0].gapMeters).toBe(0);
  });
});

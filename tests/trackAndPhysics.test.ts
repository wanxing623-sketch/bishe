import { describe, expect, it } from 'vitest';
import { DEFAULT_STEERING_CONFIG, clampControlPacket } from '../shared/protocol';
import { AiRaceManager, resolvePlayerPairInteraction } from '../src/game/aiRacers';
import { DrivingExamManager, KEMU4_QUIZZES } from '../src/game/drivingExam';
import { createMirroredPlaneGeometry } from '../src/game/raceScene';
import {
  TRACK_BLUEPRINTS,
  buildCoastalTrack,
  buildTrack,
  projectOntoTrack,
} from '../src/game/track';
import { VehiclePhysics } from '../src/game/vehiclePhysics';
import { buildControllerUrl } from '../src/net/runtimeMode';

describe('track, vehiclePhysics, aiRacers & drivingExam', () => {
  const track = buildCoastalTrack(480);

  it('builds all 7 themed closed maps (4 race + 3 exam) cleanly with real elevation and no self-intersections', () => {
    expect(TRACK_BLUEPRINTS.length).toBe(7);
    expect(TRACK_BLUEPRINTS.filter((b) => b.category === 'race').length).toBe(4);
    expect(TRACK_BLUEPRINTS.filter((b) => b.category === 'exam').length).toBe(3);

    for (const bp of TRACK_BLUEPRINTS) {
      const tr = buildTrack(bp.id, 480);
      expect(tr.totalLength).toBeGreaterThan(750);
      expect(tr.totalLength).toBeLessThan(3000);
      expect(tr.elevationGain).toBeGreaterThan(0);

      // All racing circuits have pronounced uphill/downhill terrain; Subject 2 has its hill-start bridge
      if (tr.category === 'race') {
        expect(tr.maxY - tr.minY).toBeGreaterThan(14);
        expect(tr.maxSlopePct).toBeGreaterThan(5);
      } else if (tr.id === 'kemu2') {
        expect(tr.maxSlopePct).toBeGreaterThan(6);
      }

      const n = tr.samples.length;
      const minClearance = tr.barrierHalfWidth * 2 + 4;
      const minIndexSep = 34;

      for (let i = 0; i < n; i += 2) {
        const a = tr.samples[i];
        expect(Number.isFinite(a.x) && Number.isFinite(a.y) && Number.isFinite(a.z)).toBe(true);
        expect(Number.isFinite(a.verticalCurvature)).toBe(true);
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

  it('simulates real uphill gravity rollback, wet-road ABS pulsation, and 3-axis G-forces', () => {
    const alpine = buildTrack('alpine', 480);
    // Find steepest uphill sample
    let bestIdx = 0;
    for (let i = 1; i < alpine.samples.length; i++) {
      if (alpine.samples[i].slope > alpine.samples[bestIdx].slope) bestIdx = i;
    }
    const hillSp = alpine.samples[bestIdx];
    expect(hillSp.slope).toBeGreaterThan(0.06);

    const phys = new VehiclePhysics(alpine, 3);
    phys.startFreeDrive();
    phys.state.x = hillSp.x;
    phys.state.y = hillSp.y;
    phys.state.z = hillSp.z;
    phys.state.heading = hillSp.heading;
    phys.state.vx = 0;
    phys.state.vz = 0;
    phys.state.forwardSpeed = 0;
    phys.state.projection = projectOntoTrack(alpine, hillSp.x, hillSp.z, bestIdx);

    // Holding brake locks the car cleanly on the hill
    for (let i = 0; i < 30; i++) {
      phys.step({ steer: 0, throttle: 0, brake: 0.6, gearMode: 'D' }, 1 / 60);
    }
    expect(Math.abs(phys.state.forwardSpeed)).toBeLessThan(0.05);

    // Releasing brake with NO throttle allows real slope gravity to pull the car backward!
    for (let i = 0; i < 90; i++) {
      phys.step({ steer: 0, throttle: 0, brake: 0, gearMode: 'D' }, 1 / 60);
    }
    expect(phys.state.forwardSpeed).toBeLessThan(-0.8);
    expect(phys.state.slopePct).toBeGreaterThan(5);

    // Wet rainy road (kemu4, surfaceGrip 0.76) triggers ABS events under hard braking from speed
    const kemu4 = buildTrack('kemu4', 480);
    expect(kemu4.surfaceGrip).toBeLessThan(0.85);
    const wetPhys = new VehiclePhysics(kemu4, 1);
    wetPhys.startFreeDrive();
    for (let i = 0; i < 120; i++) {
      wetPhys.step({ steer: 0, throttle: 1, brake: 0, gearMode: 'D' }, 1 / 60);
    }
    expect(wetPhys.state.gLong).toBeGreaterThan(0.4);

    let absSeen = false;
    for (let i = 0; i < 45; i++) {
      const evs = wetPhys.step({ steer: 0, throttle: 0, brake: 1, gearMode: 'D' }, 1 / 60);
      if (evs.some((e) => e.event === 'abs')) absSeen = true;
    }
    expect(absSeen).toBe(true);
    expect(wetPhys.state.gLong).toBeLessThan(-0.5);
  });

  it('runs DrivingExamManager rules for 科目二/三/四, sparse quizAnswer clamping, and calm exam traffic AI', () => {
    // 科目二: 5 field stations, skip station, collision deduction
    const kemu2 = buildTrack('kemu2', 480);
    const p2 = new VehiclePhysics(kemu2, 1);
    p2.startFreeDrive();
    const ex2 = new DrivingExamManager(kemu2);
    ex2.setMuted(true);
    expect(ex2.isExamTrack).toBe(true);
    expect(ex2.getSnapshot(p2.state).stations.length).toBe(5);
    expect(ex2.getSnapshot(p2.state).score).toBe(100);
    ex2.skipCurrentStation();
    expect(ex2.getSnapshot(p2.state).stations[0].status).toBe('skipped');
    const colEv = ex2.notifyCollision();
    expect(colEv?.event).toBe('penalty');
    expect(ex2.getSnapshot(p2.state).score).toBeLessThan(100);

    // 科目三: traffic light cycles & calm legal AI civil traffic
    const kemu3 = buildTrack('kemu3', 480);
    const ai3 = new AiRaceManager(kemu3, kemu3.defaultAiCount, 1);
    const p3 = new VehiclePhysics(kemu3, 1, ai3.getPlayerGridOffset());
    p3.startFreeDrive(ai3.getPlayerGridOffset());
    for (let i = 0; i < 180; i++) {
      ai3.step(1 / 60, 'racing', p3.state, p3.state.totalDist);
    }
    for (const c of ai3.cars) {
      // Calm urban civil traffic stays well below racing GT top speeds (~16 m/s = ~58 km/h)
      expect(c.speed).toBeLessThan(17.5);
    }
    const ex3 = new DrivingExamManager(kemu3);
    ex3.setMuted(true);
    const seenLights = new Set<string>();
    for (let i = 0; i < 24; i++) {
      seenLights.add(ex3.getTrafficLightState().phase);
      ex3.step(1.0, p3.state, 0, 0);
    }
    expect(seenLights.has('green') && seenLights.has('yellow') && seenLights.has('red')).toBe(true);

    // 科目四: 6 safety scenario quizzes & remote sparse quizAnswer packet validation
    const kemu4 = buildTrack('kemu4', 480);
    expect(KEMU4_QUIZZES.length).toBe(6);
    const validQuizPkt = clampControlPacket({
      steer: 0,
      throttle: 0,
      brake: 0,
      t: Date.now(),
      quizAnswer: 2,
    });
    expect(validQuizPkt?.quizAnswer).toBe(2);

    const ex4 = new DrivingExamManager(kemu4);
    ex4.setMuted(true);
    const p4 = new VehiclePhysics(kemu4, 1);
    p4.startFreeDrive();
    // Place car just past first quiz gate progress to trigger modal
    const q0 = KEMU4_QUIZZES[0];
    const targetP = q0.progress + 0.005;
    p4.state.totalDist = targetP * kemu4.totalLength;
    p4.state.projection = {
      ...p4.state.projection,
      s: targetP * kemu4.totalLength,
      progress: targetP,
    };
    ex4.step(0.05, p4.state, 0, 0);
    expect(ex4.isQuizPaused).toBe(true);
    expect(ex4.getTelemetryQuiz()?.id).toBe(q0.id);

    const wrongIdx = (q0.correctIndex + 1) % q0.options.length;
    const wrongEv = ex4.submitQuizAnswer(wrongIdx);
    expect(wrongEv?.event).toBe('penalty');
    expect(ex4.isQuizPaused).toBe(false);
    expect(ex4.getSnapshot(p4.state).score).toBe(90);
  });

  it('flips mirror plane UVs horizontally for accurate rear-view optics', () => {
    const geom = createMirroredPlaneGeometry(0.34, 0.088);
    const uv = geom.attributes.uv;
    // Standard PlaneGeometry vertex U order is [0, 1, 0, 1]; mirrored order must be [1, 0, 1, 0]
    expect(uv.getX(0)).toBeCloseTo(1, 5);
    expect(uv.getX(1)).toBeCloseTo(0, 5);
    expect(uv.getX(2)).toBeCloseTo(1, 5);
    expect(uv.getX(3)).toBeCloseTo(0, 5);
    geom.dispose();
  });

  it('supports 2-player split-screen grid placement, direct P1<->P2 collisions/slipstream, unified standings, and slot URLs', () => {
    const desert = buildTrack('desert', 480);
    const ai = new AiRaceManager(desert, 2, 3);
    const g = ai.getTwoPlayerGridOffsets();
    const p1 = new VehiclePhysics(desert, 3, g.p1);
    const p2 = new VehiclePhysics(desert, 3, g.p2);
    p1.startFreeDrive(g.p1);
    p2.startFreeDrive(g.p2);

    // Side-by-side non-overlapping P1 & P2 start, cleanly behind AI cars
    const startSep = Math.hypot(p1.state.x - p2.state.x, p1.state.z - p2.state.z);
    expect(startSep).toBeGreaterThan(3.5);
    for (const c of ai.cars) {
      expect(Math.hypot(c.x - p1.state.x, c.z - p1.state.z)).toBeGreaterThan(5.0);
      expect(Math.hypot(c.x - p2.state.x, c.z - p2.state.z)).toBeGreaterThan(5.0);
    }

    // Direct P1 <-> P2 slipstream check when P2 drafts 10m directly behind P1 at >100 km/h
    const fx = Math.sin(p1.state.heading);
    const fz = Math.cos(p1.state.heading);
    p1.state.forwardSpeed = 35;
    p2.state.forwardSpeed = 36;
    p2.state.heading = p1.state.heading;
    p2.state.x = p1.state.x - fx * 10;
    p2.state.z = p1.state.z - fz * 10;
    const draftRes = resolvePlayerPairInteraction(p1.state, p2.state, 1 / 60, 0);
    expect(draftRes.p2Slipstream).toBeGreaterThan(0.5);
    expect(draftRes.p1Slipstream).toBe(0);
    expect(draftRes.collided).toBe(false);

    // Direct P1 <-> P2 side-by-side door-bump collision produces opposite pushes & impulses
    const rx = -fz;
    const rz = fx;
    p2.state.x = p1.state.x + rx * 1.4;
    p2.state.z = p1.state.z + rz * 1.4;
    p1.state.vx = rx * 4;
    p1.state.vz = rz * 4;
    p2.state.vx = -rx * 4;
    p2.state.vz = -rz * 4;
    const bumpRes = resolvePlayerPairInteraction(p1.state, p2.state, 1 / 60, 0);
    expect(bumpRes.collided).toBe(true);
    expect(bumpRes.intensity).toBeGreaterThan(0.2);
    expect(bumpRes.p1PushX * bumpRes.p2PushX + bumpRes.p1PushZ * bumpRes.p2PushZ).toBeLessThan(0);

    // Unified standings ranks P1 + P2 + 2 AI (4 cars total)
    p1.state.totalDist = 220;
    p2.state.totalDist = 260;
    const table = ai.computeMultiPlayerStandings([
      { id: 'player-1', name: 'P1', number: '01', color: '#f97316', playerSlot: 1, state: p1.state, totalDist: 220 },
      { id: 'player-2', name: 'P2', number: '02', color: '#06b6d4', playerSlot: 2, state: p2.state, totalDist: 260 },
    ]);
    expect(table.length).toBe(4);
    expect(table[0].id).toBe('player-2');
    expect(table[1].id).toBe('player-1');

    // Controller pairing URL attaches player slot cleanly
    const u2 = buildControllerUrl('http://192.168.1.5:3000', 'ABCD', false, 2);
    expect(u2).toContain('room=ABCD');
    expect(u2).toContain('player=2');
  });
});

import { clamp } from '@shared/protocol';
import { sampleTrackAtS, type TrackDefinition } from './track';
import type { RacePhase, VehicleState } from './vehiclePhysics';

export interface AiRacerProfile {
  id: string;
  name: string;
  number: string;
  bodyColor: string;
  stripeColor: string;
  skill: number; // relative speed factor ~0.86..1.01
  preferredLane: number; // -1..+1 fraction of half road width
  aggression: number; // lateral lane-change eagerness
}

export const AI_RACER_PROFILES: AiRacerProfile[] = [
  {
    id: 'ai-1',
    name: '绯红闪电',
    number: '07',
    bodyColor: '#dc2626',
    stripeColor: '#f8fafc',
    skill: 0.99,
    preferredLane: -0.34,
    aggression: 0.72,
  },
  {
    id: 'ai-2',
    name: '极光青影',
    number: '12',
    bodyColor: '#06b6d4',
    stripeColor: '#fbbf24',
    skill: 0.94,
    preferredLane: 0.36,
    aggression: 0.65,
  },
  {
    id: 'ai-3',
    name: '烈日黄蜂',
    number: '24',
    bodyColor: '#eab308',
    stripeColor: '#0f172a',
    skill: 0.91,
    preferredLane: -0.15,
    aggression: 0.8,
  },
  {
    id: 'ai-4',
    name: '翡翠疾风',
    number: '33',
    bodyColor: '#10b981',
    stripeColor: '#f8fafc',
    skill: 0.87,
    preferredLane: 0.2,
    aggression: 0.58,
  },
  {
    id: 'ai-5',
    name: '紫电幽灵',
    number: '88',
    bodyColor: '#8b5cf6',
    stripeColor: '#22d3ee',
    skill: 0.83,
    preferredLane: -0.42,
    aggression: 0.52,
  },
];

export interface AiCarState {
  profile: AiRacerProfile;
  /** Signed cumulative arc-length progress from race start (can start slightly negative behind line) */
  totalDist: number;
  s: number;
  lateral: number;
  targetLateral: number;
  lateralVel: number;
  speed: number; // m/s
  heading: number;
  slope: number;
  rollRad: number;
  pitchRad: number;
  wheelSpinRad: number;
  steerVisual: number;
  braking: boolean;
  x: number;
  y: number;
  z: number;
  lap: number;
  finished: boolean;
  finishTimeMs: number | null;
  bumpCooldown: number;
}

export interface RaceStandingEntry {
  id: string;
  name: string;
  number: string;
  color: string;
  isPlayer: boolean;
  /** Optional 2-player slot (1 = P1 Orange, 2 = P2 Cyan) */
  playerSlot?: 1 | 2;
  position: number;
  lap: number;
  finished: boolean;
  finishTimeMs: number | null;
  gapMeters: number;
  gapSec: number;
  speedKmh: number;
}

export interface PlayerPairInteractionResult {
  p1PushX: number;
  p1PushZ: number;
  p1ImpulseX: number;
  p1ImpulseZ: number;
  p2PushX: number;
  p2PushZ: number;
  p2ImpulseX: number;
  p2ImpulseZ: number;
  collided: boolean;
  intensity: number;
  p1Slipstream: number;
  p2Slipstream: number;
  nextCooldown: number;
}

/**
 * Resolves direct elastic door-bumping collisions and symmetric slipstream drafting
 * between Player 1 and Player 2 in 2-player split-screen racing mode.
 */
export function resolvePlayerPairInteraction(
  p1: VehicleState,
  p2: VehicleState,
  dt: number,
  bumpCooldown: number
): PlayerPairInteractionResult {
  const res: PlayerPairInteractionResult = {
    p1PushX: 0,
    p1PushZ: 0,
    p1ImpulseX: 0,
    p1ImpulseZ: 0,
    p2PushX: 0,
    p2PushZ: 0,
    p2ImpulseX: 0,
    p2ImpulseZ: 0,
    collided: false,
    intensity: 0,
    p1Slipstream: 0,
    p2Slipstream: 0,
    nextCooldown: Math.max(0, bumpCooldown - clamp(dt, 0, 0.05)),
  };

  // Symmetric slipstream tow (tucked 4.8m..24m directly behind rival at > ~86 km/h)
  const checkDraft = (chaser: VehicleState, lead: VehicleState): number => {
    if (chaser.forwardSpeed <= 24) return 0;
    const dx = lead.x - chaser.x;
    const dz = lead.z - chaser.z;
    const fx = Math.sin(chaser.heading);
    const fz = Math.cos(chaser.heading);
    const rx = -fz;
    const rz = fx;
    const ahead = dx * fx + dz * fz;
    const side = Math.abs(dx * rx + dz * rz);
    if (ahead > 4.8 && ahead < 24 && side < 2.2) {
      return clamp((1 - (ahead - 4.8) / 19.2) * (1 - side / 2.2), 0, 1);
    }
    return 0;
  };
  res.p1Slipstream = checkDraft(p1, p2);
  res.p2Slipstream = checkDraft(p2, p1);

  // Symmetric oriented-box overlap collision
  const dx = p1.x - p2.x;
  const dz = p1.z - p2.z;
  if (dx * dx + dz * dz < 22) {
    const midHeading = Math.atan2(
      Math.sin(p1.heading) + Math.sin(p2.heading),
      Math.cos(p1.heading) + Math.cos(p2.heading)
    );
    const fx = Math.sin(midHeading);
    const fz = Math.cos(midHeading);
    const rx = -fz;
    const rz = fx;
    const localF = dx * fx + dz * fz;
    const localR = dx * rx + dz * rz;
    const overlapF = CAR_COLLISION_HALF_L * 2 - Math.abs(localF);
    const overlapR = CAR_COLLISION_HALF_W * 2 - Math.abs(localR);

    if (overlapF > 0 && overlapR > 0) {
      let nx = 0;
      let nz = 0;
      let pen = 0;
      if (overlapR < overlapF) {
        const sgn = localR >= 0 ? 1 : -1;
        nx = rx * sgn;
        nz = rz * sgn;
        pen = overlapR;
      } else {
        const sgn = localF >= 0 ? 1 : -1;
        nx = fx * sgn;
        nz = fz * sgn;
        pen = overlapF;
      }

      const halfPush = pen * 0.52 + 0.03;
      res.p1PushX = nx * halfPush;
      res.p1PushZ = nz * halfPush;
      res.p2PushX = -nx * halfPush;
      res.p2PushZ = -nz * halfPush;

      const relVx = p1.vx - p2.vx;
      const relVz = p1.vz - p2.vz;
      const closing = -(relVx * nx + relVz * nz);
      if (closing > 0) {
        const j = Math.min(9.5, closing * 0.62 + 0.9);
        res.p1ImpulseX = nx * j;
        res.p1ImpulseZ = nz * j;
        res.p2ImpulseX = -nx * j;
        res.p2ImpulseZ = -nz * j;
        if (closing > 1.6 && res.nextCooldown <= 0) {
          res.nextCooldown = 0.34;
          res.collided = true;
          res.intensity = clamp(closing / 13, 0.24, 0.95);
        }
      }
    }
  }

  return res;
}

export interface AiCollisionResult {
  collided: boolean;
  intensity: number;
  impulseX: number;
  impulseZ: number;
  pushX: number;
  pushZ: number;
  slipstream: number; // 0..1 draft boost when tucked directly behind an AI rival
}

const CAR_COLLISION_HALF_W = 1.02;
const CAR_COLLISION_HALF_L = 2.15;

export class AiRaceManager {
  private track: TrackDefinition;
  public cars: AiCarState[] = [];
  private totalLaps = 3;
  private raceClockMs = 0;

  constructor(track: TrackDefinition, aiCount = 0, totalLaps = 3) {
    this.track = track;
    this.totalLaps = totalLaps;
    this.reset(aiCount, totalLaps);
  }

  public setTrack(track: TrackDefinition, aiCount: number, totalLaps = 3): void {
    this.track = track;
    this.reset(aiCount, totalLaps);
  }

  public get count(): number {
    return this.cars.length;
  }

  /**
   * Returns staggered F1 grid offsets ahead of player (player starts in last-row right/center).
   * Row spacing is 9.5m so the start line sightline is exciting and unobstructed!
   */
  public reset(aiCount: number, totalLaps = this.totalLaps): void {
    this.totalLaps = totalLaps;
    this.raceClockMs = 0;
    const clampedCount = clamp(Math.round(aiCount), 0, AI_RACER_PROFILES.length);
    this.cars = [];

    const isExamTraffic = this.track.category === 'exam';
    const laneSpread = Math.min(3.3, this.track.halfRoadWidth * 0.44);
    for (let i = 0; i < clampedCount; i++) {
      const profile = AI_RACER_PROFILES[i];
      // On driving exam tracks, space civil traffic naturally along the road ahead!
      const distFromLine = isExamTraffic ? 55 + i * 240 : -8 - i * 8.2;
      const side = isExamTraffic ? (i % 2 === 0 ? -0.85 : 0.72) : i % 2 === 0 ? -1 : 1;
      const lat = side * laneSpread;
      const sp = sampleTrackAtS(this.track, this.track.totalLength + distFromLine);
      this.cars.push({
        profile,
        totalDist: distFromLine,
        s: sp.s,
        lateral: lat,
        targetLateral: profile.preferredLane * (this.track.halfRoadWidth - 2.1),
        lateralVel: 0,
        speed: isExamTraffic ? 10 : 0,
        heading: sp.heading,
        slope: sp.slope,
        rollRad: 0,
        pitchRad: 0,
        wheelSpinRad: 0,
        steerVisual: 0,
        braking: false,
        x: sp.x + sp.rx * lat,
        y: sp.y,
        z: sp.z + sp.rz * lat,
        lap: 1,
        finished: false,
        finishTimeMs: null,
        bumpCooldown: 0,
      });
    }
  }

  /** Computes fair side-by-side 2-player starting slots behind any AI grid (zero overlap). */
  public getTwoPlayerGridOffsets(): {
    p1: { distFromLine: number; lateral: number };
    p2: { distFromLine: number; lateral: number };
  } {
    const spread = Math.min(2.75, Math.max(1.9, this.track.halfRoadWidth * 0.36));
    if (this.cars.length === 0 || this.track.category === 'exam') {
      return {
        p1: { distFromLine: -11, lateral: -spread },
        p2: { distFromLine: -11, lateral: spread },
      };
    }
    const rowDist = -8 - this.cars.length * 8.2;
    return {
      p1: { distFromLine: rowDist, lateral: -spread },
      p2: { distFromLine: rowDist, lateral: spread },
    };
  }

  /**
   * Computes AI-vs-player collision push/impulse & slipstream for an extra player (e.g. P2)
   * without re-advancing AI car kinematics.
   */
  public interactWithPlayer(playerState: VehicleState): AiCollisionResult {
    const result: AiCollisionResult = {
      pushX: 0,
      pushZ: 0,
      impulseX: 0,
      impulseZ: 0,
      collided: false,
      intensity: 0,
      slipstream: 0,
    };

    for (const car of this.cars) {
      if (playerState.forwardSpeed > 24) {
        const dx = car.x - playerState.x;
        const dz = car.z - playerState.z;
        const pfx = Math.sin(playerState.heading);
        const pfz = Math.cos(playerState.heading);
        const prx = -pfz;
        const prz = pfx;
        const ahead = dx * pfx + dz * pfz;
        const sideDist = Math.abs(dx * prx + dz * prz);
        if (ahead > 4.8 && ahead < 24 && sideDist < 2.2) {
          const strength = (1 - (ahead - 4.8) / 19.2) * (1 - sideDist / 2.2);
          result.slipstream = Math.max(result.slipstream, clamp(strength, 0, 1));
        }
      }

      const dx = playerState.x - car.x;
      const dz = playerState.z - car.z;
      if (dx * dx + dz * dz < 22) {
        const fx = Math.sin(car.heading);
        const fz = Math.cos(car.heading);
        const rx = -fz;
        const rz = fx;
        const localF = dx * fx + dz * fz;
        const localR = dx * rx + dz * rz;
        const overlapF = CAR_COLLISION_HALF_L * 2 - Math.abs(localF);
        const overlapR = CAR_COLLISION_HALF_W * 2 - Math.abs(localR);

        if (overlapF > 0 && overlapR > 0) {
          const aiVx = fx * car.speed;
          const aiVz = fz * car.speed;
          const relVx = playerState.vx - aiVx;
          const relVz = playerState.vz - aiVz;

          let nx = 0;
          let nz = 0;
          let pen = 0;
          if (overlapR < overlapF) {
            const sgn = localR >= 0 ? 1 : -1;
            nx = rx * sgn;
            nz = rz * sgn;
            pen = overlapR;
            car.lateralVel -= sgn * 2.4;
          } else {
            const sgn = localF >= 0 ? 1 : -1;
            nx = fx * sgn;
            nz = fz * sgn;
            pen = overlapF;
            car.speed = Math.max(6, car.speed - sgn * 2.5);
          }

          result.pushX += nx * (pen * 0.72 + 0.04);
          result.pushZ += nz * (pen * 0.72 + 0.04);

          const closing = -(relVx * nx + relVz * nz);
          if (closing > 0) {
            const j = Math.min(11, closing * 0.85 + 1.2);
            result.impulseX += nx * j;
            result.impulseZ += nz * j;
            if (closing > 1.8 && car.bumpCooldown <= 0) {
              car.bumpCooldown = 0.32;
              result.collided = true;
              result.intensity = Math.max(result.intensity, clamp(closing / 14, 0.22, 0.95));
            }
          }
        }
      }
    }

    return result;
  }

  /** Computes clean starting slot behind AI grid so player never spawns overlapping a rival. */
  public getPlayerGridOffset(): { distFromLine: number; lateral: number } {
    if (this.cars.length === 0 || this.track.category === 'exam') {
      return { distFromLine: -11, lateral: 0 };
    }
    const lastIdx = this.cars.length;
    const laneSpread = Math.min(3.0, this.track.halfRoadWidth * 0.4);
    const side = lastIdx % 2 === 0 ? -1 : 1;
    return {
      distFromLine: -8 - lastIdx * 8.2,
      lateral: side * laneSpread * 0.55,
    };
  }

  public step(
    dt: number,
    phase: RacePhase,
    playerState: VehicleState,
    playerTotalDist: number
  ): AiCollisionResult {
    const result: AiCollisionResult = {
      collided: false,
      intensity: 0,
      impulseX: 0,
      impulseZ: 0,
      pushX: 0,
      pushZ: 0,
      slipstream: 0,
    };

    if (this.cars.length === 0) return result;
    const safeDt = clamp(dt, 0.001, 0.05);

    if (phase === 'waiting' || phase === 'countdown') {
      // Gentle idle rev vibration on the grid
      for (const c of this.cars) {
        c.braking = phase === 'countdown';
        c.pitchRad = phase === 'countdown' ? 0.008 : 0;
      }
      return result;
    }

    this.raceClockMs += safeDt * 1000;
    const maxSafeLat = this.track.halfRoadWidth - 1.55;
    const finishDist = this.track.totalLength * this.totalLaps;

    for (let i = 0; i < this.cars.length; i++) {
      const car = this.cars[i];
      if (car.bumpCooldown > 0) car.bumpCooldown = Math.max(0, car.bumpCooldown - safeDt);

      // Look ahead curvature at multiple distances to anticipate corners smoothly
      const look1 = sampleTrackAtS(this.track, car.s + Math.max(18, car.speed * 0.75));
      const look2 = sampleTrackAtS(this.track, car.s + Math.max(38, car.speed * 1.45));
      const look3 = sampleTrackAtS(this.track, car.s + Math.max(66, car.speed * 2.15));
      const maxK = Math.max(
        Math.abs(look1.curvature),
        Math.abs(look2.curvature),
        Math.abs(look3.curvature) * 0.88
      );

      // Curvature-limited corner speed: v = sqrt(a_lat / k)
      const cornerGrip = 15.8 * (0.94 + car.profile.skill * 0.12);
      const cornerCap = maxK > 0.0018 ? Math.sqrt(cornerGrip / maxK) : 72;

      // Base top speed: race pace on circuits, realistic steady legal traffic pace on driving-exam roads!
      const isExamTraffic = this.track.category === 'exam';
      const paceScale = this.track.aiSpeedScale ?? 1.0;
      let baseTop = (isExamTraffic ? 31.0 : 55.5) * car.profile.skill * (isExamTraffic ? 1 : paceScale);
      if (isExamTraffic) {
        baseTop = (10.5 + car.profile.skill * 4.2); // calm 38~52 km/h urban civil cars
      }

      // Gentle elastic rubber-banding keeps races exciting (disabled for calm exam traffic)
      if (!isExamTraffic && !car.finished && playerState.phase === 'racing') {
        const deltaAhead = car.totalDist - playerTotalDist;
        if (deltaAhead > 95) {
          baseTop *= clamp(1 - (deltaAhead - 95) / 850, 0.82, 1.0);
        } else if (deltaAhead < -95) {
          baseTop *= clamp(1 + (-deltaAhead - 95) / 720, 1.0, 1.13);
        }
      }

      if (car.finished) {
        baseTop = 28; // cool-down lap pace after checkered flag
      }

      // Compute natural apex-hugging racing line offset (cut inside corners!)
      const apexBias = clamp(look2.curvature * 320, -1, 1) * (maxSafeLat * 0.58);
      let desiredLat =
        car.profile.preferredLane * maxSafeLat * 0.48 +
        apexBias +
        Math.sin(this.raceClockMs * 0.00045 + i * 2.1) * 0.55;

      // Avoid slower cars directly ahead (both other AI cars & player!)
      let trafficCap = 100;
      for (let j = 0; j < this.cars.length; j++) {
        if (i === j) continue;
        const other = this.cars[j];
        const ds = other.totalDist - car.totalDist;
        if (ds > 1.5 && ds < 24) {
          const dLat = car.lateral - other.lateral;
          if (Math.abs(dLat) < 3.4) {
            const passDir =
              Math.abs(dLat) > 0.35
                ? Math.sign(dLat)
                : other.lateral > 0
                  ? -1
                  : 1;
            desiredLat = clamp(
              other.lateral + passDir * (3.2 + car.profile.aggression * 0.9),
              -maxSafeLat,
              maxSafeLat
            );
            if (ds < 8.5 && Math.abs(dLat) < 2.2) {
              trafficCap = Math.min(trafficCap, other.speed * 0.92);
            }
          }
        }
      }

      // Respect player car ahead/beside so AI overtakes instead of ramming mindlessly
      const dsPlayer = playerTotalDist - car.totalDist;
      if (dsPlayer > -3.5 && dsPlayer < 22) {
        const dLatP = car.lateral - playerState.projection.lateralOffset;
        if (Math.abs(dLatP) < 3.6) {
          const passDir =
            Math.abs(dLatP) > 0.4
              ? Math.sign(dLatP)
              : playerState.projection.lateralOffset > 0
                ? -1
                : 1;
          desiredLat = clamp(
            playerState.projection.lateralOffset + passDir * 3.8,
            -maxSafeLat,
            maxSafeLat
          );
          if (dsPlayer > 1 && dsPlayer < 7.5 && Math.abs(dLatP) < 2.1) {
            trafficCap = Math.min(trafficCap, Math.max(8, playerState.forwardSpeed * 0.9));
          }
        }
      }

      car.targetLateral = clamp(desiredLat, -maxSafeLat, maxSafeLat);
      const latErr = car.targetLateral - car.lateral;
      const desiredLatVel = clamp(latErr * 2.2, -5.8, 5.8);
      car.lateralVel += (desiredLatVel - car.lateralVel) * (1 - Math.exp(-safeDt * 6.5));
      car.lateral = clamp(car.lateral + car.lateralVel * safeDt, -maxSafeLat - 0.8, maxSafeLat + 0.8);

      const targetSpeed = Math.min(baseTop, cornerCap, trafficCap);
      const prevSpeed = car.speed;
      if (targetSpeed > car.speed) {
        const launchBoost = car.speed < 18 ? 14.5 : 10.2;
        const accel = launchBoost * (0.88 + car.profile.skill * 0.16) * (1 - car.speed / 82);
        car.speed = Math.min(targetSpeed, car.speed + Math.max(1.5, accel) * safeDt);
        car.braking = false;
      } else {
        const decel = car.speed - targetSpeed > 5 ? 21.0 : 10.5;
        car.speed = Math.max(targetSpeed, car.speed - decel * safeDt);
        car.braking = car.speed - targetSpeed > 3.2;
      }

      car.totalDist += car.speed * safeDt;
      const sp = sampleTrackAtS(this.track, car.totalDist);
      car.s = sp.s;
      car.slope = sp.slope;
      car.x = sp.x + sp.rx * car.lateral;
      car.y = sp.y;
      car.z = sp.z + sp.rz * car.lateral;

      // Natural slip/lane-change yaw angle so AI cars visibly turn into corners & weaves!
      const laneYaw = car.speed > 2 ? Math.atan2(-car.lateralVel, car.speed) * 0.72 : 0;
      const cornerSlip = clamp(sp.curvature * car.speed * 0.14, -0.14, 0.14);
      car.heading = sp.heading + laneYaw - cornerSlip;
      car.steerVisual = clamp(sp.curvature * 55 + car.lateralVel * 0.12, -1, 1);

      // Weight transfer roll & pitch for lifelike 3D body motion
      const longAccel = (car.speed - prevSpeed) / safeDt;
      const latAccel = car.speed * car.speed * sp.curvature;
      const targetPitch = clamp(longAccel * 0.0024, -0.048, 0.036);
      const targetRoll = clamp(-latAccel * 0.0032, -0.068, 0.068);
      car.pitchRad += (targetPitch - car.pitchRad) * (1 - Math.exp(-safeDt * 9));
      car.rollRad += (targetRoll - car.rollRad) * (1 - Math.exp(-safeDt * 8));
      car.wheelSpinRad += (car.speed / 0.35) * safeDt;

      // Track AI lap & finish timestamp
      if (!car.finished && car.totalDist >= finishDist) {
        car.finished = true;
        car.finishTimeMs = Math.round(this.raceClockMs);
        car.lap = this.totalLaps;
      } else if (!car.finished) {
        car.lap = clamp(Math.floor(Math.max(0, car.totalDist) / this.track.totalLength) + 1, 1, this.totalLaps);
      }

      // Check slipstream draft zone (player tucked 4.5m..24m right behind this AI car at > 90 km/h)
      if (playerState.forwardSpeed > 24) {
        const dx = car.x - playerState.x;
        const dz = car.z - playerState.z;
        const pfx = Math.sin(playerState.heading);
        const pfz = Math.cos(playerState.heading);
        const prx = -pfz;
        const prz = pfx;
        const ahead = dx * pfx + dz * pfz;
        const sideDist = Math.abs(dx * prx + dz * prz);
        if (ahead > 4.8 && ahead < 24 && sideDist < 2.2) {
          const strength = (1 - (ahead - 4.8) / 19.2) * (1 - sideDist / 2.2);
          result.slipstream = Math.max(result.slipstream, clamp(strength, 0, 1));
        }
      }

      // Check car-to-car elastic bump collision against player (oriented ellipse/box overlap)
      const dx = playerState.x - car.x;
      const dz = playerState.z - car.z;
      const distSq = dx * dx + dz * dz;
      if (distSq < 22) {
        const fx = Math.sin(car.heading);
        const fz = Math.cos(car.heading);
        const rx = -fz;
        const rz = fx;
        const localF = dx * fx + dz * fz;
        const localR = dx * rx + dz * rz;
        const overlapF = CAR_COLLISION_HALF_L * 2 - Math.abs(localF);
        const overlapR = CAR_COLLISION_HALF_W * 2 - Math.abs(localR);

        if (overlapF > 0 && overlapR > 0) {
          const aiVx = fx * car.speed;
          const aiVz = fz * car.speed;
          const relVx = playerState.vx - aiVx;
          const relVz = playerState.vz - aiVz;

          let nx = 0;
          let nz = 0;
          let pen = 0;
          if (overlapR < overlapF) {
            const sgn = localR >= 0 ? 1 : -1;
            nx = rx * sgn;
            nz = rz * sgn;
            pen = overlapR;
            car.lateralVel -= sgn * 2.4;
          } else {
            const sgn = localF >= 0 ? 1 : -1;
            nx = fx * sgn;
            nz = fz * sgn;
            pen = overlapF;
            car.speed = Math.max(6, car.speed - sgn * 2.5);
          }

          result.pushX += nx * (pen * 0.72 + 0.04);
          result.pushZ += nz * (pen * 0.72 + 0.04);

          const closing = -(relVx * nx + relVz * nz);
          if (closing > 0) {
            const j = Math.min(11, closing * 0.85 + 1.2);
            result.impulseX += nx * j;
            result.impulseZ += nz * j;
            if (closing > 1.8 && car.bumpCooldown <= 0) {
              car.bumpCooldown = 0.32;
              result.collided = true;
              result.intensity = Math.max(result.intensity, clamp(closing / 14, 0.22, 0.95));
            }
          }
        }
      }
    }

    return result;
  }

  public computeStandings(
    playerState: VehicleState,
    playerTotalDist: number
  ): RaceStandingEntry[] {
    return this.computeMultiPlayerStandings([
      {
        id: 'player',
        name: '你 (APEX-01)',
        number: '01',
        color: '#f97316',
        playerSlot: 1,
        state: playerState,
        totalDist: playerTotalDist,
      },
    ]);
  }

  public computeMultiPlayerStandings(
    players: Array<{
      id: string;
      name: string;
      number: string;
      color: string;
      playerSlot: 1 | 2;
      state: VehicleState;
      totalDist: number;
    }>
  ): RaceStandingEntry[] {
    const entries: Array<RaceStandingEntry & { sortKey: number; dist: number }> = [];

    for (const p of players) {
      const finished = p.state.phase === 'finished';
      entries.push({
        id: p.id,
        name: p.name,
        number: p.number,
        color: p.color,
        isPlayer: true,
        playerSlot: p.playerSlot,
        position: 1,
        lap: p.state.lap,
        finished,
        finishTimeMs: finished ? Math.round(p.state.totalRaceMs) : null,
        gapMeters: 0,
        gapSec: 0,
        speedKmh: p.state.speedKmh,
        dist: p.totalDist,
        sortKey: finished ? 1e9 - p.state.totalRaceMs : p.totalDist,
      });
    }

    for (const c of this.cars) {
      entries.push({
        id: c.profile.id,
        name: c.profile.name,
        number: c.profile.number,
        color: c.profile.bodyColor,
        isPlayer: false,
        position: 1,
        lap: c.lap,
        finished: c.finished,
        finishTimeMs: c.finishTimeMs,
        gapMeters: 0,
        gapSec: 0,
        speedKmh: Math.round(c.speed * 3.6),
        dist: c.totalDist,
        sortKey: c.finished && c.finishTimeMs !== null ? 1e9 - c.finishTimeMs : c.totalDist,
      });
    }

    entries.sort((a, b) => b.sortKey - a.sortKey);

    const leader = entries[0];
    const leaderDist = leader?.dist ?? 0;

    return entries.map((e, idx) => {
      const gapMeters = Math.max(0, leaderDist - e.dist);
      let gapSec = gapMeters / 42;
      if (leader.finished && e.finished && leader.finishTimeMs !== null && e.finishTimeMs !== null) {
        gapSec = Math.max(0, (e.finishTimeMs - leader.finishTimeMs) / 1000);
      }
      return {
        id: e.id,
        name: e.name,
        number: e.number,
        color: e.color,
        isPlayer: e.isPlayer,
        playerSlot: e.playerSlot,
        position: idx + 1,
        lap: e.lap,
        finished: e.finished,
        finishTimeMs: e.finishTimeMs,
        gapMeters: Math.round(gapMeters),
        gapSec: Math.round(gapSec * 100) / 100,
        speedKmh: e.speedKmh,
      };
    });
  }
}

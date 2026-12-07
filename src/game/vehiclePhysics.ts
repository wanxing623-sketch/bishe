import type { GearLabel, TelemetryEvent } from '@shared/protocol';
import { clamp } from '@shared/protocol';
import { projectOntoTrack, type TrackDefinition, type TrackProjection } from './track';

export type RacePhase = 'waiting' | 'countdown' | 'racing' | 'finished';

export interface DriverInput {
  steer: number; // -1 (left) .. +1 (right)
  throttle: number; // 0 .. 1
  brake: number; // 0 .. 1
  gearMode: 'D' | 'R';
}

export interface PhysicsEvent {
  event: TelemetryEvent;
  intensity: number;
}

export interface VehicleState {
  x: number;
  y: number;
  z: number;
  vx: number;
  vz: number;
  heading: number; // rad, forward = (sin(h), cos(h))
  yawRate: number; // rad/s
  forwardSpeed: number; // m/s signed
  lateralSpeed: number; // m/s signed
  speedKmh: number; // non-negative display km/h
  slipRatio: number; // 0..1 tire screech / drift intensity
  steerVisual: number; // smoothed -1..1 for cockpit wheel
  wheelAngleRad: number; // front wheel angle
  gear: GearLabel;
  gearIndex: number; // 0=R, 1..6=D gears
  gearMode: 'D' | 'R';
  rpm: number;
  maxRpm: number;
  pitchRad: number; // weight transfer (+ = nose up accel, - = nose dive brake)
  rollRad: number; // cornering body roll
  suspensionBump: number; // vertical rumble offset (m)
  cameraShake: number; // 0..1 collision impact shake
  surface: 'asphalt' | 'curb' | 'runoff';
  wrongWay: boolean;
  projection: TrackProjection;

  // Race & timing state
  phase: RacePhase;
  countdownTimer: number; // 3.5 -> 0
  countdownLights: number; // 0..5 red lights, -1 = GO green
  lap: number;
  totalLaps: number;
  furthestSector: number; // 0..3 sequential anti-cheat checkpoints
  currentLapMs: number;
  bestLapMs: number | null;
  lastLapMs: number | null;
  totalRaceMs: number;
  lapTimes: number[];
  collisionCount: number;
}

const GEAR_SPEED_BOUNDS_MPS = [0, 14.5, 24.5, 34.5, 44.5, 54.0, 63.0]; // top ~226 km/h
const IDLE_RPM = 1150;
const MAX_RPM = 7800;
const SHIFT_UP_RPM = 7200;
const SHIFT_DOWN_RPM = 3100;
const CAR_HALF_WIDTH = 1.02;

function normalizeAngle(rad: number): number {
  let a = ((rad + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
  if (a === -Math.PI) a = Math.PI;
  return a;
}

export class VehiclePhysics {
  private readonly track: TrackDefinition;
  public state: VehicleState;
  private lastCountdownStep = 0;
  private reverseHoldTimer = 0;
  private bumpPhase = 0;

  constructor(track: TrackDefinition, totalLaps = 3) {
    this.track = track;
    this.state = this.createInitialState(totalLaps, 'waiting');
  }

  public createInitialState(totalLaps = 3, phase: RacePhase = 'waiting'): VehicleState {
    // Place car just behind the start/finish gantry on sample index 4 (facing forward -Z)
    const startIdx = this.track.samples.length - 4;
    const s = this.track.samples[startIdx];
    const proj = projectOntoTrack(this.track, s.x, s.z, startIdx);

    return {
      x: s.x,
      y: s.y,
      z: s.z,
      vx: 0,
      vz: 0,
      heading: s.heading,
      yawRate: 0,
      forwardSpeed: 0,
      lateralSpeed: 0,
      speedKmh: 0,
      slipRatio: 0,
      steerVisual: 0,
      wheelAngleRad: 0,
      gear: 'D',
      gearIndex: 1,
      gearMode: 'D',
      rpm: IDLE_RPM,
      maxRpm: MAX_RPM,
      pitchRad: 0,
      rollRad: 0,
      suspensionBump: 0,
      cameraShake: 0,
      surface: 'asphalt',
      wrongWay: false,
      projection: proj,

      phase,
      countdownTimer: phase === 'countdown' ? 3.2 : 0,
      countdownLights: phase === 'countdown' ? 1 : 0,
      lap: 1,
      totalLaps,
      furthestSector: 0,
      currentLapMs: 0,
      bestLapMs: null,
      lastLapMs: null,
      totalRaceMs: 0,
      lapTimes: [],
      collisionCount: 0,
    };
  }

  public startCountdown(): void {
    const prevBest = this.state.bestLapMs;
    this.state = this.createInitialState(this.state.totalLaps, 'countdown');
    this.state.bestLapMs = prevBest;
    this.lastCountdownStep = 0;
    this.reverseHoldTimer = 0;
  }

  public startFreeDrive(): void {
    const prevBest = this.state.bestLapMs;
    this.state = this.createInitialState(this.state.totalLaps, 'racing');
    this.state.bestLapMs = prevBest;
    this.state.countdownLights = -1;
    this.reverseHoldTimer = 0;
  }

  public resetToTrack(): void {
    const proj = this.state.projection;
    this.state.x = proj.x;
    this.state.y = proj.y;
    this.state.z = proj.z;
    this.state.heading = proj.heading;
    this.state.vx = 0;
    this.state.vz = 0;
    this.state.forwardSpeed = 0;
    this.state.lateralSpeed = 0;
    this.state.speedKmh = 0;
    this.state.yawRate = 0;
    this.state.pitchRad = 0;
    this.state.rollRad = 0;
    this.state.wrongWay = false;
    this.state.gearIndex = 1;
    this.state.gearMode = 'D';
    this.state.gear = '1';
    this.reverseHoldTimer = 0;
  }

  public step(rawInput: DriverInput, rawDt: number): PhysicsEvent[] {
    const dt = clamp(rawDt, 0.001, 0.05);
    const st = this.state;
    const events: PhysicsEvent[] = [];

    const steerIn = clamp(rawInput.steer, -1, 1);
    const throttleIn = clamp(rawInput.throttle, 0, 1);
    const brakeIn = clamp(rawInput.brake, 0, 1);

    // Smooth visual wheel even while idle/waiting so phone calibration feedback is instant!
    const wheelBlend = 1 - Math.exp(-dt * 20);
    st.steerVisual += (steerIn - st.steerVisual) * wheelBlend;
    st.cameraShake = Math.max(0, st.cameraShake - dt * 2.8);

    // Waiting state: allow revving engine gently & testing steering wheel live on the grid
    if (st.phase === 'waiting') {
      const targetRpm = IDLE_RPM + throttleIn * 4400;
      st.rpm += (targetRpm - st.rpm) * (1 - Math.exp(-dt * 8));
      st.gear = rawInput.gearMode === 'R' ? 'R' : 'N';
      st.pitchRad += (throttleIn * 0.008 - st.pitchRad) * (1 - Math.exp(-dt * 8));
      return events;
    }

    // Countdown lights (5 lights turning on, then GO!)
    if (st.phase === 'countdown') {
      st.countdownTimer -= dt;
      const elapsed = 3.2 - st.countdownTimer;
      const stepNum = Math.min(5, Math.max(1, Math.floor(elapsed / 0.56) + 1));
      st.countdownLights = stepNum;
      if (stepNum > this.lastCountdownStep) {
        this.lastCountdownStep = stepNum;
        events.push({ event: 'countdown', intensity: 0.45 });
      }
      // Allow launch revving during countdown
      const targetRpm = IDLE_RPM + throttleIn * 5200;
      st.rpm += (targetRpm - st.rpm) * (1 - Math.exp(-dt * 10));
      st.gear = '1';
      if (st.countdownTimer <= 0) {
        st.phase = 'racing';
        st.countdownLights = -1;
        events.push({ event: 'countdown', intensity: 1.0 });
      }
      return events;
    }

    // Racing or cool-down finished state (gentle throttle limit after finish)
    const activeThrottle = st.phase === 'finished' ? 0 : throttleIn;
    const activeBrake = st.phase === 'finished' ? Math.max(0.35, brakeIn) : brakeIn;

    // Smart auto-reverse: either explicit 'R' mode OR holding brake while stopped
    let effectiveMode: 'D' | 'R' = rawInput.gearMode;
    if (effectiveMode === 'D') {
      if (st.forwardSpeed < 0.6 && activeBrake > 0.45 && activeThrottle < 0.1) {
        this.reverseHoldTimer += dt;
        if (this.reverseHoldTimer > 0.35) {
          effectiveMode = 'R';
        }
      } else if (activeThrottle > 0.1 || st.forwardSpeed > 1.0) {
        this.reverseHoldTimer = 0;
      }
    } else {
      this.reverseHoldTimer = 0;
    }
    st.gearMode = effectiveMode;

    // Decompose world velocity into vehicle local frame
    const fx = Math.sin(st.heading);
    const fz = Math.cos(st.heading);
    const rx = -fz; // right vector in Three.js Y-up: forward(sin,0,cos) x up(0,1,0) = (-cos,0,sin)
    const rz = fx;

    let vFwd = st.vx * fx + st.vz * fz;
    let vLat = st.vx * rx + st.vz * rz;

    const absSpeed = Math.abs(vFwd);
    const prevSurface = st.surface;

    // Surface properties
    const isRunoff = st.surface === 'runoff';
    const isCurb = st.surface === 'curb';
    const gripScale = isRunoff ? 0.68 : isCurb ? 0.92 : 1.0;
    const rollingDrag = isRunoff ? 0.145 : isCurb ? 0.028 : 0.015;

    // Longitudinal acceleration
    let accelFwd = 0;
    if (effectiveMode === 'R') {
      // In manual 'R' mode throttle reverses; in auto-reverse holding brake reverses
      const revCmd = rawInput.gearMode === 'R' ? activeThrottle : activeBrake;
      const stopCmd = rawInput.gearMode === 'R' ? activeBrake : activeThrottle;
      if (vFwd > 0.5) {
        accelFwd -= 24 * Math.max(revCmd, stopCmd);
      } else {
        const revTop = 16.5; // ~59 km/h reverse
        const revFactor = clamp(1 - Math.abs(vFwd) / revTop, 0, 1);
        accelFwd -= revCmd * 11.5 * (0.35 + 0.65 * revFactor);
        accelFwd += stopCmd * 20 * (vFwd < -0.1 ? 1 : 0);
      }
    } else {
      // Forward GT coupe torque curve: punchy launch, smooth pull up to ~218 km/h
      const maxSpeed = isRunoff ? 34 : 61.2; // 220 km/h on asphalt
      const speedFrac = clamp(Math.max(0, vFwd) / maxSpeed, 0, 1.15);
      const torqueCurve =
        speedFrac < 0.25
          ? 14.8 - speedFrac * 8.0
          : speedFrac < 0.65
            ? 12.8 - (speedFrac - 0.25) * 11.5
            : Math.max(0, 8.2 * (1 - (speedFrac - 0.65) / 0.38));

      accelFwd += activeThrottle * torqueCurve * (isRunoff ? 0.65 : 1.0);

      // Braking
      if (activeBrake > 0.01) {
        if (vFwd > 0.2) {
          accelFwd -= activeBrake * 26.5 * gripScale;
        } else if (vFwd < -0.2) {
          accelFwd += activeBrake * 22 * gripScale;
        } else {
          vFwd = 0;
        }
      }
    }

    // Slope gravity effect + aerodynamic drag + rolling resistance
    const slopeAccel = -st.projection.slope * 9.81 * 0.55;
    const aeroDrag = -0.00095 * vFwd * Math.abs(vFwd);
    const rollResist = -rollingDrag * vFwd * 4.5 - Math.sign(vFwd) * (absSpeed > 0.05 ? 0.35 : 0);

    // Engine braking when coasting off-throttle
    const engineBrake =
      activeThrottle < 0.04 && activeBrake < 0.04 && absSpeed > 1.2
        ? -Math.sign(vFwd) * (1.2 + absSpeed * 0.03)
        : 0;

    const prevVFwd = vFwd;
    vFwd += (accelFwd + slopeAccel + aeroDrag + rollResist + engineBrake) * dt;

    // Prevent braking from overshooting zero into unintended drift
    if (effectiveMode === 'D' && prevVFwd >= 0 && vFwd < 0 && activeBrake > 0) {
      vFwd = 0;
    }
    if (Math.abs(vFwd) < 0.08 && activeThrottle < 0.05 && activeBrake < 0.05) {
      vFwd = 0;
    }

    // Lateral / bicycle steering model (tuned for satisfying gyro stability + crisp turn-in)
    const speedNorm = clamp(absSpeed / 58, 0, 1);
    // Reduce maximum steer angle smoothly at high speeds so gentle phone tilts feel authoritative
    const maxSteerRad = 0.52 * (1 - 0.66 * Math.pow(speedNorm, 0.78));
    // Note: in Three.js Y-up, positive heading = turning LEFT (from +Z toward +X? Let's verify!).
    // WAIT: forward = (sin(h), cos(h)), right = (-cos(h), sin(h)).
    // Derivative of forward w.r.t. h is (cos(h), -sin(h)) = -right = LEFT!
    // So turning RIGHT (+steerIn) MUST DECREASE heading (dHeading < 0)!
    const targetWheelAngle = steerIn * maxSteerRad;
    st.wheelAngleRad += (targetWheelAngle - st.wheelAngleRad) * (1 - Math.exp(-dt * 14));

    const wheelbase = 2.68;
    const speedFactor = clamp(absSpeed / 4.2, 0, 1);
    const reverseSign = vFwd >= -0.05 ? 1 : -1;
    const kinematicYawRate =
      -reverseSign * (Math.abs(vFwd) / wheelbase) * Math.tan(st.wheelAngleRad) * 0.92;

    // Limit cornering yaw by available tire lateral grip (creates authentic high-speed understeer/drift feel)
    const maxLatAccel = 16.5 * gripScale;
    const maxYawByGrip = absSpeed > 3.0 ? maxLatAccel / absSpeed : 2.6;
    const targetYawRate = clamp(kinematicYawRate, -maxYawByGrip, maxYawByGrip) * speedFactor;

    const yawResponsiveness = isRunoff ? 5.2 : 9.6;
    st.yawRate += (targetYawRate - st.yawRate) * (1 - Math.exp(-dt * yawResponsiveness));
    st.heading = normalizeAngle(st.heading + st.yawRate * dt);

    // Subtle lateral slip when cornering hard near the grip limit
    const cornerDemand = Math.abs(vFwd * st.yawRate);
    const desiredSlipVel =
      cornerDemand > maxLatAccel * 0.68
        ? Math.sign(steerIn) * -(cornerDemand - maxLatAccel * 0.68) * 0.34
        : 0;
    const latGripDamp = isRunoff ? 3.8 : 7.8;
    vLat += (desiredSlipVel - vLat) * (1 - Math.exp(-dt * latGripDamp));
    if (absSpeed < 0.8) {
      vLat *= Math.exp(-dt * 12);
    }

    // Reconstruct world velocity using updated heading
    const nfx = Math.sin(st.heading);
    const nfz = Math.cos(st.heading);
    const nrx = -nfz;
    const nrz = nfx;

    st.vx = nfx * vFwd + nrx * vLat;
    st.vz = nfz * vFwd + nrz * vLat;

    st.x += st.vx * dt;
    st.z += st.vz * dt;

    // Project onto track spline
    const prevProgress = st.projection.progress;
    const proj = projectOntoTrack(this.track, st.x, st.z, st.projection.index);
    st.projection = proj;
    st.y = proj.y;
    st.surface = proj.surface;

    // Guardrail collision & sliding restitution
    const maxLat = this.track.barrierHalfWidth - CAR_HALF_WIDTH;
    if (Math.abs(proj.lateralOffset) > maxLat) {
      const side = Math.sign(proj.lateralOffset); // +1 right barrier, -1 left barrier
      const penetration = Math.abs(proj.lateralOffset) - maxLat;
      st.x -= proj.rx * side * penetration;
      st.z -= proj.rz * side * penetration;

      // Velocity component pushing into the wall
      const vIntoWall = (st.vx * proj.rx + st.vz * proj.rz) * side;
      if (vIntoWall > 0) {
        const impactIntensity = clamp(vIntoWall / 16, 0.15, 1.0);
        // Reflect slightly + preserve tangential glide speed with wall friction
        const bounce = Math.min(4.2, vIntoWall * 0.32);
        st.vx -= proj.rx * side * (vIntoWall + bounce);
        st.vz -= proj.rz * side * (vIntoWall + bounce);

        const wallFriction = 1 - clamp(impactIntensity * 0.28, 0.04, 0.28);
        st.vx *= wallFriction;
        st.vz *= wallFriction;

        // Gently guide nose parallel to wall on glancing hits so beginners don't pin sideways
        const headingErr = normalizeAngle(proj.heading - st.heading);
        if (Math.abs(headingErr) < Math.PI * 0.55) {
          st.heading = normalizeAngle(st.heading + headingErr * 0.16);
        }

        if (vIntoWall > 2.4) {
          st.cameraShake = Math.max(st.cameraShake, impactIntensity);
          st.collisionCount += 1;
          events.push({ event: 'collision', intensity: Math.round(impactIntensity * 100) / 100 });
        }
      }
      // Refresh lateral projection after clamp
      st.projection = {
        ...proj,
        lateralOffset: side * maxLat,
      };
    }

    // Re-evaluate final local speeds after collision
    const ffx = Math.sin(st.heading);
    const ffz = Math.cos(st.heading);
    const frx = -ffz;
    const frz = ffx;
    st.forwardSpeed = st.vx * ffx + st.vz * ffz;
    st.lateralSpeed = st.vx * frx + st.vz * frz;
    st.speedKmh = Math.round(Math.abs(st.forwardSpeed) * 3.6);

    // Slip ratio for audio screech & HUD
    const rawSlip =
      absSpeed > 10
        ? clamp((Math.abs(st.lateralSpeed) - 1.0) / 5.5 + Math.max(0, cornerDemand - 11) / 12, 0, 1)
        : 0;
    st.slipRatio += (rawSlip - st.slipRatio) * (1 - Math.exp(-dt * 10));

    // Curb / offtrack haptic event emission
    if (st.speedKmh > 18) {
      if (st.surface === 'curb' && (prevSurface !== 'curb' || Math.sin(this.bumpPhase) > 0.92)) {
        events.push({ event: 'curb', intensity: clamp(st.speedKmh / 140, 0.25, 0.9) });
      } else if (st.surface === 'runoff' && prevSurface !== 'runoff') {
        events.push({ event: 'offtrack', intensity: 0.35 });
      }
    }

    // Cockpit weight transfer (pitch / roll) & curb vertical rumble
    const longAccel = (st.forwardSpeed - prevVFwd) / dt;
    const latAccel = st.forwardSpeed * st.yawRate;
    const targetPitch = clamp(longAccel * 0.0022, -0.045, 0.035);
    const targetRoll = clamp(latAccel * 0.0028, -0.055, 0.055);
    st.pitchRad += (targetPitch - st.pitchRad) * (1 - Math.exp(-dt * 9));
    st.rollRad += (targetRoll - st.rollRad) * (1 - Math.exp(-dt * 8));

    if (st.speedKmh > 8 && (st.surface === 'curb' || st.surface === 'runoff')) {
      const freq = st.surface === 'curb' ? 42 : 24;
      const amp = st.surface === 'curb' ? 0.022 : 0.015;
      this.bumpPhase += dt * freq * clamp(st.speedKmh / 80, 0.4, 1.8);
      st.suspensionBump = Math.sin(this.bumpPhase) * amp;
    } else {
      st.suspensionBump *= Math.exp(-dt * 15);
    }

    // Automatic gearbox & RPM calculation
    const prevGearIdx = st.gearIndex;
    if (effectiveMode === 'R' && st.forwardSpeed <= 0.4) {
      st.gearIndex = 0;
      st.gear = 'R';
      const revRatio = clamp(Math.abs(st.forwardSpeed) / 16.5, 0, 1);
      const targetRpm = IDLE_RPM + revRatio * 4800 + (rawInput.gearMode === 'R' ? activeThrottle : activeBrake) * 650;
      st.rpm += (targetRpm - st.rpm) * (1 - Math.exp(-dt * 11));
    } else {
      let g = Math.max(1, st.gearIndex);
      const spd = Math.max(0, st.forwardSpeed);
      const low = g === 1 ? 0 : GEAR_SPEED_BOUNDS_MPS[g - 1] * 0.72;
      const high = GEAR_SPEED_BOUNDS_MPS[g];
      let estRpm = IDLE_RPM + clamp((spd - low) / Math.max(1, high - low), 0, 1.08) * (MAX_RPM - IDLE_RPM);

      if (g < 6 && estRpm >= SHIFT_UP_RPM && spd > GEAR_SPEED_BOUNDS_MPS[g] * 0.88) {
        g += 1;
      } else if (g > 1 && estRpm <= SHIFT_DOWN_RPM && spd < GEAR_SPEED_BOUNDS_MPS[g - 1] * 0.82) {
        g -= 1;
      }
      st.gearIndex = g;
      st.gear = String(g) as GearLabel;

      const low2 = g === 1 ? 0 : GEAR_SPEED_BOUNDS_MPS[g - 1] * 0.72;
      const high2 = GEAR_SPEED_BOUNDS_MPS[g];
      estRpm = IDLE_RPM + clamp((spd - low2) / Math.max(1, high2 - low2), 0, 1.02) * (MAX_RPM - IDLE_RPM);
      if (spd < 1.2 && activeThrottle > 0.1) {
        estRpm = Math.max(estRpm, IDLE_RPM + activeThrottle * 2400);
      }
      st.rpm += (clamp(estRpm, IDLE_RPM, MAX_RPM) - st.rpm) * (1 - Math.exp(-dt * 14));

      if (prevGearIdx >= 1 && g !== prevGearIdx && st.speedKmh > 20) {
        events.push({ event: 'shift', intensity: g > prevGearIdx ? 0.5 : 0.35 });
      }
    }

    // Wrong-way check
    const align = ffx * proj.tx + ffz * proj.tz;
    st.wrongWay = st.speedKmh > 12 && align < -0.35;

    // Lap & checkpoint timer progression (only during racing)
    if (st.phase === 'racing') {
      const dtMs = dt * 1000;
      st.currentLapMs += dtMs;
      st.totalRaceMs += dtMs;

      const sector = Math.min(3, Math.floor(proj.progress * 4));
      if (sector === st.furthestSector + 1) {
        st.furthestSector = sector;
      }

      // Crossed start/finish line forward (from >0.85 to <0.15) after clearing all sectors
      if (prevProgress > 0.85 && proj.progress < 0.15 && st.furthestSector >= 3) {
        const lapTime = Math.round(st.currentLapMs);
        st.lastLapMs = lapTime;
        st.lapTimes.push(lapTime);
        if (st.bestLapMs === null || lapTime < st.bestLapMs) {
          st.bestLapMs = lapTime;
        }
        st.currentLapMs = 0;
        st.furthestSector = 0;

        if (st.lap >= st.totalLaps) {
          st.phase = 'finished';
          events.push({ event: 'finish', intensity: 1.0 });
        } else {
          st.lap += 1;
          events.push({ event: 'lap', intensity: 0.85 });
        }
      }
    }

    return events;
  }
}

import type { GearLabel, TelemetryEvent } from '@shared/protocol';
import { clamp } from '@shared/protocol';
import { projectOntoTrack, sampleTrackAtS, type TrackDefinition, type TrackProjection } from './track';

export type RacePhase = 'waiting' | 'countdown' | 'racing' | 'finished';

export interface DriverInput {
  steer: number; // -1 (left) .. +1 (right)
  throttle: number; // 0 .. 1
  brake: number; // 0 .. 1
  gearMode: 'D' | 'R';
  /** Optional 0..1 aerodynamic slipstream draft boost from an AI rival ahead */
  slipstream?: number;
}

export interface PhysicsEvent {
  event: TelemetryEvent;
  intensity: number;
}

export interface GridPlacement {
  distFromLine: number; // negative meters behind start/finish line
  lateral: number; // signed lateral meters (+ right, - left)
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
  driftAngleRad: number; // signed slip angle between heading and velocity vector
  steerVisual: number; // responsive smoothed -1..1 for cockpit wheel
  wheelAngleRad: number; // front wheel steering angle
  wheelSpinRad: number; // cumulative rolling wheel rotation angle
  gear: GearLabel;
  gearIndex: number; // 0=R, 1..6=D gears
  gearMode: 'D' | 'R';
  rpm: number;
  maxRpm: number;
  pitchRad: number; // weight transfer (+ = nose up accel squat, - = nose dive brake)
  rollRad: number; // cornering body roll
  shiftKick: number; // 0..1 brief exhaust pop / shift impulse glow
  slipstream: number; // 0..1 active draft boost strength
  /** Real-world physics telemetry: 3-axis G-forces, slope%, normal load & ABS */
  gLong: number; // + accel push back, - braking forward G
  gLat: number; // + right cornering G, - left
  gVert: number; // 1.0 = flat 1G, <1 = crest unloading, >1 = valley compression
  normalLoad: number; // 0.58..1.42 dynamic tire normal load factor
  slopePct: number; // signed road grade % (+ uphill, - downhill)
  absActive: boolean; // ABS anti-lock pulsing under hard braking
  suspensionHeave: number; // vertical spring compression/extension (m)
  suspensionBump: number; // vertical rumble, road grain & ABS vibration offset (m)
  cameraShake: number; // 0..1 collision impact shake
  surface: 'asphalt' | 'curb' | 'runoff';
  wrongWay: boolean;
  projection: TrackProjection;
  /** Signed cumulative forward arc-length distance from start gantry (for race standings) */
  totalDist: number;

  // Race & timing state
  phase: RacePhase;
  countdownTimer: number; // 3.2 -> 0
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

const GEAR_SPEED_BOUNDS_MPS = [0, 15.8, 26.5, 37.5, 48.0, 58.2, 68.5]; // top ~246 km/h
const IDLE_RPM = 1150;
const MAX_RPM = 8000;
const SHIFT_UP_RPM = 7400;
const SHIFT_DOWN_RPM = 3200;
const CAR_HALF_WIDTH = 1.02;

function normalizeAngle(rad: number): number {
  let a = ((rad + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
  if (a === -Math.PI) a = Math.PI;
  return a;
}

export class VehiclePhysics {
  private track: TrackDefinition;
  public state: VehicleState;
  private lastCountdownStep = 0;
  private reverseHoldTimer = 0;
  private bumpPhase = 0;
  private roadPhase = 0;
  private absCooldown = 0;

  constructor(track: TrackDefinition, totalLaps = 3, grid?: GridPlacement) {
    this.track = track;
    this.state = this.createInitialState(totalLaps, 'waiting', grid);
  }

  public setTrack(track: TrackDefinition, totalLaps = 3, grid?: GridPlacement): void {
    this.track = track;
    this.state = this.createInitialState(totalLaps, 'waiting', grid);
    this.lastCountdownStep = 0;
    this.reverseHoldTimer = 0;
  }

  public createInitialState(
    totalLaps = 3,
    phase: RacePhase = 'waiting',
    grid: GridPlacement = { distFromLine: -11, lateral: 0 }
  ): VehicleState {
    const startDist = grid.distFromLine;
    const sp = sampleTrackAtS(this.track, this.track.totalLength + startDist);
    const x = sp.x + sp.rx * grid.lateral;
    const z = sp.z + sp.rz * grid.lateral;
    const proj = projectOntoTrack(this.track, x, z, sp.index);

    return {
      x,
      y: proj.y,
      z,
      vx: 0,
      vz: 0,
      heading: sp.heading,
      yawRate: 0,
      forwardSpeed: 0,
      lateralSpeed: 0,
      speedKmh: 0,
      slipRatio: 0,
      driftAngleRad: 0,
      steerVisual: 0,
      wheelAngleRad: 0,
      wheelSpinRad: 0,
      gear: 'D',
      gearIndex: 1,
      gearMode: 'D',
      rpm: IDLE_RPM,
      maxRpm: MAX_RPM,
      pitchRad: 0,
      rollRad: 0,
      shiftKick: 0,
      slipstream: 0,
      gLong: 0,
      gLat: 0,
      gVert: 1.0,
      normalLoad: 1.0,
      slopePct: Math.round(proj.slope * 1000) / 10,
      absActive: false,
      suspensionHeave: 0,
      suspensionBump: 0,
      cameraShake: 0,
      surface: 'asphalt',
      wrongWay: false,
      projection: proj,
      totalDist: startDist,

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

  public startCountdown(grid?: GridPlacement): void {
    const prevBest = this.state.bestLapMs;
    this.state = this.createInitialState(this.state.totalLaps, 'countdown', grid);
    this.state.bestLapMs = prevBest;
    this.lastCountdownStep = 0;
    this.reverseHoldTimer = 0;
  }

  public startFreeDrive(grid?: GridPlacement): void {
    const prevBest = this.state.bestLapMs;
    this.state = this.createInitialState(this.state.totalLaps, 'racing', grid);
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
    this.state.driftAngleRad = 0;
    this.state.slipRatio = 0;
    this.state.pitchRad = 0;
    this.state.rollRad = 0;
    this.state.gLong = 0;
    this.state.gLat = 0;
    this.state.gVert = 1.0;
    this.state.normalLoad = 1.0;
    this.state.absActive = false;
    this.state.suspensionHeave = 0;
    this.state.wrongWay = false;
    this.state.gearIndex = 1;
    this.state.gearMode = 'D';
    this.state.gear = '1';
    this.reverseHoldTimer = 0;
  }

  /** Apply elastic separation & velocity impulse from an AI car-to-car bump. */
  public applyExternalBump(
    pushX: number,
    pushZ: number,
    impulseX: number,
    impulseZ: number,
    intensity: number,
    countCollision: boolean
  ): void {
    const st = this.state;
    st.x += pushX;
    st.z += pushZ;
    st.vx += impulseX;
    st.vz += impulseZ;

    // Re-clamp safely inside guardrails so an AI squeeze never pushes player outside the wall
    const proj = projectOntoTrack(this.track, st.x, st.z, st.projection.index);
    const maxLat = this.track.barrierHalfWidth - CAR_HALF_WIDTH;
    if (Math.abs(proj.lateralOffset) > maxLat) {
      const side = Math.sign(proj.lateralOffset);
      const pen = Math.abs(proj.lateralOffset) - maxLat;
      st.x -= proj.rx * side * pen;
      st.z -= proj.rz * side * pen;
    }

    if (countCollision) {
      st.cameraShake = Math.max(st.cameraShake, clamp(intensity * 0.9, 0.2, 0.95));
      st.collisionCount += 1;
    }
  }

  public step(rawInput: DriverInput, rawDt: number): PhysicsEvent[] {
    const dt = clamp(rawDt, 0.001, 0.05);
    const st = this.state;
    const events: PhysicsEvent[] = [];

    const steerIn = clamp(rawInput.steer, -1, 1);
    const throttleIn = clamp(rawInput.throttle, 0, 1);
    const brakeIn = clamp(rawInput.brake, 0, 1);
    const draftIn = clamp(rawInput.slipstream ?? 0, 0, 1);

    // Snappy visual wheel response so phone tilt matches 3D cockpit rim instantaneously
    const wheelBlend = 1 - Math.exp(-dt * 32);
    st.steerVisual += (steerIn - st.steerVisual) * wheelBlend;
    st.cameraShake = Math.max(0, st.cameraShake - dt * 2.9);
    st.shiftKick = Math.max(0, st.shiftKick - dt * 4.5);
    st.slipstream += (draftIn - st.slipstream) * (1 - Math.exp(-dt * 6));

    // Waiting state: allow lively revving & testing steering wheel live on the grid
    if (st.phase === 'waiting') {
      const targetRpm = IDLE_RPM + throttleIn * 4800;
      st.rpm += (targetRpm - st.rpm) * (1 - Math.exp(-dt * 11));
      st.gear = rawInput.gearMode === 'R' ? 'R' : 'N';
      st.pitchRad += (throttleIn * 0.014 - st.pitchRad) * (1 - Math.exp(-dt * 10));
      st.rollRad += (Math.sin(performance.now() * 0.025) * throttleIn * 0.004 - st.rollRad) * (1 - Math.exp(-dt * 10));
      return events;
    }

    // Countdown lights (5 red lights turning on, then GO!)
    if (st.phase === 'countdown') {
      st.countdownTimer -= dt;
      const elapsed = 3.2 - st.countdownTimer;
      const stepNum = Math.min(5, Math.max(1, Math.floor(elapsed / 0.56) + 1));
      st.countdownLights = stepNum;
      if (stepNum > this.lastCountdownStep) {
        this.lastCountdownStep = stepNum;
        events.push({ event: 'countdown', intensity: 0.45 });
      }
      const targetRpm = IDLE_RPM + throttleIn * 5600;
      st.rpm += (targetRpm - st.rpm) * (1 - Math.exp(-dt * 12));
      st.pitchRad += (throttleIn * 0.015 - st.pitchRad) * (1 - Math.exp(-dt * 10));
      st.gear = '1';
      if (st.countdownTimer <= 0) {
        st.phase = 'racing';
        st.countdownLights = -1;
        // Launch reward if player revs engine on the grid!
        if (throttleIn > 0.5) {
          st.shiftKick = 0.75;
        }
        events.push({ event: 'countdown', intensity: 1.0 });
      }
      return events;
    }

    const activeThrottle = st.phase === 'finished' ? 0 : throttleIn;
    const activeBrake = st.phase === 'finished' ? Math.max(0.35, brakeIn) : brakeIn;

    // Smart auto-reverse: explicit 'R' mode OR holding brake while stopped.
    // On steep uphill slopes (>3.2%) or driving-exam stop-holds, foot brake holds steady
    // (use Shift / mobile R button for explicit reversing on hills & parking tests!).
    let effectiveMode: 'D' | 'R' = rawInput.gearMode;
    const allowAutoReverse =
      st.projection.slope <= 0.032 && this.track.category !== 'exam';
    if (effectiveMode === 'D') {
      if (allowAutoReverse && st.forwardSpeed < 0.6 && activeBrake > 0.45 && activeThrottle < 0.1) {
        this.reverseHoldTimer += dt;
        if (this.reverseHoldTimer > 0.3) {
          effectiveMode = 'R';
        }
      } else if (!allowAutoReverse || activeThrottle > 0.1 || st.forwardSpeed > 1.0) {
        this.reverseHoldTimer = 0;
      }
    } else {
      this.reverseHoldTimer = 0;
    }
    st.gearMode = effectiveMode;

    // Decompose world velocity into vehicle local frame
    const fx = Math.sin(st.heading);
    const fz = Math.cos(st.heading);
    const rx = -fz; // right vector in Three.js Y-up
    const rz = fx;

    let vFwd = st.vx * fx + st.vz * fz;
    let vLat = st.vx * rx + st.vz * rz;

    const absSpeed = Math.abs(vFwd);
    const prevSurface = st.surface;

    // Surface properties + dynamic vertical load over crests & dips (real normal force physics!)
    const isRunoff = st.surface === 'runoff';
    const isCurb = st.surface === 'curb';
    const vVertAccel = vFwd * vFwd * st.projection.verticalCurvature;
    const rawLoad = clamp(1 + vVertAccel / 9.81, 0.58, 1.42);
    st.normalLoad += (rawLoad - st.normalLoad) * (1 - Math.exp(-dt * 10));
    st.gVert = Math.round(st.normalLoad * 100) / 100;

    const loadGrip = 0.72 + 0.28 * Math.sqrt(st.normalLoad);
    const baseRoadGrip = this.track.surfaceGrip ?? 1.0;
    const gripScale = (isRunoff ? 0.64 : isCurb ? 0.93 : 1.0) * baseRoadGrip * loadGrip;
    const rollingDrag = isRunoff ? 0.12 : isCurb ? 0.024 : 0.013;

    // Gentle low-speed precision throttle curve on Subject 2 tight parking test track
    const isParkingExam = this.track.id === 'kemu2';
    const shapedThrottle = isParkingExam
      ? activeThrottle * (0.42 + 0.58 * activeThrottle)
      : activeThrottle;

    // Longitudinal acceleration — punchier GT torque curve + aerodynamic slipstream tow!
    let accelFwd = 0;
    let absTriggered = false;
    if (effectiveMode === 'R') {
      const revCmd = rawInput.gearMode === 'R' ? shapedThrottle : activeBrake;
      const stopCmd = rawInput.gearMode === 'R' ? activeBrake : shapedThrottle;
      if (vFwd > 0.5) {
        accelFwd -= 28 * Math.max(revCmd, stopCmd) * gripScale;
      } else {
        const revTop = isParkingExam ? 9.5 : 18.0;
        const revFactor = clamp(1 - Math.abs(vFwd) / revTop, 0, 1);
        accelFwd -= revCmd * (isParkingExam ? 8.5 : 13.5) * (0.38 + 0.62 * revFactor);
        accelFwd += stopCmd * 22 * (vFwd < -0.1 ? 1 : 0);
      }
    } else {
      const draftBonus = 1 + st.slipstream * 0.085;
      const maxSpeed = (isRunoff ? 38 : isParkingExam ? 26 : 66.8) * draftBonus;
      const speedFrac = clamp(Math.max(0, vFwd) / maxSpeed, 0, 1.15);
      const torqueCurve =
        speedFrac < 0.26
          ? 18.4 - speedFrac * 9.5
          : speedFrac < 0.66
            ? 15.8 - (speedFrac - 0.26) * 13.2
            : Math.max(0, 10.4 * (1 - (speedFrac - 0.66) / 0.36));

      accelFwd +=
        shapedThrottle *
        torqueCurve *
        (isRunoff ? 0.68 : isParkingExam ? 0.62 : 1.0) *
        Math.min(1.08, gripScale) *
        draftBonus;

      // Progressive braking + realistic ABS pulsation under heavy braking / wet roads!
      if (activeBrake > 0.01) {
        const absSpeedThresh = baseRoadGrip < 0.88 ? 8.0 : 12.5;
        if (vFwd > absSpeedThresh && activeBrake > 0.76) {
          absTriggered = true;
          const absPulse = 0.88 + 0.12 * Math.sin(this.roadPhase * 2.4);
          accelFwd -= activeBrake * 30.5 * gripScale * absPulse;
        } else if (vFwd > 0.15) {
          accelFwd -= activeBrake * 30.5 * gripScale;
        } else if (vFwd < -0.15) {
          accelFwd += activeBrake * 26 * gripScale;
        } else {
          vFwd = 0;
        }
      }
    }

    st.absActive = absTriggered;
    if (this.absCooldown > 0) this.absCooldown = Math.max(0, this.absCooldown - dt);
    if (absTriggered && this.absCooldown <= 0) {
      this.absCooldown = 0.12;
      events.push({ event: 'abs', intensity: clamp((absSpeed - 8) / 38, 0.35, 0.95) });
    }

    // True slope gravity component: F_g = -m * g * sin(atan(slope))
    const slopeAngle = Math.atan(st.projection.slope);
    const holdingBrakeAtRest =
      (effectiveMode === 'D' && activeBrake > 0.18 && absSpeed < 0.35) ||
      (rawInput.gearMode === 'R' && activeBrake > 0.18 && activeThrottle < 0.05 && absSpeed < 0.35);
    const slopeAccel = holdingBrakeAtRest ? 0 : -9.81 * Math.sin(slopeAngle) * 1.15;
    const onSteepSlope = Math.abs(st.projection.slope) > 0.032;

    const aeroDrag = -0.00084 * (1 - st.slipstream * 0.22) * vFwd * Math.abs(vFwd);
    const rollResist =
      -rollingDrag * vFwd * 4.2 -
      Math.sign(vFwd) * (absSpeed > 0.05 ? (onSteepSlope ? 0.14 : 0.3) : 0);

    // Subtle scrubbing drag when sliding sideways aggressively
    const driftScrub = -Math.min(4.2, Math.abs(vLat) * 0.26) * Math.sign(vFwd);

    const engineBrake =
      activeThrottle < 0.04 && activeBrake < 0.04 && absSpeed > 1.2
        ? -Math.sign(vFwd) * (1.25 + absSpeed * 0.028)
        : 0;

    const prevVFwd = vFwd;
    vFwd += (accelFwd + slopeAccel + aeroDrag + rollResist + engineBrake + driftScrub) * dt;

    // On flat ground stop smoothly without overshoot; on steep hills allow genuine gravity rollback when brake released!
    if (effectiveMode === 'D' && prevVFwd >= 0 && vFwd < 0 && activeBrake > 0.08) {
      vFwd = 0;
    }
    if (!onSteepSlope && Math.abs(vFwd) < 0.08 && activeThrottle < 0.05 && activeBrake < 0.05) {
      vFwd = 0;
    }
    if (holdingBrakeAtRest) {
      vFwd = 0;
    }
    // Clamp unintentional rollback speed on steep hills to sensible gear drag speed
    if (effectiveMode === 'D' && vFwd < -8.5) {
      vFwd = -8.5;
    }

    // =========================================================================
    // LIVELY DYNAMIC STEERING + TRAIL-BRAKING & CONTROLLED REAR DRIFT MODEL
    // =========================================================================
    const speedNorm = clamp(absSpeed / 64, 0, 1);
    // Agile front wheel authority across the entire speed range (no sluggish bus feel!)
    const maxSteerRad = 0.59 * (1 - 0.52 * Math.pow(speedNorm, 0.82));
    const targetWheelAngle = steerIn * maxSteerRad;
    // Fast servo response (tau ~38ms instead of 71ms)
    st.wheelAngleRad += (targetWheelAngle - st.wheelAngleRad) * (1 - Math.exp(-dt * 26));

    const wheelbase = 2.58;
    const speedFactor = clamp(absSpeed / 3.4, 0, 1);
    const reverseSign = vFwd >= -0.05 ? 1 : -1;

    // Trail-braking weight transfer onto front tires increases turn-in bite slightly!
    const trailBrakeBoost = vFwd > 8 ? 1 + activeBrake * 0.22 : 1.0;
    const kinematicYawRate =
      -reverseSign *
      (Math.abs(vFwd) / wheelbase) *
      Math.tan(st.wheelAngleRad) *
      1.04 *
      trailBrakeBoost;

    // Generous GT tire lateral grip with expressive cornering yaw
    const maxLatAccel = 21.8 * gripScale;
    const maxYawByGrip = absSpeed > 2.8 ? maxLatAccel / absSpeed : 3.2;
    const targetYawRate = clamp(kinematicYawRate, -maxYawByGrip, maxYawByGrip) * speedFactor;

    const yawResponsiveness = isRunoff ? 7.8 : 16.5;
    st.yawRate += (targetYawRate - st.yawRate) * (1 - Math.exp(-dt * yawResponsiveness));
    st.heading = normalizeAngle(st.heading + st.yawRate * dt);

    // Dynamic rear lateral slip: tail smoothly steps out on hard turns / trail-braking / power-on exit,
    // and naturally snaps back on counter-steer for rewarding arcade-sim drift flow!
    const cornerDemand = Math.abs(vFwd * st.yawRate);
    const slipThreshold = maxLatAccel * (activeBrake > 0.2 ? 0.38 : 0.46);
    const powerOversteer = activeThrottle > 0.65 && Math.abs(steerIn) > 0.45 ? 1.24 : 1.0;
    const desiredSlipVel =
      vFwd > 7 && cornerDemand > slipThreshold
        ? Math.sign(steerIn || -st.yawRate) *
          -clamp((cornerDemand - slipThreshold) * 0.58 * powerOversteer, 0, 9.5)
        : 0;
    const latGripDamp = isRunoff ? 3.2 : activeBrake > 0.25 ? 4.8 : 6.4;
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

    // Project onto track spline & advance continuous signed totalDist
    const prevS = st.projection.s;
    const prevProgress = st.projection.progress;
    const proj = projectOntoTrack(this.track, st.x, st.z, st.projection.index);
    st.projection = proj;
    st.y = proj.y;
    st.surface = proj.surface;

    let ds = proj.s - prevS;
    if (ds < -this.track.totalLength * 0.5) ds += this.track.totalLength;
    if (ds > this.track.totalLength * 0.5) ds -= this.track.totalLength;
    st.totalDist += ds;

    // Guardrail collision & smooth sliding restitution
    const maxLat = this.track.barrierHalfWidth - CAR_HALF_WIDTH;
    if (Math.abs(proj.lateralOffset) > maxLat) {
      const side = Math.sign(proj.lateralOffset);
      const penetration = Math.abs(proj.lateralOffset) - maxLat;
      st.x -= proj.rx * side * penetration;
      st.z -= proj.rz * side * penetration;

      const vIntoWall = (st.vx * proj.rx + st.vz * proj.rz) * side;
      if (vIntoWall > 0) {
        const impactIntensity = clamp(vIntoWall / 15, 0.15, 1.0);
        const bounce = Math.min(4.8, vIntoWall * 0.35);
        st.vx -= proj.rx * side * (vIntoWall + bounce);
        st.vz -= proj.rz * side * (vIntoWall + bounce);

        const wallFriction = 1 - clamp(impactIntensity * 0.24, 0.04, 0.24);
        st.vx *= wallFriction;
        st.vz *= wallFriction;

        const headingErr = normalizeAngle(proj.heading - st.heading);
        if (Math.abs(headingErr) < Math.PI * 0.55) {
          st.heading = normalizeAngle(st.heading + headingErr * 0.2);
        }

        if (vIntoWall > 2.2) {
          st.cameraShake = Math.max(st.cameraShake, impactIntensity);
          st.collisionCount += 1;
          events.push({ event: 'collision', intensity: Math.round(impactIntensity * 100) / 100 });
        }
      }
      st.projection = {
        ...proj,
        lateralOffset: side * maxLat,
      };
    }

    // Re-evaluate final local speeds, rolling wheel spin, & drift angle
    const ffx = Math.sin(st.heading);
    const ffz = Math.cos(st.heading);
    const frx = -ffz;
    const frz = ffx;
    st.forwardSpeed = st.vx * ffx + st.vz * ffz;
    st.lateralSpeed = st.vx * frx + st.vz * frz;
    st.speedKmh = Math.round(Math.abs(st.forwardSpeed) * 3.6);
    st.wheelSpinRad += (st.forwardSpeed / 0.35) * dt;

    const rawDriftAngle =
      Math.abs(st.forwardSpeed) > 5
        ? clamp(Math.atan2(-st.lateralSpeed, Math.abs(st.forwardSpeed)), -0.45, 0.45)
        : 0;
    st.driftAngleRad += (rawDriftAngle - st.driftAngleRad) * (1 - Math.exp(-dt * 11));

    // Slip ratio for audio screech, tire drift smoke & HUD DRIFT cue
    const rawSlip =
      absSpeed > 9
        ? clamp(
            (Math.abs(st.lateralSpeed) - 0.85) / 5.2 + Math.max(0, cornerDemand - 10.5) / 14,
            0,
            1
          )
        : 0;
    st.slipRatio += (rawSlip - st.slipRatio) * (1 - Math.exp(-dt * 11));

    // Curb / offtrack haptic events
    if (st.speedKmh > 18) {
      if (st.surface === 'curb' && (prevSurface !== 'curb' || Math.sin(this.bumpPhase) > 0.92)) {
        events.push({ event: 'curb', intensity: clamp(st.speedKmh / 140, 0.25, 0.9) });
      } else if (st.surface === 'runoff' && prevSurface !== 'runoff') {
        events.push({ event: 'offtrack', intensity: 0.35 });
      }
    }

    // Expressive weight transfer (pitch squat/dive + cornering body roll + crest/dip spring heave + multi-layer vibration)
    const longAccel = (st.forwardSpeed - prevVFwd) / dt;
    const latAccel = st.forwardSpeed * st.yawRate;

    // Smooth real-world G-forces (+gLong = accel push back, +gLat = turning right lateral load)
    const rawGLong = clamp(longAccel / 9.81 - Math.sin(slopeAngle) * 0.35, -2.5, 2.2);
    const rawGLat = clamp(-latAccel / 9.81, -2.4, 2.4);
    st.gLong += (rawGLong - st.gLong) * (1 - Math.exp(-dt * 12));
    st.gLat += (rawGLat - st.gLat) * (1 - Math.exp(-dt * 12));
    st.slopePct = Math.round(st.projection.slope * 1000) / 10;

    // Spring heave compression in valley dips, rebound lift over hill crests
    const targetHeave = clamp((1 - st.normalLoad) * 0.16, -0.075, 0.085);
    st.suspensionHeave += (targetHeave - st.suspensionHeave) * (1 - Math.exp(-dt * 9.5));

    const targetPitch = clamp(longAccel * 0.0031 + st.shiftKick * 0.016, -0.062, 0.052);
    const targetRoll = clamp(latAccel * 0.004 - st.lateralSpeed * 0.0038, -0.086, 0.086);
    st.pitchRad += (targetPitch - st.pitchRad) * (1 - Math.exp(-dt * 11));
    st.rollRad += (targetRoll - st.rollRad) * (1 - Math.exp(-dt * 10));

    // Multi-layer chassis vibration: engine harmonic + asphalt speed grain + ABS jitter + curb/runoff washboard
    this.roadPhase += dt * (20 + clamp(st.speedKmh / 180, 0, 1.4) * 32);
    const engineVib =
      Math.sin(this.roadPhase * 2.1) *
      (0.001 + clamp((st.rpm - IDLE_RPM) / (MAX_RPM - IDLE_RPM), 0, 1) * 0.0022);
    const absVib = st.absActive ? Math.sin(this.roadPhase * 3.8) * 0.011 : 0;

    if (st.speedKmh > 6 && (st.surface === 'curb' || st.surface === 'runoff')) {
      const freq = st.surface === 'curb' ? 48 : 28;
      const amp = st.surface === 'curb' ? 0.028 : 0.021;
      this.bumpPhase += dt * freq * clamp(st.speedKmh / 80, 0.4, 1.9);
      st.suspensionBump = st.suspensionHeave + Math.sin(this.bumpPhase) * amp + absVib;
    } else if (st.speedKmh > 30) {
      const spdFrac = clamp((st.speedKmh - 30) / 195, 0, 1.1);
      const grain =
        (Math.sin(this.roadPhase) * 0.62 + Math.cos(this.roadPhase * 1.79) * 0.38) *
        (0.0025 + 0.0075 * spdFrac * spdFrac);
      const driftShudder = st.slipRatio > 0.25 ? Math.sin(this.roadPhase * 3.1) * 0.006 * st.slipRatio : 0;
      const targetBump = st.suspensionHeave + grain + engineVib + absVib + driftShudder;
      st.suspensionBump += (targetBump - st.suspensionBump) * (1 - Math.exp(-dt * 22));
    } else {
      const targetBump = st.suspensionHeave + engineVib + absVib;
      st.suspensionBump += (targetBump - st.suspensionBump) * (1 - Math.exp(-dt * 16));
    }

    // Automatic 6-speed gearbox & RPM calculation
    const prevGearIdx = st.gearIndex;
    if (effectiveMode === 'R' && st.forwardSpeed <= 0.4) {
      st.gearIndex = 0;
      st.gear = 'R';
      const revRatio = clamp(Math.abs(st.forwardSpeed) / 18.0, 0, 1);
      const targetRpm =
        IDLE_RPM +
        revRatio * 5000 +
        (rawInput.gearMode === 'R' ? activeThrottle : activeBrake) * 700;
      st.rpm += (targetRpm - st.rpm) * (1 - Math.exp(-dt * 12));
    } else {
      let g = Math.max(1, st.gearIndex);
      const spd = Math.max(0, st.forwardSpeed);
      const low = g === 1 ? 0 : GEAR_SPEED_BOUNDS_MPS[g - 1] * 0.72;
      const high = GEAR_SPEED_BOUNDS_MPS[g];
      let estRpm =
        IDLE_RPM + clamp((spd - low) / Math.max(1, high - low), 0, 1.08) * (MAX_RPM - IDLE_RPM);

      if (g < 6 && estRpm >= SHIFT_UP_RPM && spd > GEAR_SPEED_BOUNDS_MPS[g] * 0.87) {
        g += 1;
      } else if (g > 1 && estRpm <= SHIFT_DOWN_RPM && spd < GEAR_SPEED_BOUNDS_MPS[g - 1] * 0.82) {
        g -= 1;
      }
      st.gearIndex = g;
      st.gear = String(g) as GearLabel;

      const low2 = g === 1 ? 0 : GEAR_SPEED_BOUNDS_MPS[g - 1] * 0.72;
      const high2 = GEAR_SPEED_BOUNDS_MPS[g];
      estRpm =
        IDLE_RPM + clamp((spd - low2) / Math.max(1, high2 - low2), 0, 1.02) * (MAX_RPM - IDLE_RPM);
      if (spd < 1.2 && activeThrottle > 0.1) {
        estRpm = Math.max(estRpm, IDLE_RPM + activeThrottle * 2700);
      }
      st.rpm += (clamp(estRpm, IDLE_RPM, MAX_RPM) - st.rpm) * (1 - Math.exp(-dt * 15));

      if (prevGearIdx >= 1 && g !== prevGearIdx && st.speedKmh > 20) {
        if (g > prevGearIdx) st.shiftKick = 1.0;
        events.push({ event: 'shift', intensity: g > prevGearIdx ? 0.52 : 0.35 });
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

export type GearLabel = 'R' | 'N' | 'D' | '1' | '2' | '3' | '4' | '5' | '6';

export type TelemetryEvent =
  | 'collision'
  | 'curb'
  | 'shift'
  | 'lap'
  | 'finish'
  | 'countdown'
  | 'offtrack'
  | 'abs'
  | 'rollback'
  | 'penalty'
  | 'pass';

export type TransportMode = 'ws' | 'webrtc-udp' | 'local-sim';

export type SensorSource =
  | 'rotation-vector'
  | 'device-orientation'
  | 'complementary-imu'
  | 'touch-sim'
  | 'none';

export type SteeringCurveMode = 'center-sensitive' | 'linear' | 'center-smooth';

/**
 * Controller -> Host high-frequency control frame (30~60Hz, < 100 bytes JSON).
 * Matches the lean wire spec:
 * { "steer": -0.65, "throttle": 1.0, "brake": 0.0, "t": 1719900000123 }
 */
export interface ControlPacket {
  steer: number; // -1.0 (full left) ~ 1.0 (full right)
  throttle: number; // 0.0 ~ 1.0
  brake: number; // 0.0 ~ 1.0
  t: number; // ms timestamp for latency measurement
  /** Optional sparse control keys (omitted during regular frames to keep payload < 80 bytes) */
  gearMode?: 'D' | 'R';
  action?: 'reset' | 'camera' | 'start';
  /** Optional sparse answer index (0..3) for Subject 4 driving exam scenario quiz */
  quizAnswer?: number;
}

export interface TelemetryQuizPrompt {
  id: string;
  index: number;
  total: number;
  title: string;
  options: string[];
}

/**
 * Host -> Controller low-frequency telemetry & haptic event frame (~12Hz + instant on event).
 * Matches spec:
 * { "speed": 87, "gear": "D", "event": "collision" }
 */
export interface TelemetryPacket {
  speed: number; // km/h integer
  gear: GearLabel;
  event?: TelemetryEvent;
  /** Optional 0~1 haptic intensity when event is present */
  intensity?: number;
  rpm?: number;
  maxRpm?: number;
  lap?: number;
  totalLaps?: number;
  lapMs?: number;
  bestMs?: number | null;
  offtrack?: boolean;
  phase?: 'waiting' | 'countdown' | 'racing' | 'finished';
  /** Live race standing when AI opponents / 2P rivals are active (1-based) */
  pos?: number;
  totalCars?: number;
  trackName?: string;
  /** Optional player slot (1 = P1 Orange, 2 = P2 Cyan) for 2-player split-screen mode */
  playerSlot?: 1 | 2;
  /** Live road slope (%) & G-forces for realistic driving feedback */
  slopePct?: number;
  gLat?: number;
  gLong?: number;
  /** Live driving-exam state (科目二/科目三/科目四) */
  examScore?: number;
  examHint?: string;
  quiz?: TelemetryQuizPrompt | null;
}

export interface SteeringConfig {
  maxAngleDeg: number; // Physical rotation angle mapped to ±1.0 (18 ~ 75)
  deadzoneDeg: number; // Center deadzone in degrees (0 ~ 8)
  smoothingTauMs: number; // EMA time constant in ms (0 ~ 120; 0 = off)
  curveMode: SteeringCurveMode;
  curveStrength: number; // 1.0 (linear) ~ 3.2 (strong non-linearity)
  invertSteer: boolean;
  sendRateHz: 30 | 60;
  analogPedals: boolean;
}

export const DEFAULT_STEERING_CONFIG: SteeringConfig = {
  maxAngleDeg: 32,
  deadzoneDeg: 1.0,
  smoothingTauMs: 8,
  curveMode: 'center-sensitive',
  curveStrength: 2.35,
  invertSteer: false,
  sendRateHz: 60,
  analogPedals: true,
};

export interface ControllerMeta {
  deviceLabel: string;
  sensorSource: SensorSource;
  isSimulator?: boolean;
  calibrated?: boolean;
  rawAngleDeg?: number;
  filteredAngleDeg?: number;
}

export interface RtcSignalPayload {
  kind: 'offer' | 'answer' | 'ice';
  data: unknown;
}

export type SystemMessage =
  | { type: 'create_room'; preferredCode?: string }
  | { type: 'room_created'; room: string; hostToken: string }
  | { type: 'join_room'; room: string; role: 'host' | 'controller'; token?: string; deviceLabel?: string }
  | { type: 'joined'; room: string; role: 'host' | 'controller'; token: string; peerConnected: boolean }
  | { type: 'paired'; room: string; peerRole: 'host' | 'controller'; deviceLabel?: string }
  | { type: 'peer_left'; room: string; peerRole: 'host' | 'controller'; reason?: string }
  | { type: 'ping'; t: number; seq: number }
  | { type: 'pong'; t: number; seq: number; serverT?: number }
  | { type: 'rtc_signal'; signal: RtcSignalPayload }
  | { type: 'sensor_meta'; meta: ControllerMeta }
  | { type: 'steering_config'; config: SteeringConfig }
  | { type: 'error'; code: string; message: string };

export type WireMessage = ControlPacket | TelemetryPacket | SystemMessage;

/** Unambiguous characters (no 0/O/1/I/L) for fast manual typing fallback */
export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const ROOM_CODE_LENGTH = 4;

export function generateRoomCode(rng: () => number = Math.random): string {
  let out = '';
  for (let i = 0; i < ROOM_CODE_LENGTH; i++) {
    const idx = Math.floor(rng() * ROOM_CODE_ALPHABET.length);
    out += ROOM_CODE_ALPHABET[Math.min(idx, ROOM_CODE_ALPHABET.length - 1)];
  }
  return out;
}

export function normalizeRoomCode(raw: string): string {
  return raw
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .replace(/O/g, '0')
    .replace(/[IL]/g, '1')
    .slice(0, ROOM_CODE_LENGTH);
}

export function isValidRoomCode(code: string): boolean {
  if (code.length !== ROOM_CODE_LENGTH) return false;
  for (const ch of code) {
    if (!ROOM_CODE_ALPHABET.includes(ch)) return false;
  }
  return true;
}

export function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return value < min ? min : value > max ? max : value;
}

export function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}

export function clampControlPacket(raw: Partial<ControlPacket>): ControlPacket {
  const pkt: ControlPacket = {
    steer: round3(clamp(Number(raw.steer ?? 0), -1, 1)),
    throttle: round3(clamp(Number(raw.throttle ?? 0), 0, 1)),
    brake: round3(clamp(Number(raw.brake ?? 0), 0, 1)),
    t: typeof raw.t === 'number' && Number.isFinite(raw.t) ? Math.trunc(raw.t) : Date.now(),
  };
  if (raw.gearMode === 'D' || raw.gearMode === 'R') {
    pkt.gearMode = raw.gearMode;
  }
  if (raw.action === 'reset' || raw.action === 'camera' || raw.action === 'start') {
    pkt.action = raw.action;
  }
  if (
    typeof raw.quizAnswer === 'number' &&
    Number.isInteger(raw.quizAnswer) &&
    raw.quizAnswer >= 0 &&
    raw.quizAnswer <= 3
  ) {
    pkt.quizAnswer = raw.quizAnswer;
  }
  return pkt;
}

export function serializeControlPacket(pkt: ControlPacket): string {
  const clean = clampControlPacket(pkt);
  return JSON.stringify(clean);
}

export function isControlPacket(obj: unknown): obj is ControlPacket {
  if (!obj || typeof obj !== 'object') return false;
  const o = obj as Record<string, unknown>;
  return (
    typeof o.steer === 'number' &&
    typeof o.throttle === 'number' &&
    typeof o.brake === 'number' &&
    typeof o.t === 'number' &&
    !('type' in o)
  );
}

export function isTelemetryPacket(obj: unknown): obj is TelemetryPacket {
  if (!obj || typeof obj !== 'object') return false;
  const o = obj as Record<string, unknown>;
  return typeof o.speed === 'number' && typeof o.gear === 'string' && !('type' in o);
}

export function isSystemMessage(obj: unknown): obj is SystemMessage {
  if (!obj || typeof obj !== 'object') return false;
  return typeof (obj as Record<string, unknown>).type === 'string';
}

export function parseWireMessage(raw: string): WireMessage | null {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (isControlPacket(parsed)) return clampControlPacket(parsed);
    if (isTelemetryPacket(parsed)) return parsed;
    if (isSystemMessage(parsed)) return parsed;
    return null;
  } catch {
    return null;
  }
}

export interface ServerNetworkInterface {
  name: string;
  address: string;
  url: string;
  recommended: boolean;
  kind: 'hotspot' | 'lan' | 'other';
}

export interface ServerInfoResponse {
  protocol: 'http' | 'https';
  port: number;
  httpsEnabled: boolean;
  interfaces: ServerNetworkInterface[];
  activeRooms: number;
  version: string;
}

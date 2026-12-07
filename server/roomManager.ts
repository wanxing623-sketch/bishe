import crypto from 'node:crypto';
import {
  generateRoomCode,
  isControlPacket,
  isSystemMessage,
  isTelemetryPacket,
  isValidRoomCode,
  normalizeRoomCode,
  parseWireMessage,
  serializeControlPacket,
  type SystemMessage,
} from '../shared/protocol.js';

export interface SocketLike {
  readonly readyState: number;
  readonly bufferedAmount: number;
  send(data: string): void;
  close(code?: number, reason?: string): void;
}

const WS_OPEN = 1;
/** Drop high-frequency frames instead of queuing when TCP send buffer exceeds 4 KB */
const MAX_HIGH_FREQ_BUFFERED_BYTES = 4096;
/** Rooms idle without either endpoint expire after 10 minutes */
const ROOM_IDLE_TTL_MS = 10 * 60 * 1000;

interface PeerSlot {
  socket: SocketLike;
  token: string;
  deviceLabel: string;
  joinedAt: number;
}

interface RoomState {
  code: string;
  createdAt: number;
  lastActivityAt: number;
  host: PeerSlot | null;
  hostToken: string;
  controller: PeerSlot | null;
  controllerToken: string | null;
  droppedControlFrames: number;
  forwardedControlFrames: number;
}

interface SocketBinding {
  room: string;
  role: 'host' | 'controller';
}

function makeToken(): string {
  return crypto.randomBytes(8).toString('hex');
}

function safeSendJson(socket: SocketLike | null | undefined, payload: SystemMessage | object): void {
  if (!socket || socket.readyState !== WS_OPEN) return;
  try {
    socket.send(JSON.stringify(payload));
  } catch {
    // Ignore broken pipe; socket close handler will clean up
  }
}

export class RoomManager {
  private readonly rooms = new Map<string, RoomState>();
  private readonly bindings = new Map<SocketLike, SocketBinding>();

  public get activeRoomCount(): number {
    return this.rooms.size;
  }

  public getRoomSnapshot(code: string): {
    code: string;
    hasHost: boolean;
    hasController: boolean;
    forwardedControlFrames: number;
    droppedControlFrames: number;
  } | null {
    const room = this.rooms.get(normalizeRoomCode(code));
    if (!room) return null;
    return {
      code: room.code,
      hasHost: Boolean(room.host),
      hasController: Boolean(room.controller),
      forwardedControlFrames: room.forwardedControlFrames,
      droppedControlFrames: room.droppedControlFrames,
    };
  }

  public handleMessage(socket: SocketLike, rawText: string, now = Date.now()): void {
    // Fast guard against oversized malicious frames
    if (rawText.length > 32_768) {
      safeSendJson(socket, {
        type: 'error',
        code: 'PAYLOAD_TOO_LARGE',
        message: '消息体积超出限制',
      });
      return;
    }

    const msg = parseWireMessage(rawText);
    if (!msg) return;

    // 1. Hot path: high-frequency Controller -> Host control frame (drop-don't-queue)
    if (isControlPacket(msg)) {
      const binding = this.bindings.get(socket);
      if (!binding || binding.role !== 'controller') return;
      const room = this.rooms.get(binding.room);
      if (!room || !room.host) return;

      room.lastActivityAt = now;
      const hostSock = room.host.socket;
      if (hostSock.readyState !== WS_OPEN) return;

      // Preserve sparse action frames even under mild backpressure; drop stale periodic frames
      const isActionFrame = Boolean(msg.action || msg.gearMode);
      if (!isActionFrame && hostSock.bufferedAmount > MAX_HIGH_FREQ_BUFFERED_BYTES) {
        room.droppedControlFrames += 1;
        return;
      }

      try {
        hostSock.send(serializeControlPacket(msg));
        room.forwardedControlFrames += 1;
      } catch {
        // Handled on disconnect
      }
      return;
    }

    // 2. Host -> Controller telemetry & haptic event frame
    if (isTelemetryPacket(msg)) {
      const binding = this.bindings.get(socket);
      if (!binding || binding.role !== 'host') return;
      const room = this.rooms.get(binding.room);
      if (!room || !room.controller) return;

      room.lastActivityAt = now;
      const ctrlSock = room.controller.socket;
      if (ctrlSock.readyState !== WS_OPEN) return;
      if (!msg.event && ctrlSock.bufferedAmount > MAX_HIGH_FREQ_BUFFERED_BYTES) {
        return;
      }
      try {
        ctrlSock.send(JSON.stringify(msg));
      } catch {
        // Handled on disconnect
      }
      return;
    }

    // 3. System / signaling messages
    if (!isSystemMessage(msg)) return;

    switch (msg.type) {
      case 'ping': {
        safeSendJson(socket, {
          type: 'pong',
          t: msg.t,
          seq: msg.seq,
          serverT: now,
        });
        return;
      }

      case 'create_room': {
        this.detachSocket(socket, 'switched_room');
        const code = this.allocateRoomCode(msg.preferredCode);
        const hostToken = makeToken();
        const room: RoomState = {
          code,
          createdAt: now,
          lastActivityAt: now,
          host: {
            socket,
            token: hostToken,
            deviceLabel: '显示端主机',
            joinedAt: now,
          },
          hostToken,
          controller: null,
          controllerToken: null,
          droppedControlFrames: 0,
          forwardedControlFrames: 0,
        };
        this.rooms.set(code, room);
        this.bindings.set(socket, { room: code, role: 'host' });
        safeSendJson(socket, { type: 'room_created', room: code, hostToken });
        return;
      }

      case 'join_room': {
        const code = normalizeRoomCode(msg.room);
        if (!isValidRoomCode(code)) {
          safeSendJson(socket, {
            type: 'error',
            code: 'INVALID_ROOM',
            message: '房间码格式不正确（需为 4 位字母/数字）',
          });
          return;
        }

        const room = this.rooms.get(code);
        if (!room) {
          safeSendJson(socket, {
            type: 'error',
            code: 'ROOM_NOT_FOUND',
            message: `未找到房间 ${code}，请确认显示端已打开或重新扫码`,
          });
          return;
        }

        this.detachSocket(socket, 'rejoined');
        room.lastActivityAt = now;

        if (msg.role === 'host') {
          // Allow seamless host refresh/reconnect if token matches or host slot is empty
          if (room.host && room.host.socket !== socket && msg.token !== room.hostToken) {
            safeSendJson(socket, {
              type: 'error',
              code: 'HOST_OCCUPIED',
              message: `房间 ${code} 已有显示端连接`,
            });
            return;
          }
          if (room.host && room.host.socket !== socket) {
            this.bindings.delete(room.host.socket);
            try {
              room.host.socket.close(4001, 'Replaced by reconnecting host');
            } catch {
              // ignore
            }
          }
          room.host = {
            socket,
            token: room.hostToken,
            deviceLabel: msg.deviceLabel?.slice(0, 40) || '显示端主机',
            joinedAt: now,
          };
          this.bindings.set(socket, { room: code, role: 'host' });
          safeSendJson(socket, {
            type: 'joined',
            room: code,
            role: 'host',
            token: room.hostToken,
            peerConnected: Boolean(room.controller),
          });
          if (room.controller) {
            safeSendJson(room.controller.socket, {
              type: 'paired',
              room: code,
              peerRole: 'host',
              deviceLabel: room.host.deviceLabel,
            });
            safeSendJson(socket, {
              type: 'paired',
              room: code,
              peerRole: 'controller',
              deviceLabel: room.controller.deviceLabel,
            });
          }
          return;
        }

        // Controller join: gracefully replace stale/previous controller for frictionless 10s QR pairing
        const label = msg.deviceLabel?.slice(0, 40) || '移动方向盘';
        const isSameToken = Boolean(msg.token && msg.token === room.controllerToken);
        const token = isSameToken && room.controllerToken ? room.controllerToken : makeToken();

        if (room.controller && room.controller.socket !== socket) {
          const prev = room.controller.socket;
          this.bindings.delete(prev);
          safeSendJson(prev, {
            type: 'error',
            code: 'CONTROLLER_REPLACED',
            message: '已有新手机扫码接管此房间',
          });
          try {
            prev.close(4002, 'Replaced by new controller');
          } catch {
            // ignore
          }
        }

        room.controllerToken = token;
        room.controller = {
          socket,
          token,
          deviceLabel: label,
          joinedAt: now,
        };
        this.bindings.set(socket, { room: code, role: 'controller' });

        safeSendJson(socket, {
          type: 'joined',
          room: code,
          role: 'controller',
          token,
          peerConnected: Boolean(room.host),
        });

        if (room.host) {
          safeSendJson(room.host.socket, {
            type: 'paired',
            room: code,
            peerRole: 'controller',
            deviceLabel: label,
          });
          safeSendJson(socket, {
            type: 'paired',
            room: code,
            peerRole: 'host',
            deviceLabel: room.host.deviceLabel,
          });
        }
        return;
      }

      case 'rtc_signal':
      case 'sensor_meta':
      case 'steering_config': {
        const binding = this.bindings.get(socket);
        if (!binding) return;
        const room = this.rooms.get(binding.room);
        if (!room) return;
        room.lastActivityAt = now;
        const peer = binding.role === 'host' ? room.controller : room.host;
        safeSendJson(peer?.socket, msg);
        return;
      }

      default:
        return;
    }
  }

  public handleDisconnect(socket: SocketLike): void {
    this.detachSocket(socket, 'disconnected');
  }

  public pruneIdleRooms(now = Date.now()): number {
    let removed = 0;
    for (const [code, room] of this.rooms.entries()) {
      const bothEmpty = !room.host && !room.controller;
      const hostGoneTooLong = !room.host && now - room.lastActivityAt > 60_000;
      const expired = now - room.lastActivityAt > ROOM_IDLE_TTL_MS;
      if ((bothEmpty && now - room.lastActivityAt > 30_000) || hostGoneTooLong || expired) {
        if (room.host) this.bindings.delete(room.host.socket);
        if (room.controller) this.bindings.delete(room.controller.socket);
        this.rooms.delete(code);
        removed += 1;
      }
    }
    return removed;
  }

  private detachSocket(socket: SocketLike, reason: string): void {
    const binding = this.bindings.get(socket);
    if (!binding) return;
    this.bindings.delete(socket);

    const room = this.rooms.get(binding.room);
    if (!room) return;
    room.lastActivityAt = Date.now();

    if (binding.role === 'host' && room.host?.socket === socket) {
      room.host = null;
      if (room.controller) {
        safeSendJson(room.controller.socket, {
          type: 'peer_left',
          room: room.code,
          peerRole: 'host',
          reason,
        });
      }
    } else if (binding.role === 'controller' && room.controller?.socket === socket) {
      room.controller = null;
      if (room.host) {
        safeSendJson(room.host.socket, {
          type: 'peer_left',
          room: room.code,
          peerRole: 'controller',
          reason,
        });
      }
    }
  }

  private allocateRoomCode(preferred?: string): string {
    if (preferred) {
      const norm = normalizeRoomCode(preferred);
      if (isValidRoomCode(norm) && !this.rooms.has(norm)) {
        return norm;
      }
    }
    for (let i = 0; i < 64; i++) {
      const candidate = generateRoomCode();
      if (!this.rooms.has(candidate)) return candidate;
    }
    return generateRoomCode();
  }
}

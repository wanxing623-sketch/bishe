import {
  DEFAULT_STEERING_CONFIG,
  isControlPacket,
  isSystemMessage,
  isTelemetryPacket,
  normalizeRoomCode,
  parseWireMessage,
  serializeControlPacket,
  type ControlPacket,
  type ControllerMeta,
  type RtcSignalPayload,
  type SteeringConfig,
  type SystemMessage,
  type TelemetryPacket,
  type TransportMode,
} from '@shared/protocol';

export type LinkStatus =
  | 'connecting'
  | 'waiting'
  | 'paired'
  | 'reconnecting'
  | 'error'
  | 'disconnected';

export interface LinkMetrics {
  status: LinkStatus;
  room: string;
  transport: TransportMode;
  rttMs: number | null;
  rttHistory: number[];
  packetsPerSec: number;
  avgPacketBytes: number;
  lastRawPacket: string;
  peerLabel: string;
  peerMeta: ControllerMeta | null;
  errorMessage: string | null;
  droppedLateFrames: number;
}

export interface LinkClientCallbacks {
  onMetrics?: (metrics: LinkMetrics) => void;
  onControl?: (pkt: ControlPacket, rawBytes: number, transport: TransportMode) => void;
  onTelemetry?: (pkt: TelemetryPacket) => void;
  onSteeringConfig?: (config: SteeringConfig) => void;
  onPeerPaired?: (label: string) => void;
  onPeerLeft?: (reason?: string) => void;
  onError?: (code: string, message: string) => void;
}

export interface LinkClientOptions {
  role: 'host' | 'controller';
  roomCode?: string;
  deviceLabel?: string;
  enableWebRtcUpgrade?: boolean;
  callbacks?: LinkClientCallbacks;
}

function buildWsUrl(): string {
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}/ws`;
}

export class LinkClient {
  private readonly role: 'host' | 'controller';
  private readonly deviceLabel: string;
  private readonly enableWebRtcUpgrade: boolean;
  private readonly cb: LinkClientCallbacks;

  private ws: WebSocket | null = null;
  private pc: RTCPeerConnection | null = null;
  private dc: RTCDataChannel | null = null;

  private room = '';
  private sessionToken = '';
  private disposed = false;
  private reconnectAttempts = 0;
  private reconnectTimer: number | null = null;
  private pingTimer: number | null = null;
  private statsTimer: number | null = null;
  private pingSeq = 0;
  private pendingPings = new Map<number, number>();

  private status: LinkStatus = 'connecting';
  private transport: TransportMode = 'ws';
  private rttMs: number | null = null;
  private rttHistory: number[] = [];
  private peerLabel = '';
  private peerMeta: ControllerMeta | null = null;
  private errorMessage: string | null = null;

  // Rolling 1-second counters
  private pktCountWindow = 0;
  private pktBytesWindow = 0;
  private packetsPerSec = 0;
  private avgPacketBytes = 0;
  private lastRawPacket = '';
  private lastControlTimestamp = 0;
  private droppedLateFrames = 0;

  // Throttle metrics callbacks so React doesn't re-render 60x/sec
  private lastMetricsEmit = 0;

  constructor(options: LinkClientOptions) {
    this.role = options.role;
    this.room = options.roomCode ? normalizeRoomCode(options.roomCode) : '';
    this.deviceLabel =
      options.deviceLabel || (options.role === 'host' ? '显示端主机' : '移动方向盘');
    this.enableWebRtcUpgrade = options.enableWebRtcUpgrade ?? true;
    this.cb = options.callbacks ?? {};
  }

  public start(): void {
    this.disposed = false;
    this.openSocket();
    this.startTimers();
  }

  public joinRoom(roomCode: string): void {
    this.room = normalizeRoomCode(roomCode);
    this.sessionToken = '';
    this.errorMessage = null;
    this.teardownRtc();
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.sendWsSystem({
        type: 'join_room',
        room: this.room,
        role: this.role,
        deviceLabel: this.deviceLabel,
      });
    } else {
      this.openSocket();
    }
    this.emitMetrics(true);
  }

  public regenerateRoom(): void {
    if (this.role !== 'host') return;
    this.room = '';
    this.sessionToken = '';
    this.peerLabel = '';
    this.peerMeta = null;
    this.teardownRtc();
    this.status = 'connecting';
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.sendWsSystem({ type: 'create_room' });
    } else {
      this.openSocket();
    }
    this.emitMetrics(true);
  }

  public sendControl(pkt: ControlPacket): { bytes: number; transport: TransportMode } {
    const raw = serializeControlPacket(pkt);
    const bytes = raw.length;
    this.lastRawPacket = raw;

    // Prefer unreliable unordered WebRTC DataChannel (UDP-like) when open
    if (this.dc && this.dc.readyState === 'open' && !pkt.action && !pkt.gearMode) {
      if (this.dc.bufferedAmount < 2048) {
        try {
          this.dc.send(raw);
          this.pktCountWindow += 1;
          this.pktBytesWindow += bytes;
          return { bytes, transport: 'webrtc-udp' };
        } catch {
          // Fall through to WebSocket
        }
      }
    }

    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      // Drop-don't-queue on high-frequency frames when send queue builds up
      const isAction = Boolean(pkt.action || pkt.gearMode);
      if (isAction || this.ws.bufferedAmount < 4096) {
        try {
          this.ws.send(raw);
          this.pktCountWindow += 1;
          this.pktBytesWindow += bytes;
        } catch {
          // Handled on close
        }
      }
    }
    return { bytes, transport: 'ws' };
  }

  public sendTelemetry(pkt: TelemetryPacket): void {
    const raw = JSON.stringify(pkt);
    if (this.dc && this.dc.readyState === 'open' && !pkt.event) {
      if (this.dc.bufferedAmount < 2048) {
        try {
          this.dc.send(raw);
          return;
        } catch {
          // fall back to WS
        }
      }
    }
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      if (pkt.event || this.ws.bufferedAmount < 4096) {
        try {
          this.ws.send(raw);
        } catch {
          // ignore
        }
      }
    }
  }

  public sendSensorMeta(meta: ControllerMeta): void {
    this.sendWsSystem({ type: 'sensor_meta', meta });
  }

  public sendSteeringConfig(config: SteeringConfig = DEFAULT_STEERING_CONFIG): void {
    this.sendWsSystem({ type: 'steering_config', config });
  }

  public getMetrics(): LinkMetrics {
    return {
      status: this.status,
      room: this.room,
      transport: this.transport,
      rttMs: this.rttMs,
      rttHistory: this.rttHistory.slice(),
      packetsPerSec: this.packetsPerSec,
      avgPacketBytes: this.avgPacketBytes,
      lastRawPacket: this.lastRawPacket,
      peerLabel: this.peerLabel,
      peerMeta: this.peerMeta,
      errorMessage: this.errorMessage,
      droppedLateFrames: this.droppedLateFrames,
    };
  }

  public dispose(): void {
    this.disposed = true;
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.pingTimer !== null) {
      window.clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
    if (this.statsTimer !== null) {
      window.clearInterval(this.statsTimer);
      this.statsTimer = null;
    }
    this.teardownRtc();
    if (this.ws) {
      try {
        this.ws.close(1000, 'Client disposed');
      } catch {
        // ignore
      }
      this.ws = null;
    }
    this.status = 'disconnected';
  }

  private openSocket(): void {
    if (this.disposed) return;
    if (this.ws) {
      try {
        this.ws.onopen = null;
        this.ws.onmessage = null;
        this.ws.onclose = null;
        this.ws.onerror = null;
        this.ws.close();
      } catch {
        // ignore
      }
      this.ws = null;
    }

    this.status = this.reconnectAttempts > 0 ? 'reconnecting' : 'connecting';
    this.emitMetrics(true);

    const ws = new WebSocket(buildWsUrl());
    this.ws = ws;

    ws.onopen = () => {
      if (this.disposed || this.ws !== ws) return;
      this.reconnectAttempts = 0;
      this.errorMessage = null;

      if (this.role === 'host') {
        if (this.room && this.sessionToken) {
          this.sendWsSystem({
            type: 'join_room',
            room: this.room,
            role: 'host',
            token: this.sessionToken,
            deviceLabel: this.deviceLabel,
          });
        } else {
          this.sendWsSystem({
            type: 'create_room',
            preferredCode: this.room || undefined,
          });
        }
      } else if (this.room) {
        this.sendWsSystem({
          type: 'join_room',
          room: this.room,
          role: 'controller',
          token: this.sessionToken || undefined,
          deviceLabel: this.deviceLabel,
        });
      } else {
        this.status = 'waiting';
        this.emitMetrics(true);
      }
    };

    ws.onmessage = (event) => {
      if (typeof event.data !== 'string') return;
      this.handleIncomingRaw(event.data, 'ws');
    };

    ws.onclose = (ev) => {
      if (this.disposed || this.ws !== ws) return;
      this.teardownRtc();
      // Do not loop reconnect if explicitly kicked by a newer phone taking over
      if (ev.code === 4002) {
        this.status = 'disconnected';
        this.emitMetrics(true);
        return;
      }
      this.scheduleReconnect();
    };

    ws.onerror = () => {
      // onclose handles retry
    };
  }

  private scheduleReconnect(): void {
    if (this.disposed) return;
    if (this.reconnectTimer !== null) return;
    this.status = 'reconnecting';
    this.emitMetrics(true);
    const delay = Math.min(3500, 450 * Math.pow(1.6, this.reconnectAttempts));
    this.reconnectAttempts += 1;
    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      this.openSocket();
    }, delay);
  }

  private startTimers(): void {
    if (this.pingTimer === null) {
      this.pingTimer = window.setInterval(() => {
        const seq = ++this.pingSeq;
        const now = performance.now();
        this.pendingPings.set(seq, now);
        if (this.pendingPings.size > 16) {
          const oldest = this.pendingPings.keys().next().value;
          if (oldest !== undefined) this.pendingPings.delete(oldest);
        }
        const msg = JSON.stringify({ type: 'ping', t: Date.now(), seq });
        if (this.dc && this.dc.readyState === 'open') {
          try {
            this.dc.send(msg);
            return;
          } catch {
            // fallback
          }
        }
        if (this.ws && this.ws.readyState === WebSocket.OPEN) {
          try {
            this.ws.send(msg);
          } catch {
            // ignore
          }
        }
      }, 1000);
    }

    if (this.statsTimer === null) {
      this.statsTimer = window.setInterval(() => {
        this.packetsPerSec = this.pktCountWindow;
        this.avgPacketBytes =
          this.pktCountWindow > 0 ? Math.round(this.pktBytesWindow / this.pktCountWindow) : 0;
        this.pktCountWindow = 0;
        this.pktBytesWindow = 0;
        this.emitMetrics(true);
      }, 1000);
    }
  }

  private handleIncomingRaw(raw: string, via: TransportMode): void {
    const msg = parseWireMessage(raw);
    if (!msg) return;

    if (isControlPacket(msg)) {
      // Drop out-of-order stale UDP packets (except sparse action triggers)
      if (!msg.action && !msg.gearMode && msg.t < this.lastControlTimestamp - 4) {
        this.droppedLateFrames += 1;
        return;
      }
      this.lastControlTimestamp = Math.max(this.lastControlTimestamp, msg.t);
      this.pktCountWindow += 1;
      this.pktBytesWindow += raw.length;
      this.lastRawPacket = raw;
      this.cb.onControl?.(msg, raw.length, via);
      this.emitMetrics(false);
      return;
    }

    if (isTelemetryPacket(msg)) {
      this.cb.onTelemetry?.(msg);
      return;
    }

    if (!isSystemMessage(msg)) return;

    switch (msg.type) {
      case 'ping': {
        // Direct DataChannel peer ping echo
        const pong = JSON.stringify({ type: 'pong', t: msg.t, seq: msg.seq });
        if (via === 'webrtc-udp' && this.dc && this.dc.readyState === 'open') {
          try {
            this.dc.send(pong);
          } catch {
            // ignore
          }
        }
        return;
      }

      case 'pong': {
        const sentAt = this.pendingPings.get(msg.seq);
        if (sentAt !== undefined) {
          this.pendingPings.delete(msg.seq);
          const sample = Math.max(1, Math.round(performance.now() - sentAt));
          this.rttMs = sample;
          this.rttHistory.push(sample);
          if (this.rttHistory.length > 36) this.rttHistory.shift();
          this.emitMetrics(true);
        }
        return;
      }

      case 'room_created': {
        this.room = msg.room;
        this.sessionToken = msg.hostToken;
        this.status = 'waiting';
        this.errorMessage = null;
        this.emitMetrics(true);
        return;
      }

      case 'joined': {
        this.room = msg.room;
        this.sessionToken = msg.token;
        this.errorMessage = null;
        this.status = msg.peerConnected ? 'paired' : 'waiting';
        this.emitMetrics(true);
        return;
      }

      case 'paired': {
        this.status = 'paired';
        this.peerLabel = msg.deviceLabel || (msg.peerRole === 'controller' ? '移动方向盘' : '显示端主机');
        this.errorMessage = null;
        this.lastControlTimestamp = 0;
        this.cb.onPeerPaired?.(this.peerLabel);
        this.emitMetrics(true);

        // Controller initiates offline-ready LAN WebRTC UDP DataChannel upgrade
        if (this.enableWebRtcUpgrade && this.role === 'controller') {
          void this.initiateWebRtc();
        }
        return;
      }

      case 'peer_left': {
        this.status = 'waiting';
        this.peerLabel = '';
        this.peerMeta = null;
        this.lastControlTimestamp = 0;
        this.teardownRtc();
        this.cb.onPeerLeft?.(msg.reason);
        this.emitMetrics(true);
        return;
      }

      case 'sensor_meta': {
        this.peerMeta = msg.meta;
        this.emitMetrics(false);
        return;
      }

      case 'steering_config': {
        this.cb.onSteeringConfig?.(msg.config);
        return;
      }

      case 'rtc_signal': {
        if (this.enableWebRtcUpgrade) {
          void this.handleRtcSignal(msg.signal);
        }
        return;
      }

      case 'error': {
        // If a host tried rejoining an expired room after server restart, automatically allocate a fresh one
        if (this.role === 'host' && msg.code === 'ROOM_NOT_FOUND') {
          const prev = this.room;
          this.sessionToken = '';
          this.sendWsSystem({ type: 'create_room', preferredCode: prev || undefined });
          return;
        }
        this.errorMessage = msg.message;
        if (msg.code === 'ROOM_NOT_FOUND' || msg.code === 'INVALID_ROOM') {
          this.status = 'error';
        }
        this.cb.onError?.(msg.code, msg.message);
        this.emitMetrics(true);
        return;
      }
    }
  }

  private sendWsSystem(msg: SystemMessage): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      try {
        this.ws.send(JSON.stringify(msg));
      } catch {
        // ignore
      }
    }
  }

  private async initiateWebRtc(): Promise<void> {
    if (typeof RTCPeerConnection === 'undefined') return;
    this.teardownRtc();

    try {
      // Empty iceServers ensures 100% offline LAN WiFi hotspot host-candidate discovery without external STUN stalls
      const pc = new RTCPeerConnection({ iceServers: [] });
      this.pc = pc;

      pc.onicecandidate = (ev) => {
        if (ev.candidate) {
          this.sendWsSystem({
            type: 'rtc_signal',
            signal: { kind: 'ice', data: ev.candidate.toJSON() },
          });
        }
      };

      pc.onconnectionstatechange = () => {
        if (
          pc.connectionState === 'failed' ||
          pc.connectionState === 'disconnected' ||
          pc.connectionState === 'closed'
        ) {
          if (this.transport === 'webrtc-udp') {
            this.transport = 'ws';
            this.emitMetrics(true);
          }
        }
      };

      // Unordered + 0 retransmits = true UDP semantics over SCTP/DTLS/UDP
      const dc = pc.createDataChannel('apex-ctrl-udp', {
        ordered: false,
        maxRetransmits: 0,
      });
      this.attachDataChannel(dc);

      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      this.sendWsSystem({
        type: 'rtc_signal',
        signal: { kind: 'offer', data: pc.localDescription },
      });
    } catch {
      // Silently stay on WebSocket fallback
      this.teardownRtc();
    }
  }

  private async handleRtcSignal(signal: RtcSignalPayload): Promise<void> {
    if (typeof RTCPeerConnection === 'undefined') return;
    try {
      if (signal.kind === 'offer' && this.role === 'host') {
        this.teardownRtc();
        const pc = new RTCPeerConnection({ iceServers: [] });
        this.pc = pc;

        pc.onicecandidate = (ev) => {
          if (ev.candidate) {
            this.sendWsSystem({
              type: 'rtc_signal',
              signal: { kind: 'ice', data: ev.candidate.toJSON() },
            });
          }
        };

        pc.ondatachannel = (ev) => {
          this.attachDataChannel(ev.channel);
        };

        pc.onconnectionstatechange = () => {
          if (
            pc.connectionState === 'failed' ||
            pc.connectionState === 'disconnected' ||
            pc.connectionState === 'closed'
          ) {
            if (this.transport === 'webrtc-udp') {
              this.transport = 'ws';
              this.emitMetrics(true);
            }
          }
        };

        await pc.setRemoteDescription(signal.data as RTCSessionDescriptionInit);
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        this.sendWsSystem({
          type: 'rtc_signal',
          signal: { kind: 'answer', data: pc.localDescription },
        });
      } else if (signal.kind === 'answer' && this.pc) {
        if (this.pc.signalingState === 'have-local-offer') {
          await this.pc.setRemoteDescription(signal.data as RTCSessionDescriptionInit);
        }
      } else if (signal.kind === 'ice' && this.pc && signal.data) {
        await this.pc.addIceCandidate(signal.data as RTCIceCandidateInit);
      }
    } catch {
      // Non-fatal: WebSocket remains primary active transport
    }
  }

  private attachDataChannel(dc: RTCDataChannel): void {
    this.dc = dc;
    dc.onopen = () => {
      if (this.dc !== dc) return;
      this.transport = 'webrtc-udp';
      this.emitMetrics(true);
    };
    dc.onclose = () => {
      if (this.dc === dc) {
        this.transport = 'ws';
        this.emitMetrics(true);
      }
    };
    dc.onerror = () => {
      if (this.dc === dc) {
        this.transport = 'ws';
        this.emitMetrics(true);
      }
    };
    dc.onmessage = (ev) => {
      if (typeof ev.data === 'string') {
        this.handleIncomingRaw(ev.data, 'webrtc-udp');
      }
    };
  }

  private teardownRtc(): void {
    if (this.dc) {
      try {
        this.dc.close();
      } catch {
        // ignore
      }
      this.dc = null;
    }
    if (this.pc) {
      try {
        this.pc.close();
      } catch {
        // ignore
      }
      this.pc = null;
    }
    this.transport = 'ws';
  }

  private emitMetrics(force: boolean): void {
    const now = performance.now();
    if (!force && now - this.lastMetricsEmit < 160) return;
    this.lastMetricsEmit = now;
    this.cb.onMetrics?.(this.getMetrics());
  }
}

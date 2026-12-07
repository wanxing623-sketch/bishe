import type { DataConnection, Peer } from 'peerjs';
import {
  DEFAULT_STEERING_CONFIG,
  generateRoomCode,
  isControlPacket,
  isSystemMessage,
  isTelemetryPacket,
  isValidRoomCode,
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
import { isStaticP2pMode } from './runtimeMode';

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
  staticMode: boolean;
  signalingReady: boolean;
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
  preferLocalSim?: boolean;
  callbacks?: LinkClientCallbacks;
}

const PEER_ID_PREFIX = 'apexlink-bishe-';

const PUBLIC_ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.cloudflare.com:3478' },
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
];

type BcEnvelope =
  | { __bc: 'hello'; from: string; deviceLabel: string }
  | { __bc: 'welcome'; from: string; deviceLabel: string }
  | { __bc: 'bye'; from: string }
  | { __bc: 'raw'; from: string; data: string };

function buildWsUrl(): string {
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}/ws`;
}

function hostPeerId(room: string): string {
  return `${PEER_ID_PREFIX}${normalizeRoomCode(room)}`;
}

export class LinkClient {
  private readonly role: 'host' | 'controller';
  private readonly deviceLabel: string;
  private readonly enableWebRtcUpgrade: boolean;
  private readonly preferLocalSim: boolean;
  private readonly staticMode: boolean;
  private readonly cb: LinkClientCallbacks;
  private readonly bcClientId = Math.random().toString(36).slice(2, 10);

  // Server WebSocket + LAN WebRTC upgrade handles
  private ws: WebSocket | null = null;
  private pc: RTCPeerConnection | null = null;
  private dc: RTCDataChannel | null = null;

  // Static GitHub Pages PeerJS WebRTC + same-browser BroadcastChannel handles
  private peer: Peer | null = null;
  private peerConn: DataConnection | null = null;
  private peerIdRetries = 0;
  private peerConnectTimer: number | null = null;
  private peerUsedReliableFallback = false;
  private bc: BroadcastChannel | null = null;
  private bcPairedPeerId: string | null = null;
  private bcProbeTimer: number | null = null;

  private room = '';
  private sessionToken = '';
  private disposed = false;
  private signalingReady = false;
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
  private lastMetricsEmit = 0;

  constructor(options: LinkClientOptions) {
    this.role = options.role;
    this.room = options.roomCode ? normalizeRoomCode(options.roomCode) : '';
    this.deviceLabel =
      options.deviceLabel || (options.role === 'host' ? '显示端主机' : '移动方向盘');
    this.enableWebRtcUpgrade = options.enableWebRtcUpgrade ?? true;
    this.preferLocalSim = options.preferLocalSim ?? false;
    this.staticMode = isStaticP2pMode();
    this.transport = this.staticMode ? 'webrtc-udp' : 'ws';
    this.cb = options.callbacks ?? {};
  }

  public start(): void {
    this.disposed = false;
    if (this.staticMode) {
      this.startStaticP2p();
    } else {
      this.openSocket();
    }
    this.startTimers();
  }

  public joinRoom(roomCode: string): void {
    this.room = normalizeRoomCode(roomCode);
    this.sessionToken = '';
    this.errorMessage = null;
    this.peerUsedReliableFallback = false;

    if (this.staticMode) {
      this.teardownStaticP2p();
      this.startStaticP2p();
      this.emitMetrics(true);
      return;
    }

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
    this.errorMessage = null;

    if (this.staticMode) {
      this.teardownStaticP2p();
      this.peerIdRetries = 0;
      this.startStaticP2p();
      this.emitMetrics(true);
      return;
    }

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
    const isAction = Boolean(pkt.action || pkt.gearMode || pkt.quizAnswer !== undefined);

    if (this.staticMode) {
      if (this.bc && this.bcPairedPeerId && this.transport === 'local-sim') {
        this.postBc({ __bc: 'raw', from: this.bcClientId, data: raw });
        this.pktCountWindow += 1;
        this.pktBytesWindow += bytes;
        return { bytes, transport: 'local-sim' };
      }
      if (this.peerConn && this.peerConn.open) {
        const buf = this.peerConn.dataChannel?.bufferedAmount ?? 0;
        if (isAction || buf < 2048) {
          try {
            this.peerConn.send(raw);
            this.pktCountWindow += 1;
            this.pktBytesWindow += bytes;
          } catch {
            // handled on close
          }
        }
      }
      return { bytes, transport: 'webrtc-udp' };
    }

    // Embedded server mode: prefer unreliable unordered WebRTC DataChannel (UDP-like) when open
    if (this.dc && this.dc.readyState === 'open' && !isAction) {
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

    if (this.staticMode) {
      if (this.bc && this.bcPairedPeerId && this.transport === 'local-sim') {
        this.postBc({ __bc: 'raw', from: this.bcClientId, data: raw });
        return;
      }
      if (this.peerConn && this.peerConn.open) {
        const buf = this.peerConn.dataChannel?.bufferedAmount ?? 0;
        if (pkt.event || buf < 4096) {
          try {
            this.peerConn.send(raw);
          } catch {
            // ignore
          }
        }
      }
      return;
    }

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
    this.sendSystem({ type: 'sensor_meta', meta });
  }

  public sendSteeringConfig(config: SteeringConfig = DEFAULT_STEERING_CONFIG): void {
    this.sendSystem({ type: 'steering_config', config });
  }

  public getMetrics(): LinkMetrics {
    return {
      status: this.status,
      room: this.room,
      transport: this.transport,
      staticMode: this.staticMode,
      signalingReady: this.signalingReady,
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
    this.teardownStaticP2p();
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

  // =========================================================================
  // STATIC GITHUB PAGES MODE (PeerJS WebRTC P2P + Same-Browser BroadcastChannel)
  // =========================================================================
  private startStaticP2p(): void {
    if (this.disposed) return;

    if (this.role === 'host') {
      if (!isValidRoomCode(this.room)) {
        this.room = generateRoomCode();
      }
      this.status = 'waiting';
      this.signalingReady = false;
      this.transport = 'webrtc-udp';
      this.emitMetrics(true);

      // Instant same-browser channel for the single-laptop "打开模拟手机端" popup
      this.openBroadcastChannel(this.room);
      // Public PeerJS signaling for real cross-device phone QR scanning over WebRTC P2P
      void this.initPeerHost(this.room);
      return;
    }

    // Controller role
    if (!this.room) {
      this.status = 'waiting';
      this.emitMetrics(true);
      return;
    }
    if (!isValidRoomCode(this.room)) {
      this.status = 'error';
      this.errorMessage = '房间码格式不正确（需为 4 位字母/数字）';
      this.emitMetrics(true);
      return;
    }

    this.status = this.reconnectAttempts > 0 ? 'reconnecting' : 'connecting';
    this.signalingReady = false;
    this.errorMessage = null;
    this.emitMetrics(true);

    if (this.preferLocalSim && typeof BroadcastChannel !== 'undefined') {
      this.openBroadcastChannel(this.room);
      this.postBc({
        __bc: 'hello',
        from: this.bcClientId,
        deviceLabel: this.deviceLabel,
      });
      this.bcProbeTimer = window.setTimeout(() => {
        this.bcProbeTimer = null;
        if (!this.disposed && !this.bcPairedPeerId) {
          this.closeBroadcastChannel();
          void this.initPeerController(this.room);
        }
      }, 360);
      return;
    }

    void this.initPeerController(this.room);
  }

  private openBroadcastChannel(room: string): void {
    this.closeBroadcastChannel();
    if (typeof BroadcastChannel === 'undefined') return;
    try {
      const bc = new BroadcastChannel(`apex-link-room-${room}`);
      this.bc = bc;
      bc.onmessage = (ev: MessageEvent<BcEnvelope>) => {
        const msg = ev.data;
        if (!msg || typeof msg !== 'object' || msg.from === this.bcClientId) return;

        if (msg.__bc === 'hello' && this.role === 'host') {
          // Close previous WebRTC controller if simulator takes over on host browser
          if (this.peerConn) {
            try {
              this.peerConn.close();
            } catch {
              // ignore
            }
            this.peerConn = null;
          }
          this.bcPairedPeerId = msg.from;
          this.transport = 'local-sim';
          this.status = 'paired';
          this.peerLabel = msg.deviceLabel || '本机模拟方向盘';
          this.errorMessage = null;
          this.lastControlTimestamp = 0;
          this.postBc({
            __bc: 'welcome',
            from: this.bcClientId,
            deviceLabel: this.deviceLabel,
          });
          this.cb.onPeerPaired?.(this.peerLabel);
          this.emitMetrics(true);
        } else if (msg.__bc === 'welcome' && this.role === 'controller') {
          if (this.bcProbeTimer !== null) {
            window.clearTimeout(this.bcProbeTimer);
            this.bcProbeTimer = null;
          }
          this.bcPairedPeerId = msg.from;
          this.signalingReady = true;
          this.transport = 'local-sim';
          this.status = 'paired';
          this.peerLabel = msg.deviceLabel || '显示端主机';
          this.errorMessage = null;
          this.lastControlTimestamp = 0;
          this.cb.onPeerPaired?.(this.peerLabel);
          this.emitMetrics(true);
        } else if (msg.__bc === 'bye' && msg.from === this.bcPairedPeerId) {
          this.bcPairedPeerId = null;
          if (!this.peerConn?.open) {
            this.status = 'waiting';
            this.transport = 'webrtc-udp';
            this.peerLabel = '';
            this.peerMeta = null;
            this.cb.onPeerLeft?.('disconnected');
            this.emitMetrics(true);
          }
        } else if (msg.__bc === 'raw' && msg.from === this.bcPairedPeerId) {
          this.handleIncomingRaw(msg.data, 'local-sim');
        }
      };
    } catch {
      this.bc = null;
    }
  }

  private postBc(env: BcEnvelope): void {
    try {
      this.bc?.postMessage(env);
    } catch {
      // ignore
    }
  }

  private closeBroadcastChannel(): void {
    if (this.bcProbeTimer !== null) {
      window.clearTimeout(this.bcProbeTimer);
      this.bcProbeTimer = null;
    }
    if (this.bc) {
      if (this.bcPairedPeerId) {
        this.postBc({ __bc: 'bye', from: this.bcClientId });
      }
      try {
        this.bc.close();
      } catch {
        // ignore
      }
      this.bc = null;
    }
    this.bcPairedPeerId = null;
  }

  private async initPeerHost(room: string): Promise<void> {
    try {
      const { default: PeerCtor } = await import('peerjs');
      if (this.disposed || this.room !== room) return;

      const peer = new PeerCtor(hostPeerId(room), {
        debug: 0,
        config: { iceServers: PUBLIC_ICE_SERVERS },
      });
      this.peer = peer;

      peer.on('open', () => {
        if (this.disposed || this.peer !== peer) return;
        this.signalingReady = true;
        this.reconnectAttempts = 0;
        this.errorMessage = null;
        if (this.status !== 'paired') this.status = 'waiting';
        this.emitMetrics(true);
      });

      peer.on('connection', (conn) => {
        if (this.disposed || this.peer !== peer) {
          conn.close();
          return;
        }
        this.bindPeerDataConnection(conn, true);
      });

      peer.on('disconnected', () => {
        if (this.disposed || this.peer !== peer) return;
        this.signalingReady = false;
        this.emitMetrics(true);
        window.setTimeout(() => {
          if (!this.disposed && this.peer === peer && peer.disconnected && !peer.destroyed) {
            try {
              peer.reconnect();
            } catch {
              // ignore
            }
          }
        }, 1200);
      });

      peer.on('error', (err) => {
        if (this.disposed || this.peer !== peer) return;
        const type = (err as { type?: string }).type || '';
        if (type === 'unavailable-id' && this.peerIdRetries < 6) {
          this.peerIdRetries += 1;
          this.destroyPeerOnly();
          this.room = generateRoomCode();
          this.openBroadcastChannel(this.room);
          this.emitMetrics(true);
          void this.initPeerHost(this.room);
          return;
        }
        // Keep an active WebRTC P2P or local-sim session running if signaling flickers
        this.signalingReady = false;
        if (this.status !== 'paired') {
          this.errorMessage = 'WebRTC 公共信令连接受限，仍可使用「打开模拟手机端」或键盘试驾';
          this.scheduleStaticReconnect();
        }
        this.emitMetrics(true);
      });
    } catch {
      if (this.disposed) return;
      this.signalingReady = false;
      this.errorMessage = 'WebRTC 模块加载失败';
      this.emitMetrics(true);
    }
  }

  private async initPeerController(room: string): Promise<void> {
    try {
      const { default: PeerCtor } = await import('peerjs');
      if (this.disposed || this.room !== room) return;

      const peer = new PeerCtor({
        debug: 0,
        config: { iceServers: PUBLIC_ICE_SERVERS },
      });
      this.peer = peer;

      peer.on('open', () => {
        if (this.disposed || this.peer !== peer) return;
        this.signalingReady = true;
        this.connectPeerToHost(peer, room, this.peerUsedReliableFallback);
      });

      peer.on('error', (err) => {
        if (this.disposed || this.peer !== peer) return;
        const type = (err as { type?: string }).type || '';
        if (type === 'peer-unavailable') {
          this.status = 'error';
          this.errorMessage = `未找到房间 ${room}，请确认电脑显示端已打开或重新扫码`;
          this.cb.onError?.('ROOM_NOT_FOUND', this.errorMessage);
          this.emitMetrics(true);
          return;
        }
        if (this.status !== 'paired') {
          this.errorMessage = 'WebRTC 连接失败，正在重试（建议手机与电脑连入同一 WiFi）';
          this.scheduleStaticReconnect();
        }
        this.emitMetrics(true);
      });

      peer.on('disconnected', () => {
        if (this.disposed || this.peer !== peer) return;
        if (this.status !== 'paired') {
          this.scheduleStaticReconnect();
        }
      });
    } catch {
      if (this.disposed) return;
      this.status = 'error';
      this.errorMessage = '当前浏览器不支持 WebRTC 连接';
      this.emitMetrics(true);
    }
  }

  private connectPeerToHost(peer: Peer, room: string, reliable: boolean): void {
    if (this.peerConnectTimer !== null) {
      window.clearTimeout(this.peerConnectTimer);
      this.peerConnectTimer = null;
    }
    const conn = peer.connect(hostPeerId(room), {
      label: 'apex-ctrl',
      serialization: 'raw',
      reliable,
      metadata: { deviceLabel: this.deviceLabel },
    });
    this.bindPeerDataConnection(conn, false);

    // If unreliable UDP handshake stalls behind a strict browser/NAT, retry once with reliable mode
    this.peerConnectTimer = window.setTimeout(() => {
      this.peerConnectTimer = null;
      if (this.disposed || this.peer !== peer || conn.open) return;
      try {
        conn.close();
      } catch {
        // ignore
      }
      if (!reliable) {
        this.peerUsedReliableFallback = true;
        this.connectPeerToHost(peer, room, true);
      } else {
        this.errorMessage = 'P2P 直连超时：请确认手机与电脑连在同一 WiFi / 热点（部分 4G/5G NAT 会拦截直连）';
        this.scheduleStaticReconnect();
        this.emitMetrics(true);
      }
    }, 6500);
  }

  private bindPeerDataConnection(conn: DataConnection, isIncomingOnHost: boolean): void {
    const onOpen = () => {
      if (this.disposed) {
        conn.close();
        return;
      }
      if (this.peerConnectTimer !== null) {
        window.clearTimeout(this.peerConnectTimer);
        this.peerConnectTimer = null;
      }
      if (isIncomingOnHost) {
        // Disconnect previous controller cleanly (supports seamless new phone QR takeover)
        if (this.peerConn && this.peerConn !== conn) {
          try {
            this.peerConn.close();
          } catch {
            // ignore
          }
        }
        if (this.bcPairedPeerId) {
          this.postBc({ __bc: 'bye', from: this.bcClientId });
          this.bcPairedPeerId = null;
        }
      }
      this.peerConn = conn;
      this.reconnectAttempts = 0;
      this.transport = 'webrtc-udp';
      this.status = 'paired';
      const meta = conn.metadata as { deviceLabel?: string } | undefined;
      this.peerLabel =
        meta?.deviceLabel?.slice(0, 40) ||
        (this.role === 'host' ? '移动方向盘' : '显示端主机');
      this.errorMessage = null;
      this.lastControlTimestamp = 0;
      this.cb.onPeerPaired?.(this.peerLabel);
      this.emitMetrics(true);
    };

    if (conn.open) {
      onOpen();
    } else {
      conn.on('open', onOpen);
    }

    conn.on('data', (payload) => {
      if (this.peerConn !== conn && !conn.open) return;
      const raw = typeof payload === 'string' ? payload : JSON.stringify(payload);
      this.handleIncomingRaw(raw, 'webrtc-udp');
    });

    const onClose = () => {
      if (this.peerConn !== conn) return;
      this.peerConn = null;
      this.peerLabel = '';
      this.peerMeta = null;
      this.lastControlTimestamp = 0;
      this.status = 'waiting';
      this.cb.onPeerLeft?.('disconnected');
      this.emitMetrics(true);
      if (this.role === 'controller' && !this.disposed) {
        this.scheduleStaticReconnect();
      }
    };

    conn.on('close', onClose);
    conn.on('error', onClose);
  }

  private scheduleStaticReconnect(): void {
    if (this.disposed || this.reconnectTimer !== null) return;
    if (this.status !== 'paired') {
      this.status = 'reconnecting';
    }
    const delay = Math.min(5000, 900 * Math.pow(1.5, this.reconnectAttempts));
    this.reconnectAttempts += 1;
    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      if (this.disposed || this.status === 'paired') return;
      this.destroyPeerOnly();
      if (this.role === 'host') {
        void this.initPeerHost(this.room);
      } else if (isValidRoomCode(this.room)) {
        void this.initPeerController(this.room);
      }
    }, delay);
  }

  private destroyPeerOnly(): void {
    if (this.peerConnectTimer !== null) {
      window.clearTimeout(this.peerConnectTimer);
      this.peerConnectTimer = null;
    }
    if (this.peerConn) {
      try {
        this.peerConn.close();
      } catch {
        // ignore
      }
      this.peerConn = null;
    }
    if (this.peer) {
      try {
        this.peer.destroy();
      } catch {
        // ignore
      }
      this.peer = null;
    }
    this.signalingReady = false;
  }

  private teardownStaticP2p(): void {
    this.destroyPeerOnly();
    this.closeBroadcastChannel();
  }

  // =========================================================================
  // EMBEDDED NODE.JS SERVER MODE (WebSocket + Offline LAN WebRTC UDP Upgrade)
  // =========================================================================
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
    this.signalingReady = false;
    this.emitMetrics(true);

    const ws = new WebSocket(buildWsUrl());
    this.ws = ws;

    ws.onopen = () => {
      if (this.disposed || this.ws !== ws) return;
      this.reconnectAttempts = 0;
      this.signalingReady = true;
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
      this.signalingReady = false;
      this.teardownRtc();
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
    if (this.disposed || this.reconnectTimer !== null) return;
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
        const msg = JSON.stringify({ type: 'ping', t: Date.now(), seq });

        let sent = false;
        if (this.staticMode) {
          if (this.bc && this.bcPairedPeerId && this.transport === 'local-sim') {
            this.postBc({ __bc: 'raw', from: this.bcClientId, data: msg });
            sent = true;
          } else if (this.peerConn && this.peerConn.open) {
            try {
              this.peerConn.send(msg);
              sent = true;
            } catch {
              // ignore
            }
          }
        } else if (this.dc && this.dc.readyState === 'open') {
          try {
            this.dc.send(msg);
            sent = true;
          } catch {
            // fallback
          }
        } else if (this.ws && this.ws.readyState === WebSocket.OPEN) {
          try {
            this.ws.send(msg);
            sent = true;
          } catch {
            // ignore
          }
        }

        if (sent) {
          this.pendingPings.set(seq, now);
          if (this.pendingPings.size > 16) {
            const oldest = this.pendingPings.keys().next().value;
            if (oldest !== undefined) this.pendingPings.delete(oldest);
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
        const pong = JSON.stringify({ type: 'pong', t: msg.t, seq: msg.seq });
        if (via === 'local-sim' && this.bc && this.bcPairedPeerId) {
          this.postBc({ __bc: 'raw', from: this.bcClientId, data: pong });
        } else if (via === 'webrtc-udp' && this.peerConn && this.peerConn.open) {
          try {
            this.peerConn.send(pong);
          } catch {
            // ignore
          }
        } else if (via === 'webrtc-udp' && this.dc && this.dc.readyState === 'open') {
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
        this.peerLabel =
          msg.deviceLabel || (msg.peerRole === 'controller' ? '移动方向盘' : '显示端主机');
        this.errorMessage = null;
        this.lastControlTimestamp = 0;
        this.cb.onPeerPaired?.(this.peerLabel);
        this.emitMetrics(true);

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
        if (this.enableWebRtcUpgrade && !this.staticMode) {
          void this.handleRtcSignal(msg.signal);
        }
        return;
      }

      case 'error': {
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

  private sendSystem(msg: SystemMessage): void {
    const raw = JSON.stringify(msg);
    if (this.staticMode) {
      if (this.bc && this.bcPairedPeerId && this.transport === 'local-sim') {
        this.postBc({ __bc: 'raw', from: this.bcClientId, data: raw });
        return;
      }
      if (this.peerConn && this.peerConn.open) {
        try {
          this.peerConn.send(raw);
        } catch {
          // ignore
        }
      }
      return;
    }
    this.sendWsSystem(msg);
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
    if (!this.staticMode) {
      this.transport = 'ws';
    }
  }

  private emitMetrics(force: boolean): void {
    const now = performance.now();
    if (!force && now - this.lastMetricsEmit < 160) return;
    this.lastMetricsEmit = now;
    this.cb.onMetrics?.(this.getMetrics());
  }
}

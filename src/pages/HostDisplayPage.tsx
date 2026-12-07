import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Camera,
  Flag,
  Flame,
  Map as MapIcon,
  QrCode,
  RotateCcw,
  Trophy,
  Volume2,
  VolumeX,
  Wind,
  X,
  Zap,
} from 'lucide-react';
import {
  DEFAULT_STEERING_CONFIG,
  clamp,
  type ControlPacket,
  type GearLabel,
  type ServerInfoResponse,
  type SteeringConfig,
  type TelemetryPacket,
} from '@shared/protocol';
import { PairingModal } from '../components/PairingModal';
import { TelemetryInspector } from '../components/TelemetryInspector';
import { TrackMinimap, type MinimapRivalDot } from '../components/TrackMinimap';
import { TrackSelector } from '../components/TrackSelector';
import { AiRaceManager, type RaceStandingEntry } from '../game/aiRacers';
import { RaceAudioEngine } from '../game/audioEngine';
import { RaceScene, type CameraMode } from '../game/raceScene';
import { buildTrack, type TrackDefinition, type TrackId } from '../game/track';
import { VehiclePhysics, type RacePhase } from '../game/vehiclePhysics';
import { LinkClient, type LinkMetrics } from '../net/linkClient';
import { isStaticP2pMode } from '../net/runtimeMode';
import { formatLapTime, getLatencyColorClass } from '../utils/format';

interface HudSnapshot {
  speedKmh: number;
  gear: GearLabel;
  gearMode: 'D' | 'R';
  rpm: number;
  maxRpm: number;
  steer: number;
  throttle: number;
  brake: number;
  slipRatio: number;
  slipstream: number;
  lap: number;
  totalLaps: number;
  currentLapMs: number;
  bestLapMs: number | null;
  lastLapMs: number | null;
  totalRaceMs: number;
  lapTimes: number[];
  collisionCount: number;
  phase: RacePhase;
  countdownLights: number;
  surface: 'asphalt' | 'curb' | 'runoff';
  wrongWay: boolean;
  carX: number;
  carZ: number;
  carHeading: number;
  upcomingTurn: {
    severity: number;
    direction: -1 | 0 | 1;
    distanceM: number;
  };
  inputSource: 'mobile' | 'keyboard' | 'idle';
  rivals: MinimapRivalDot[];
  standings: RaceStandingEntry[];
  playerPos: number;
  totalCars: number;
}

const WATCHDOG_STALE_MS = 480;

const INITIAL_METRICS: LinkMetrics = {
  status: 'connecting',
  room: '',
  transport: 'ws',
  staticMode: false,
  signalingReady: false,
  rttMs: null,
  rttHistory: [],
  packetsPerSec: 0,
  avgPacketBytes: 0,
  lastRawPacket: '',
  peerLabel: '',
  peerMeta: null,
  errorMessage: null,
  droppedLateFrames: 0,
};

function cameraLabel(mode: CameraMode): string {
  if (mode === 'cockpit') return '第一人称驾驶舱';
  if (mode === 'hood') return '引擎盖视角';
  return '追尾视角';
}

export const HostDisplayPage: React.FC = () => {
  const [selectedTrackId, setSelectedTrackId] = useState<TrackId>('coastal');
  const track = useMemo<TrackDefinition>(() => buildTrack(selectedTrackId, 480), [selectedTrackId]);
  const [aiCount, setAiCount] = useState<number>(track.defaultAiCount);

  const trackRef = useRef<TrackDefinition>(track);
  const aiCountRef = useRef<number>(aiCount);
  const canvasHostRef = useRef<HTMLDivElement | null>(null);
  const sceneRef = useRef<RaceScene | null>(null);
  const aiRef = useRef<AiRaceManager>(new AiRaceManager(track, track.defaultAiCount, 3));
  const physicsRef = useRef<VehiclePhysics>(
    new VehiclePhysics(track, 3, aiRef.current.getPlayerGridOffset())
  );
  const audioRef = useRef<RaceAudioEngine>(new RaceAudioEngine());
  const linkRef = useRef<LinkClient | null>(null);

  // Real-time input refs (avoid React re-render inside 60Hz loop)
  const mobileInputRef = useRef<{
    steer: number;
    throttle: number;
    brake: number;
    gearMode: 'D' | 'R';
    lastPacketMs: number;
  }>({
    steer: 0,
    throttle: 0,
    brake: 0,
    gearMode: 'D',
    lastPacketMs: 0,
  });

  const keysRef = useRef<Set<string>>(new Set());
  const kbSteerRef = useRef(0);
  const kbGearModeRef = useRef<'D' | 'R'>('D');

  const [metrics, setMetrics] = useState<LinkMetrics>(INITIAL_METRICS);
  const [serverInfo, setServerInfo] = useState<ServerInfoResponse | null>(null);
  const [steeringConfig, setSteeringConfig] = useState<SteeringConfig>(DEFAULT_STEERING_CONFIG);
  const [lastTelemetry, setLastTelemetry] = useState<TelemetryPacket | null>(null);
  const [showPairing, setShowPairing] = useState(true);
  const [showTrackModal, setShowTrackModal] = useState(false);
  const [showInspector, setShowInspector] = useState(false);
  const [cameraMode, setCameraMode] = useState<CameraMode>('cockpit');
  const [muted, setMuted] = useState(false);
  const [webglError, setWebglError] = useState<string | null>(null);
  const [collisionFlash, setCollisionFlash] = useState(0);
  const [goBanner, setGoBanner] = useState(false);
  const [toast, setToast] = useState<{ text: string; tone: 'emerald' | 'amber' | 'sky' } | null>(
    null
  );

  const toastTimerRef = useRef<number | null>(null);
  const showToast = useCallback((text: string, tone: 'emerald' | 'amber' | 'sky' = 'sky') => {
    setToast({ text, tone });
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 2800);
  }, []);

  const [hud, setHud] = useState<HudSnapshot>(() => {
    const s = physicsRef.current.state;
    return {
      speedKmh: 0,
      gear: s.gear,
      gearMode: s.gearMode,
      rpm: s.rpm,
      maxRpm: s.maxRpm,
      steer: 0,
      throttle: 0,
      brake: 0,
      slipRatio: 0,
      slipstream: 0,
      lap: s.lap,
      totalLaps: s.totalLaps,
      currentLapMs: 0,
      bestLapMs: null,
      lastLapMs: null,
      totalRaceMs: 0,
      lapTimes: [],
      collisionCount: 0,
      phase: s.phase,
      countdownLights: s.countdownLights,
      surface: s.surface,
      wrongWay: false,
      carX: s.x,
      carZ: s.z,
      carHeading: s.heading,
      upcomingTurn: s.projection.upcomingTurn,
      inputSource: 'idle',
      rivals: [],
      standings: [],
      playerPos: 1,
      totalCars: 1,
    };
  });

  const handleSelectTrack = useCallback(
    (nextId: TrackId) => {
      const nextTrack = buildTrack(nextId, 480);
      const nextAi = nextTrack.defaultAiCount;
      trackRef.current = nextTrack;
      aiCountRef.current = nextAi;
      setSelectedTrackId(nextId);
      setAiCount(nextAi);

      aiRef.current.setTrack(nextTrack, nextAi, nextTrack.recommendedLaps);
      physicsRef.current.setTrack(
        nextTrack,
        nextTrack.recommendedLaps,
        aiRef.current.getPlayerGridOffset()
      );
      sceneRef.current?.loadTrack(nextTrack);
      kbGearModeRef.current = 'D';
      mobileInputRef.current.gearMode = 'D';

      const modeText = nextAi > 0 ? `${nextAi} 辆 AI 同场竞速` : '单人计时模式';
      showToast(`已切换赛道：${nextTrack.name} · ${modeText}`, 'sky');
    },
    [showToast]
  );

  const handleChangeAiCount = useCallback(
    (count: number) => {
      aiCountRef.current = count;
      setAiCount(count);
      const curTrack = trackRef.current;
      const wasRacing = physicsRef.current.state.phase === 'racing';
      aiRef.current.reset(count, curTrack.recommendedLaps);
      const grid = aiRef.current.getPlayerGridOffset();
      if (wasRacing) {
        physicsRef.current.startCountdown(grid);
      } else {
        physicsRef.current.state = physicsRef.current.createInitialState(
          curTrack.recommendedLaps,
          'waiting',
          grid
        );
      }
      showToast(count > 0 ? `已开启 ${count} 辆 AI 对手同场竞赛` : '已切换为单人计时模式', 'sky');
    },
    [showToast]
  );

  const handleStartRace = useCallback(() => {
    audioRef.current.unlock();
    aiRef.current.reset(aiCountRef.current, trackRef.current.recommendedLaps);
    physicsRef.current.startCountdown(aiRef.current.getPlayerGridOffset());
    setShowPairing(false);
    setShowTrackModal(false);
  }, []);

  const handleStartKeyboard = useCallback(() => {
    audioRef.current.unlock();
    if (physicsRef.current.state.phase === 'waiting' || physicsRef.current.state.phase === 'finished') {
      aiRef.current.reset(aiCountRef.current, trackRef.current.recommendedLaps);
      physicsRef.current.startFreeDrive(aiRef.current.getPlayerGridOffset());
    }
    setShowPairing(false);
    setShowTrackModal(false);
    showToast('已进入键盘试驾模式：W/S/A/D 驾驶，C 切换视角，T 切换地图', 'sky');
  }, [showToast]);

  const handleResetCar = useCallback(() => {
    audioRef.current.unlock();
    physicsRef.current.resetToTrack();
    kbGearModeRef.current = 'D';
    mobileInputRef.current.gearMode = 'D';
    showToast('车辆已复位至赛道中心', 'sky');
  }, [showToast]);

  const handleCycleCamera = useCallback(() => {
    if (!sceneRef.current) return;
    const next = sceneRef.current.cycleCameraMode();
    setCameraMode(next);
    showToast(`已切换：${cameraLabel(next)}`, 'sky');
  }, [showToast]);

  const handleToggleMute = useCallback(() => {
    audioRef.current.unlock();
    const next = !audioRef.current.isMuted();
    audioRef.current.setMuted(next);
    setMuted(next);
  }, []);

  const handleRegenerateRoom = useCallback(() => {
    linkRef.current?.regenerateRoom();
    showToast('已生成新的房间配对码', 'sky');
  }, [showToast]);

  // Fetch LAN interface metadata from embedded Node server (skipped on static GitHub Pages)
  useEffect(() => {
    if (isStaticP2pMode()) return;
    let active = true;
    fetch('/api/server-info')
      .then((r) => (r.ok ? r.json() : null))
      .then((data: ServerInfoResponse | null) => {
        if (active && data) setServerInfo(data);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  // Initialize dual-transport signaling/control client (Host role)
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const preferredRoom = params.get('room') || undefined;

    const client = new LinkClient({
      role: 'host',
      roomCode: preferredRoom,
      deviceLabel: 'APEX LINK 显示端',
      enableWebRtcUpgrade: true,
      callbacks: {
        onMetrics: (m) => setMetrics(m),
        onSteeringConfig: (cfg) => setSteeringConfig(cfg),
        onPeerPaired: (label) => {
          showToast(`手机方向盘已连接：${label}`, 'emerald');
        },
        onPeerLeft: () => {
          // Immediately zero remote control so car coasts safely
          mobileInputRef.current.throttle = 0;
          mobileInputRef.current.brake = 0;
          mobileInputRef.current.steer = 0;
          mobileInputRef.current.lastPacketMs = 0;
          showToast('手机方向盘已断开，输入已自动回中保护', 'amber');
        },
        onControl: (pkt: ControlPacket) => {
          const m = mobileInputRef.current;
          m.steer = pkt.steer;
          m.throttle = pkt.throttle;
          m.brake = pkt.brake;
          if (pkt.gearMode) m.gearMode = pkt.gearMode;
          m.lastPacketMs = performance.now();

          if (pkt.action === 'reset') {
            physicsRef.current.resetToTrack();
            m.gearMode = 'D';
            showToast('手机端触发：车辆已复位', 'sky');
          } else if (pkt.action === 'camera' && sceneRef.current) {
            const next = sceneRef.current.cycleCameraMode();
            setCameraMode(next);
            showToast(`手机端切换：${cameraLabel(next)}`, 'sky');
          } else if (pkt.action === 'start') {
            audioRef.current.unlock();
            aiRef.current.reset(aiCountRef.current, trackRef.current.recommendedLaps);
            physicsRef.current.startCountdown(aiRef.current.getPlayerGridOffset());
            setShowPairing(false);
            setShowTrackModal(false);
          }
        },
      },
    });
    linkRef.current = client;
    client.start();

    return () => {
      client.dispose();
      linkRef.current = null;
    };
  }, [showToast]);

  // Keyboard listener (always available as fallback + quick shortcuts)
  useEffect(() => {
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.target instanceof HTMLInputElement || ev.target instanceof HTMLTextAreaElement) return;
      const code = ev.code;
      if (
        code === 'ArrowUp' ||
        code === 'ArrowDown' ||
        code === 'ArrowLeft' ||
        code === 'ArrowRight' ||
        code === 'Space'
      ) {
        ev.preventDefault();
      }
      audioRef.current.unlock();
      keysRef.current.add(code);

      if (ev.repeat) return;
      if (code === 'KeyC') {
        handleCycleCamera();
      } else if (code === 'KeyR') {
        handleResetCar();
      } else if (code === 'KeyI') {
        setShowInspector((v) => !v);
      } else if (code === 'KeyP' || code === 'KeyQ') {
        setShowPairing((v) => !v);
      } else if (code === 'KeyT') {
        setShowTrackModal((v) => !v);
      } else if (code === 'KeyM') {
        handleToggleMute();
      } else if (code === 'Escape') {
        setShowPairing(false);
        setShowTrackModal(false);
        setShowInspector(false);
      } else if (code === 'ShiftLeft' || code === 'ShiftRight') {
        kbGearModeRef.current = kbGearModeRef.current === 'D' ? 'R' : 'D';
        showToast(`挡位切换：${kbGearModeRef.current === 'R' ? '倒挡 (R)' : '前进挡 (D)'}`, 'sky');
      } else if (code === 'Enter') {
        const ph = physicsRef.current.state.phase;
        if (ph === 'waiting' || ph === 'finished') {
          handleStartRace();
        }
      }
    };

    const onKeyUp = (ev: KeyboardEvent) => {
      keysRef.current.delete(ev.code);
    };

    const onBlur = () => {
      keysRef.current.clear();
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [handleCycleCamera, handleResetCar, handleStartRace, handleToggleMute, showToast]);

  // Mount Three.js 3D scene ONCE & run 60Hz physics + AI race + render loop
  useEffect(() => {
    const container = canvasHostRef.current;
    if (!container) return;

    let scene: RaceScene | null = null;
    try {
      scene = new RaceScene(container, trackRef.current);
      sceneRef.current = scene;
    } catch (err) {
      setWebglError(err instanceof Error ? err.message : '浏览器不支持 WebGL 渲染');
    }

    let rafId = 0;
    let lastFrameMs = performance.now();
    let lastHudEmitMs = 0;
    let lastTelemetryEmitMs = 0;
    let lastSlipstream = 0;
    let prevPhase: RacePhase = physicsRef.current.state.phase;

    const tick = (nowMs: number) => {
      rafId = window.requestAnimationFrame(tick);
      const dt = clamp((nowMs - lastFrameMs) / 1000, 0.001, 0.05);
      lastFrameMs = nowMs;

      // Read keyboard input (snappier turn-in rate)
      const keys = keysRef.current;
      const kbThrottle = keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0;
      const kbBrake = keys.has('KeyS') || keys.has('ArrowDown') || keys.has('Space') ? 1 : 0;
      const kbLeft = keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0;
      const kbRight = keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0;
      const kbSteerTarget = kbRight - kbLeft;
      const kbActive = kbThrottle > 0 || kbBrake > 0 || kbLeft > 0 || kbRight > 0;

      const rate = kbSteerTarget !== 0 ? 11.5 : 15.0;
      kbSteerRef.current += (kbSteerTarget - kbSteerRef.current) * (1 - Math.exp(-dt * rate));
      if (Math.abs(kbSteerRef.current) < 0.005 && kbSteerTarget === 0) kbSteerRef.current = 0;

      // Read mobile input with stale-packet watchdog
      const mob = mobileInputRef.current;
      const mobFresh = mob.lastPacketMs > 0 && nowMs - mob.lastPacketMs < WATCHDOG_STALE_MS;

      let steer = 0;
      let throttle = 0;
      let brake = 0;
      let gearMode: 'D' | 'R' = 'D';
      let inputSource: 'mobile' | 'keyboard' | 'idle' = 'idle';

      if (kbActive) {
        steer = kbSteerRef.current;
        throttle = kbThrottle;
        brake = kbBrake;
        gearMode = kbGearModeRef.current;
        inputSource = 'keyboard';
      } else if (mobFresh) {
        steer = mob.steer;
        throttle = mob.throttle;
        brake = mob.brake;
        gearMode = mob.gearMode;
        inputSource = 'mobile';
      } else {
        steer = kbSteerRef.current;
        if (Math.abs(steer) > 0.01) inputSource = 'keyboard';
      }

      const physics = physicsRef.current;
      const events = physics.step(
        { steer, throttle, brake, gearMode, slipstream: lastSlipstream },
        dt
      );
      const st = physics.state;

      // Step AI opponent race cars & resolve car-to-car door bumps + slipstream drafting!
      const aiMgr = aiRef.current;
      const aiRes = aiMgr.step(dt, st.phase, st, st.totalDist);
      lastSlipstream = aiRes.slipstream;
      if (aiRes.pushX !== 0 || aiRes.pushZ !== 0 || aiRes.impulseX !== 0 || aiRes.impulseZ !== 0) {
        physics.applyExternalBump(
          aiRes.pushX,
          aiRes.pushZ,
          aiRes.impulseX,
          aiRes.impulseZ,
          aiRes.intensity,
          aiRes.collided
        );
      }
      if (aiRes.collided) {
        events.push({
          event: 'collision',
          intensity: Math.round(aiRes.intensity * 100) / 100,
        });
      }

      // Compute live race standings when AI opponents are present
      const standings = aiMgr.count > 0 ? aiMgr.computeStandings(st, st.totalDist) : [];
      const playerStanding = standings.find((e) => e.isPlayer);
      const playerPos = playerStanding?.position ?? 1;
      const totalCars = aiMgr.count + 1;

      // Trigger GO! flash when leaving countdown
      if (prevPhase === 'countdown' && st.phase === 'racing') {
        setGoBanner(true);
        window.setTimeout(() => setGoBanner(false), 1100);
      }
      prevPhase = st.phase;

      // Audio & discrete haptic telemetry events
      audioRef.current.update({
        rpm: st.rpm,
        maxRpm: st.maxRpm,
        throttle,
        speedKmh: st.speedKmh,
        slipRatio: st.slipRatio,
        surface: st.surface,
        active: st.phase === 'racing' || st.phase === 'countdown',
      });

      const buildTelemetry = (
        ev?: TelemetryPacket['event'],
        intensity?: number
      ): TelemetryPacket => {
        const pkt: TelemetryPacket = {
          speed: st.speedKmh,
          gear: st.gear,
          rpm: Math.round(st.rpm),
          maxRpm: st.maxRpm,
          lap: st.lap,
          totalLaps: st.totalLaps,
          lapMs: Math.round(st.currentLapMs),
          bestMs: st.bestLapMs,
          offtrack: st.surface === 'runoff',
          phase: st.phase,
          pos: totalCars > 1 ? playerPos : undefined,
          totalCars: totalCars > 1 ? totalCars : undefined,
          trackName: trackRef.current.name,
        };
        if (ev) {
          pkt.event = ev;
          if (intensity !== undefined) pkt.intensity = intensity;
        }
        return pkt;
      };

      for (const ev of events) {
        audioRef.current.playEvent(ev.event, ev.intensity);
        const pkt = buildTelemetry(ev.event, ev.intensity);
        linkRef.current?.sendTelemetry(pkt);
        setLastTelemetry(pkt);

        if (ev.event === 'collision') {
          setCollisionFlash(clamp(ev.intensity, 0.3, 1));
          window.setTimeout(() => setCollisionFlash(0), 210);
        } else if (ev.event === 'lap' && st.lastLapMs !== null) {
          showToast(
            `第 ${st.lap - 1} 圈完成 · ${formatLapTime(st.lastLapMs)}${
              totalCars > 1 ? ` · 当前 P${playerPos}/${totalCars}` : ''
            }`,
            'emerald'
          );
        }
      }

      // Periodic low-frequency telemetry back-channel (~12Hz)
      if (nowMs - lastTelemetryEmitMs >= 82) {
        lastTelemetryEmitMs = nowMs;
        const pkt = buildTelemetry();
        linkRef.current?.sendTelemetry(pkt);
        setLastTelemetry(pkt);
      }

      // Render 3D scene (with AI cars, drift smoke, exhaust boost flames)
      scene?.render(st, brake, nowMs, aiMgr.cars, throttle);

      // Update React HUD snapshot (~20Hz)
      if (nowMs - lastHudEmitMs >= 48) {
        lastHudEmitMs = nowMs;
        setHud({
          speedKmh: st.speedKmh,
          gear: st.gear,
          gearMode: st.gearMode,
          rpm: Math.round(st.rpm),
          maxRpm: st.maxRpm,
          steer: st.steerVisual,
          throttle,
          brake,
          slipRatio: st.slipRatio,
          slipstream: st.slipstream,
          lap: st.lap,
          totalLaps: st.totalLaps,
          currentLapMs: st.currentLapMs,
          bestLapMs: st.bestLapMs,
          lastLapMs: st.lastLapMs,
          totalRaceMs: st.totalRaceMs,
          lapTimes: st.lapTimes.slice(),
          collisionCount: st.collisionCount,
          phase: st.phase,
          countdownLights: st.countdownLights,
          surface: st.surface,
          wrongWay: st.wrongWay,
          carX: st.x,
          carZ: st.z,
          carHeading: st.heading,
          upcomingTurn: st.projection.upcomingTurn,
          inputSource,
          rivals: aiMgr.cars.map((c) => ({
            id: c.profile.id,
            x: c.x,
            z: c.z,
            color: c.profile.bodyColor,
          })),
          standings,
          playerPos,
          totalCars,
        });
      }
    };

    rafId = window.requestAnimationFrame(tick);
    const audioEngine = audioRef.current;

    return () => {
      window.cancelAnimationFrame(rafId);
      scene?.dispose();
      sceneRef.current = null;
      audioEngine.dispose();
    };
  }, [showToast]);

  const rpmRatio = clamp((hud.rpm - 900) / (hud.maxRpm - 900), 0, 1);
  const rpmSegments = 18;
  const activeRpmSegments = Math.round(rpmRatio * rpmSegments);
  const isPaired = metrics.status === 'paired';

  return (
    <div className="relative h-dvh w-screen overflow-hidden bg-slate-900 select-none">
      {/* Three.js 3D viewport */}
      <div ref={canvasHostRef} className="absolute inset-0 h-full w-full" />

      {/* Fallback if WebGL unavailable */}
      {webglError && (
        <div className="absolute inset-0 flex items-center justify-center bg-slate-950 text-slate-200 p-6">
          <div className="max-w-md rounded-2xl border border-rose-500/40 bg-rose-950/30 p-6 text-center">
            <AlertTriangle className="h-10 w-10 text-rose-400 mx-auto mb-3" />
            <h2 className="text-base font-bold">3D WebGL 渲染初始化失败</h2>
            <p className="text-xs text-slate-300 mt-1.5">{webglError}</p>
            <p className="text-xs text-slate-400 mt-2">
              请开启浏览器硬件加速，仍可打开右上角扫码配对并测试通信协议遥测监视器。
            </p>
          </div>
        </div>
      )}

      {/* High-speed peripheral optic-flow glow (> 150 km/h or slipstream drafting!) */}
      <div
        className="pointer-events-none fixed inset-0 z-10 transition-opacity duration-200"
        style={{
          opacity:
            hud.phase === 'racing'
              ? clamp((hud.speedKmh - 145) / 100, 0, 0.55) + hud.slipstream * 0.25
              : 0,
          background:
            hud.slipstream > 0.25
              ? 'radial-gradient(ellipse at center, transparent 54%, rgba(56, 189, 248, 0.28) 100%)'
              : 'radial-gradient(ellipse at center, transparent 58%, rgba(15, 23, 42, 0.42) 100%)',
        }}
      />

      {/* Collision red vignette feedback */}
      <div
        className="pointer-events-none fixed inset-0 z-10 transition-opacity duration-150"
        style={{
          opacity: collisionFlash * 0.65,
          boxShadow: 'inset 0 0 110px 36px rgba(239, 68, 68, 0.85)',
        }}
      />

      {/* Top HUD Layer */}
      <header className="pointer-events-none fixed top-0 inset-x-0 z-20 flex items-start justify-between p-4 gap-3">
        {/* Top-Left: Track Minimap + Compact Live AI Standings */}
        <div className="pointer-events-auto hidden sm:flex flex-col gap-2">
          <TrackMinimap
            track={track}
            carX={hud.carX}
            carZ={hud.carZ}
            carHeading={hud.carHeading}
            rivals={hud.rivals}
            size={140}
          />
          {hud.totalCars > 1 && hud.standings.length > 0 && (
            <div className="w-[158px] rounded-2xl bg-slate-950/66 backdrop-blur-md border border-white/12 p-2 shadow-xl space-y-1 text-[10px]">
              <div className="flex items-center justify-between px-1 text-[9px] font-bold uppercase tracking-wider text-slate-400">
                <span>实时排名</span>
                <span className="font-mono">{hud.totalCars} 车</span>
              </div>
              {hud.standings.map((row) => (
                <div
                  key={row.id}
                  className={`flex items-center justify-between rounded-lg px-1.5 py-0.5 font-mono ${
                    row.isPlayer
                      ? 'bg-orange-500/25 border border-orange-400/45 text-white font-black'
                      : 'text-slate-300'
                  }`}
                >
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="w-3 text-slate-400">{row.position}</span>
                    <span
                      className="h-2 w-2 rounded-full shrink-0"
                      style={{ backgroundColor: row.color }}
                    />
                    <span className="truncate font-sans text-[10px]">
                      {row.isPlayer ? '你' : row.name}
                    </span>
                  </div>
                  <span className="text-[9px] text-slate-400 shrink-0 ml-1">
                    {row.position === 1 ? '领跑' : `+${row.gapSec.toFixed(1)}s`}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Top-Center: Position, Lap Counter & Timing Pill */}
        <div className="flex flex-col items-center gap-2 mx-auto sm:mx-0">
          <div className="flex items-center divide-x divide-white/12 rounded-2xl bg-slate-950/68 backdrop-blur-md border border-white/14 shadow-xl px-1 py-1.5">
            {hud.totalCars > 1 && (
              <div className="px-3.5 text-center">
                <div className="text-[9px] uppercase tracking-widest text-orange-300 font-bold">
                  POS 排名
                </div>
                <div className="text-base font-black font-mono text-orange-400 leading-tight">
                  {hud.playerPos}
                  <span className="text-xs text-slate-400 font-semibold">/{hud.totalCars}</span>
                </div>
              </div>
            )}
            <div className="px-3.5 text-center">
              <div className="text-[9px] uppercase tracking-widest text-slate-400 font-bold">
                LAP 圈数
              </div>
              <div className="text-base font-black font-mono text-white leading-tight">
                {hud.lap}
                <span className="text-xs text-slate-400 font-semibold">/{hud.totalLaps}</span>
              </div>
            </div>
            <div className="px-4 text-center min-w-[126px]">
              <div className="text-[9px] uppercase tracking-widest text-slate-400 font-bold">
                当前圈速
              </div>
              <div className="text-base font-black font-mono text-amber-300 leading-tight tabular-nums">
                {formatLapTime(hud.currentLapMs)}
              </div>
            </div>
            <div className="px-3.5 text-center hidden md:block min-w-[116px]">
              <div className="text-[9px] uppercase tracking-widest text-slate-400 font-bold">
                最佳圈速
              </div>
              <div className="text-sm font-bold font-mono text-emerald-300 leading-tight tabular-nums">
                {formatLapTime(hud.bestLapMs)}
              </div>
            </div>
          </div>

          {/* Wrong way alert */}
          {hud.wrongWay && hud.phase === 'racing' && (
            <div className="flex items-center gap-2 rounded-full bg-rose-600/92 px-4 py-1.5 text-xs font-extrabold tracking-wider text-white shadow-lg animate-pulse">
              <AlertTriangle className="h-4 w-4" />
              <span>逆行 · WRONG WAY（按 R 复位）</span>
            </div>
          )}

          {/* Upcoming sharp corner warning indicator */}
          {!hud.wrongWay &&
            hud.phase === 'racing' &&
            hud.speedKmh > 55 &&
            hud.upcomingTurn.direction !== 0 && (
              <div
                className={`flex items-center gap-2 rounded-full px-3.5 py-1 text-xs font-extrabold shadow-lg backdrop-blur-md border ${
                  hud.upcomingTurn.severity > 0.55
                    ? 'bg-rose-600/85 border-rose-300/40 text-white'
                    : 'bg-amber-500/85 border-amber-200/45 text-slate-950'
                }`}
              >
                {hud.upcomingTurn.direction < 0 ? (
                  <ArrowLeft className="h-4 w-4 stroke-[3]" />
                ) : (
                  <ArrowRight className="h-4 w-4 stroke-[3]" />
                )}
                <span>
                  {hud.upcomingTurn.severity > 0.55 ? '急' : ''}
                  {hud.upcomingTurn.direction < 0 ? '左弯' : '右弯'} · {hud.upcomingTurn.distanceM}m
                </span>
              </div>
            )}
        </div>

        {/* Top-Right: Pairing Pill & Quick Actions */}
        <div className="pointer-events-auto flex items-center gap-1.5">
          <button
            onClick={() => setShowPairing(true)}
            className={`flex items-center gap-2 rounded-xl px-3 py-2 text-xs font-bold backdrop-blur-md border shadow-lg transition cursor-pointer ${
              isPaired
                ? 'bg-slate-950/72 border-emerald-400/40 text-white hover:bg-slate-900/90'
                : 'bg-orange-500/92 border-orange-300/60 text-slate-950 hover:bg-orange-400'
            }`}
            title="打开二维码配对窗口 (P)"
          >
            <span
              className={`h-2 w-2 rounded-full ${
                isPaired ? 'bg-emerald-400 shadow-[0_0_8px_#34d399]' : 'bg-slate-950 animate-pulse'
              }`}
            />
            <QrCode className="h-3.5 w-3.5" />
            <span className="font-mono tracking-wider">{metrics.room || '----'}</span>
            {isPaired ? (
              <span className="hidden md:inline-flex items-center gap-1 border-l border-white/15 pl-2 font-mono text-[11px]">
                <Zap className="h-3 w-3 text-sky-300" />
                <span className={getLatencyColorClass(metrics.rttMs)}>
                  {metrics.rttMs !== null ? `${metrics.rttMs}ms` : '--'}
                </span>
              </span>
            ) : (
              <span className="hidden md:inline">扫码配对</span>
            )}
          </button>

          <button
            onClick={() => setShowTrackModal(true)}
            className={`flex items-center gap-1.5 rounded-xl px-2.5 py-2 text-xs font-bold backdrop-blur-md border shadow-lg transition cursor-pointer ${
              showTrackModal
                ? 'bg-orange-500/90 border-orange-300/60 text-slate-950'
                : 'bg-slate-950/68 hover:bg-slate-900/90 border-white/14 text-slate-100'
            }`}
            title="切换赛道地图与 AI 对手 (T)"
          >
            <MapIcon className="h-3.5 w-3.5 text-orange-400" />
            <span className="hidden md:inline">{track.name}</span>
          </button>

          <button
            onClick={handleCycleCamera}
            className="rounded-xl bg-slate-950/68 hover:bg-slate-900/90 backdrop-blur-md border border-white/14 p-2 text-slate-200 shadow-lg transition cursor-pointer"
            title={`切换视角 (C)：当前 ${cameraLabel(cameraMode)}`}
            aria-label="切换视角"
          >
            <Camera className="h-4 w-4" />
          </button>

          <button
            onClick={handleResetCar}
            className="rounded-xl bg-slate-950/68 hover:bg-slate-900/90 backdrop-blur-md border border-white/14 p-2 text-slate-200 shadow-lg transition cursor-pointer"
            title="车辆复位至赛道中心 (R)"
            aria-label="复位车辆"
          >
            <RotateCcw className="h-4 w-4" />
          </button>

          <button
            onClick={handleToggleMute}
            className="rounded-xl bg-slate-950/68 hover:bg-slate-900/90 backdrop-blur-md border border-white/14 p-2 text-slate-200 shadow-lg transition cursor-pointer"
            title={muted ? '取消静音 (M)' : '静音 (M)'}
            aria-label="切换声音"
          >
            {muted ? <VolumeX className="h-4 w-4 text-rose-400" /> : <Volume2 className="h-4 w-4" />}
          </button>

          <button
            onClick={() => setShowInspector((v) => !v)}
            className={`rounded-xl backdrop-blur-md border p-2 shadow-lg transition cursor-pointer ${
              showInspector
                ? 'bg-orange-500/90 border-orange-300/60 text-slate-950'
                : 'bg-slate-950/68 hover:bg-slate-900/90 border-white/14 text-slate-200'
            }`}
            title="通信协议与延迟遥测监视器 (I)"
            aria-label="打开遥测监视器"
          >
            <Activity className="h-4 w-4" />
          </button>
        </div>
      </header>

      {/* Floating toast notification */}
      {toast && (
        <div className="pointer-events-none fixed top-20 left-1/2 -translate-x-1/2 z-30">
          <div
            className={`rounded-full px-4 py-1.5 text-xs font-semibold backdrop-blur-md border shadow-xl ${
              toast.tone === 'emerald'
                ? 'bg-emerald-950/85 border-emerald-400/45 text-emerald-200'
                : toast.tone === 'amber'
                  ? 'bg-amber-950/85 border-amber-400/45 text-amber-200'
                  : 'bg-slate-950/85 border-white/18 text-slate-100'
            }`}
          >
            {toast.text}
          </div>
        </div>
      )}

      {/* 5-Red-Lights F1 Countdown Overlay */}
      {hud.phase === 'countdown' && (
        <div className="pointer-events-none fixed inset-x-0 top-1/3 -translate-y-1/2 z-20 flex flex-col items-center gap-3">
          <div className="flex items-center gap-3 rounded-2xl bg-slate-950/88 border border-white/15 px-5 py-3.5 shadow-2xl">
            {[1, 2, 3, 4, 5].map((i) => {
              const lit = hud.countdownLights >= i;
              return (
                <div
                  key={i}
                  className={`h-8 w-8 rounded-full border-2 transition-all duration-100 ${
                    lit
                      ? 'bg-red-500 border-red-200 shadow-[0_0_24px_rgba(239,68,68,0.95)] scale-105'
                      : 'bg-slate-800 border-slate-700'
                  }`}
                />
              );
            })}
          </div>
          <div className="text-xs font-bold tracking-[0.25em] uppercase text-white drop-shadow">
            准备发车 · 可轻踩油门拉高转速
          </div>
        </div>
      )}

      {/* GO! Flash */}
      {goBanner && (
        <div className="pointer-events-none fixed inset-x-0 top-1/3 -translate-y-1/2 z-20 flex justify-center">
          <div className="rounded-3xl bg-emerald-500/92 px-10 py-3 text-4xl font-black italic tracking-widest text-slate-950 shadow-[0_0_50px_rgba(16,185,129,0.75)]">
            GO!
          </div>
        </div>
      )}

      {/* Bottom Compact Motorsport Telemetry Bar (docked away from center 3D steering wheel) */}
      <footer className="pointer-events-none fixed bottom-4 inset-x-0 z-20 flex items-end justify-between px-4 gap-3">
        {/* Left subtle hotkey legend + active input badge */}
        <div className="hidden md:flex flex-col items-start gap-1.5">
          <div className="flex items-center gap-2 rounded-xl bg-slate-950/60 backdrop-blur-md border border-white/12 px-3 py-1.5 text-[11px] text-slate-300">
            <span>
              控制源：
              <strong className="text-white">
                {hud.inputSource === 'mobile'
                  ? '手机陀螺仪'
                  : hud.inputSource === 'keyboard'
                    ? '键盘'
                    : isPaired
                      ? '手机待命'
                      : '未输入'}
              </strong>
            </span>
            {hud.slipstream > 0.25 && hud.phase === 'racing' && (
              <span className="inline-flex items-center gap-1 rounded bg-sky-500/25 border border-sky-400/50 px-1.5 py-0.5 text-[10px] font-extrabold text-sky-200 animate-pulse">
                <Wind className="h-3 w-3" />
                尾流加速
              </span>
            )}
            {hud.slipRatio > 0.34 && hud.speedKmh > 45 && hud.surface === 'asphalt' && (
              <span className="inline-flex items-center gap-1 rounded bg-orange-500/25 border border-orange-400/50 px-1.5 py-0.5 text-[10px] font-extrabold text-orange-200">
                <Flame className="h-3 w-3" />
                DRIFT
              </span>
            )}
            {hud.surface !== 'asphalt' && (
              <span className="rounded bg-amber-500/25 border border-amber-400/40 px-1.5 py-0.5 text-[10px] font-bold text-amber-200">
                {hud.surface === 'curb' ? '路肩震动' : '驶离赛道'}
              </span>
            )}
          </div>
          <div className="hidden lg:flex items-center gap-2 rounded-xl bg-slate-950/52 backdrop-blur-md border border-white/10 px-3 py-1.5 text-[11px] text-slate-300/90">
            <span className="font-mono text-white/90">WASD</span> 驾驶
            <span className="text-white/25">·</span>
            <span className="font-mono text-white/90">T</span> 换图
            <span className="text-white/25">·</span>
            <span className="font-mono text-white/90">C</span> {cameraLabel(cameraMode)}
            <span className="text-white/25">·</span>
            <span className="font-mono text-white/90">R</span> 复位
            <span className="text-white/25">·</span>
            <span className="font-mono text-white/90">Shift</span> D/R
            <span className="text-white/25">·</span>
            <span className="font-mono text-white/90">I</span> 协议监视
          </div>
        </div>

        {/* Right crisp motorsport telemetry cluster (unobstructed view of 3D cockpit wheel) */}
        <div className="ml-auto flex items-center gap-3 rounded-2xl bg-slate-950/72 backdrop-blur-md border border-white/14 px-4 py-2.5 shadow-2xl">
          {/* Brake vertical gauge */}
          <div className="flex flex-col items-center gap-1">
            <div className="h-11 w-2.5 rounded-full bg-slate-800/90 overflow-hidden flex flex-col justify-end">
              <div
                className="w-full bg-gradient-to-t from-rose-600 to-rose-400 transition-[height] duration-75"
                style={{ height: `${Math.round(hud.brake * 100)}%` }}
              />
            </div>
            <span className="text-[9px] font-bold text-rose-400">BRK</span>
          </div>

          {/* Core speed / RPM / steering */}
          <div className="flex flex-col items-center min-w-[162px]">
            {/* LED RPM strip */}
            <div className="flex items-center gap-[3px] mb-1.5">
              {Array.from({ length: rpmSegments }).map((_, idx) => {
                const on = idx < activeRpmSegments;
                const color =
                  idx < 10 ? 'bg-emerald-400' : idx < 14 ? 'bg-amber-400' : 'bg-rose-500';
                return (
                  <span
                    key={idx}
                    className={`h-2 w-1.5 rounded-[2px] ${on ? color : 'bg-slate-800'}`}
                  />
                );
              })}
            </div>

            <div className="flex items-baseline gap-2.5">
              <span className="text-3xl font-black font-mono leading-none text-white tabular-nums">
                {String(hud.speedKmh).padStart(3, '0')}
              </span>
              <span className="text-[10px] font-bold text-slate-400">KM/H</span>
              <span
                className={`inline-flex h-7 w-7 items-center justify-center rounded-lg text-sm font-black ${
                  hud.gear === 'R'
                    ? 'bg-rose-600 text-white'
                    : hud.gear === 'N'
                      ? 'bg-slate-700 text-slate-200'
                      : 'bg-orange-500 text-slate-950'
                }`}
              >
                {hud.gear}
              </span>
            </div>

            {/* Steering balance bar */}
            <div className="relative mt-1.5 h-1.5 w-full rounded-full bg-slate-800/90 overflow-hidden">
              <span className="absolute left-1/2 top-0 bottom-0 w-px bg-white/35" />
              <span
                className="absolute top-0 bottom-0 bg-orange-400 rounded-full"
                style={{
                  left: hud.steer >= 0 ? '50%' : `${50 + hud.steer * 50}%`,
                  width: `${Math.abs(hud.steer) * 50}%`,
                }}
              />
            </div>
          </div>

          {/* Throttle vertical gauge */}
          <div className="flex flex-col items-center gap-1">
            <div className="h-11 w-2.5 rounded-full bg-slate-800/90 overflow-hidden flex flex-col justify-end">
              <div
                className="w-full bg-gradient-to-t from-emerald-600 to-emerald-400 transition-[height] duration-75"
                style={{ height: `${Math.round(hud.throttle * 100)}%` }}
              />
            </div>
            <span className="text-[9px] font-bold text-emerald-400">GAS</span>
          </div>
        </div>
      </footer>

      {/* Race Finish Results Modal */}
      {hud.phase === 'finished' && !showPairing && (
        <div className="fixed inset-0 z-30 flex items-center justify-center p-4 bg-slate-950/62 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-3xl bg-[#0e141e]/95 border border-white/16 shadow-2xl overflow-hidden text-slate-100">
            <div className="h-1.5 bg-gradient-to-r from-emerald-400 via-amber-400 to-orange-500" />
            <div className="p-6 text-center">
              <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-500/18 border border-amber-400/40 text-amber-400">
                <Trophy className="h-7 w-7" />
              </div>
              <h2 className="text-2xl font-black tracking-tight text-white">
                {hud.totalCars > 1
                  ? `第 ${hud.playerPos} 名完赛 · P${hud.playerPos}/${hud.totalCars}`
                  : '完赛 · CHECKERED FLAG'}
              </h2>
              <p className="text-xs text-slate-400 mt-1">
                {track.name} · {hud.totalLaps} 圈{hud.totalCars > 1 ? 'AI 竞速赛' : '计时赛'}
              </p>

              <div className="mt-4 grid grid-cols-2 gap-3 text-left">
                <div className="rounded-2xl bg-slate-900/90 border border-white/8 p-3.5">
                  <div className="text-[10px] text-slate-400 uppercase font-bold">总用时</div>
                  <div className="text-lg font-black font-mono text-white mt-0.5">
                    {formatLapTime(hud.totalRaceMs)}
                  </div>
                </div>
                <div className="rounded-2xl bg-slate-900/90 border border-emerald-400/25 p-3.5">
                  <div className="text-[10px] text-emerald-300 uppercase font-bold">最快单圈</div>
                  <div className="text-lg font-black font-mono text-emerald-400 mt-0.5">
                    {formatLapTime(hud.bestLapMs)}
                  </div>
                </div>
              </div>

              {hud.totalCars > 1 && hud.standings.length > 0 && (
                <div className="mt-3 rounded-2xl bg-slate-900/80 border border-white/8 p-3 space-y-1 text-xs">
                  <div className="text-[10px] uppercase tracking-wider text-slate-400 font-bold text-left mb-1">
                    最终名次榜
                  </div>
                  {hud.standings.map((row) => (
                    <div
                      key={row.id}
                      className={`flex items-center justify-between rounded-lg px-2 py-1 font-mono ${
                        row.isPlayer
                          ? 'bg-orange-500/22 border border-orange-400/45 text-white font-black'
                          : 'text-slate-300'
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        <span className="w-4 text-left text-amber-300 font-bold">#{row.position}</span>
                        <span
                          className="h-2.5 w-2.5 rounded-full"
                          style={{ backgroundColor: row.color }}
                        />
                        <span className="font-sans text-xs">{row.name}</span>
                      </div>
                      <span className="text-[11px] text-slate-400">
                        {row.position === 1
                          ? row.finishTimeMs
                            ? formatLapTime(row.finishTimeMs)
                            : '冠军'
                          : `+${row.gapSec.toFixed(2)}s`}
                      </span>
                    </div>
                  ))}
                </div>
              )}

              <div className="mt-3 rounded-2xl bg-slate-900/70 border border-white/8 p-3 space-y-1.5 text-xs font-mono">
                {hud.lapTimes.map((lt, idx) => (
                  <div key={idx} className="flex items-center justify-between text-slate-300">
                    <span>LAP {idx + 1}</span>
                    <span className={lt === hud.bestLapMs ? 'text-emerald-400 font-bold' : ''}>
                      {formatLapTime(lt)}
                    </span>
                  </div>
                ))}
                <div className="flex items-center justify-between text-slate-400 border-t border-white/8 pt-1.5">
                  <span>碰撞次数</span>
                  <span>{hud.collisionCount}</span>
                </div>
              </div>

              <div className="mt-5 flex gap-2">
                <button
                  onClick={handleStartRace}
                  className="flex-1 inline-flex items-center justify-center gap-2 rounded-2xl bg-orange-500 hover:bg-orange-400 px-4 py-3 text-sm font-extrabold text-slate-950 transition cursor-pointer"
                >
                  <Flag className="h-4 w-4" />
                  <span>再来一局</span>
                </button>
                <button
                  onClick={() => setShowTrackModal(true)}
                  className="inline-flex items-center justify-center gap-1.5 rounded-2xl bg-white/10 hover:bg-white/16 border border-white/12 px-3.5 py-3 text-xs font-semibold text-white transition cursor-pointer"
                >
                  <MapIcon className="h-4 w-4 text-orange-400" />
                  <span>换地图</span>
                </button>
                <button
                  onClick={() => setShowPairing(true)}
                  className="inline-flex items-center justify-center gap-1.5 rounded-2xl bg-white/10 hover:bg-white/16 border border-white/12 px-3.5 py-3 text-xs font-semibold text-white transition cursor-pointer"
                >
                  <QrCode className="h-4 w-4" />
                  <span>配对</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Quick Track & AI Opponent Selector Modal (press T or click map button) */}
      {showTrackModal && !showPairing && (
        <div className="fixed inset-0 z-40 flex items-center justify-center p-4 bg-slate-950/62 backdrop-blur-sm">
          <div className="w-full max-w-2xl rounded-3xl bg-[#0e141e]/96 border border-white/14 shadow-2xl overflow-hidden text-slate-100">
            <div className="h-1 bg-gradient-to-r from-sky-400 via-orange-400 to-fuchsia-400" />
            <div className="flex items-center justify-between px-5 py-4 border-b border-white/8">
              <div className="flex items-center gap-2.5">
                <MapIcon className="h-5 w-5 text-orange-400" />
                <div>
                  <h2 className="text-base font-black text-white">切换赛道与 AI 竞速模式</h2>
                  <p className="text-[11px] text-slate-400">
                    手机配对连接不会中断，切换后可直接发车
                  </p>
                </div>
              </div>
              <button
                onClick={() => setShowTrackModal(false)}
                className="rounded-xl p-2 text-slate-400 hover:bg-white/10 hover:text-white cursor-pointer"
                aria-label="关闭地图选择"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="p-5 space-y-4">
              <TrackSelector
                selectedTrackId={selectedTrackId}
                aiCount={aiCount}
                onSelectTrack={handleSelectTrack}
                onChangeAiCount={handleChangeAiCount}
              />
              <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-white/8">
                <button
                  onClick={() => setShowTrackModal(false)}
                  className="rounded-xl bg-white/8 hover:bg-white/14 border border-white/12 px-4 py-2.5 text-xs font-semibold text-slate-200 cursor-pointer"
                >
                  返回画面
                </button>
                <button
                  onClick={handleStartRace}
                  className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-orange-500 to-amber-500 hover:brightness-110 px-5 py-2.5 text-xs font-black text-slate-950 shadow-lg shadow-orange-500/25 cursor-pointer"
                >
                  <Flag className="h-3.5 w-3.5" />
                  <span>
                    在「{track.name}」开始
                    {aiCount > 0 ? ` ${aiCount + 1} 车竞速` : '单人计时'}
                  </span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Telemetry & Protocol Inspector (press I or click button) */}
      {showInspector && (
        <TelemetryInspector
          metrics={metrics}
          steeringConfig={steeringConfig}
          lastTelemetry={lastTelemetry}
          liveSteer={hud.steer}
          onClose={() => setShowInspector(false)}
        />
      )}

      {/* 10-Second QR Code Pairing Modal */}
      {showPairing && (
        <PairingModal
          metrics={metrics}
          serverInfo={serverInfo}
          liveSteer={hud.steer}
          liveThrottle={hud.throttle}
          liveBrake={hud.brake}
          selectedTrackId={selectedTrackId}
          aiCount={aiCount}
          canClose={hud.phase !== 'waiting'}
          onClose={() => setShowPairing(false)}
          onStartRace={handleStartRace}
          onStartKeyboard={handleStartKeyboard}
          onRegenerateRoom={handleRegenerateRoom}
          onSelectTrack={handleSelectTrack}
          onChangeAiCount={handleChangeAiCount}
        />
      )}
    </div>
  );
};

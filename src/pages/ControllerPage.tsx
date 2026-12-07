import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  Check,
  Compass,
  Crosshair,
  Maximize2,
  Minimize2,
  Play,
  RotateCcw,
  Settings,
  ShieldAlert,
  Smartphone,
  Vibrate,
  Wifi,
  WifiOff,
  X,
  Zap,
} from 'lucide-react';
import {
  DEFAULT_STEERING_CONFIG,
  clamp,
  isValidRoomCode,
  normalizeRoomCode,
  type ControlPacket,
  type SensorSource,
  type SteeringConfig,
  type SteeringCurveMode,
  type TelemetryPacket,
} from '@shared/protocol';
import { SteeringPipeline } from '@shared/steeringMath';
import { SteeringCurveChart } from '../components/SteeringCurveChart';
import { LinkClient, type LinkMetrics } from '../net/linkClient';
import { isStaticP2pMode } from '../net/runtimeMode';
import { haptics } from '../sensors/haptics';
import {
  SteeringMotionSensor,
  detectSensorAvailability,
  formatSensorLabel,
  type PreferredSensorMode,
} from '../sensors/motionSensor';
import { detectDeviceLabel, formatLapTime, getLatencyColorClass } from '../utils/format';

const CONFIG_STORAGE_KEY = 'apex_link_steering_cfg_v2';

const SENSITIVITY_PRESETS: Array<{
  id: string;
  label: string;
  desc: string;
  patch: Partial<SteeringConfig>;
}> = [
  {
    id: 'smooth',
    label: '柔和稳健',
    desc: '±44° · τ20ms',
    patch: {
      maxAngleDeg: 44,
      deadzoneDeg: 2.0,
      smoothingTauMs: 20,
      curveMode: 'center-sensitive',
      curveStrength: 1.75,
    },
  },
  {
    id: 'agile',
    label: '灵敏 (默认)',
    desc: '±32° · τ8ms',
    patch: {
      maxAngleDeg: 32,
      deadzoneDeg: 1.0,
      smoothingTauMs: 8,
      curveMode: 'center-sensitive',
      curveStrength: 2.35,
    },
  },
  {
    id: 'pro',
    label: '竞技极敏',
    desc: '±22° · τ4ms',
    patch: {
      maxAngleDeg: 22,
      deadzoneDeg: 0.5,
      smoothingTauMs: 4,
      curveMode: 'center-sensitive',
      curveStrength: 2.85,
    },
  },
];

function loadSavedConfig(): SteeringConfig {
  try {
    const raw = localStorage.getItem(CONFIG_STORAGE_KEY);
    if (!raw) return DEFAULT_STEERING_CONFIG;
    return { ...DEFAULT_STEERING_CONFIG, ...(JSON.parse(raw) as Partial<SteeringConfig>) };
  } catch {
    return DEFAULT_STEERING_CONFIG;
  }
}

const INITIAL_METRICS: LinkMetrics = {
  status: 'waiting',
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

interface WakeLockSentinelLike {
  release(): Promise<void>;
}

export const ControllerPage: React.FC = () => {
  const urlParams = useMemo(() => new URLSearchParams(window.location.search), []);
  const initialRoom = useMemo(
    () => normalizeRoomCode(urlParams.get('room') || ''),
    [urlParams]
  );
  const startInSim = urlParams.get('sim') === '1';
  const urlPlayerSlot: 1 | 2 | undefined =
    urlParams.get('player') === '1' ? 1 : urlParams.get('player') === '2' ? 2 : undefined;
  const avail = useMemo(() => detectSensorAvailability(), []);

  const [roomInput, setRoomInput] = useState(initialRoom);
  const [activeRoom, setActiveRoom] = useState(isValidRoomCode(initialRoom) ? initialRoom : '');
  const [activated, setActivated] = useState(false);
  const [sensorSource, setSensorSource] = useState<SensorSource>('none');
  const [preferredSensor, setPreferredSensor] = useState<PreferredSensorMode>(
    startInSim ? 'touch-sim' : 'auto'
  );
  const [sensorNotice, setSensorNotice] = useState<string | null>(null);
  const [config, setConfig] = useState<SteeringConfig>(loadSavedConfig);
  const [showTuning, setShowTuning] = useState(false);
  const [hapticsOn, setHapticsOn] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isPortrait, setIsPortrait] = useState(
    () => window.innerHeight > window.innerWidth && window.innerWidth < 900
  );
  const [gearMode, setGearMode] = useState<'D' | 'R'>('D');
  const [calibratedPulse, setCalibratedPulse] = useState(false);
  const [edgeFlash, setEdgeFlash] = useState<'none' | 'collision' | 'curb' | 'lap'>('none');

  const [metrics, setMetrics] = useState<LinkMetrics>(INITIAL_METRICS);
  const [telemetry, setTelemetry] = useState<TelemetryPacket>({
    speed: 0,
    gear: 'N',
    rpm: 1150,
    maxRpm: 7800,
    lap: 1,
    totalLaps: 3,
    lapMs: 0,
    phase: 'waiting',
  });

  // High-frequency mutable display state mirrored at ~30Hz for crisp wheel UI
  const [uiSteer, setUiSteer] = useState(0);
  const [uiRawDeg, setUiRawDeg] = useState(0);
  const [uiFiltDeg, setUiFiltDeg] = useState(0);
  const [uiThrottle, setUiThrottle] = useState(0);
  const [uiBrake, setUiBrake] = useState(0);
  const [uiLastBytes, setUiLastBytes] = useState(0);

  const linkRef = useRef<LinkClient | null>(null);
  const sensorRef = useRef<SteeringMotionSensor | null>(null);
  const pipelineRef = useRef<SteeringPipeline>(new SteeringPipeline(config));
  const wakeLockRef = useRef<WakeLockSentinelLike | null>(null);

  const steerRef = useRef(0);
  const throttleRef = useRef(0);
  const brakeRef = useRef(0);
  const gearModeRef = useRef<'D' | 'R'>('D');
  const configRef = useRef<SteeringConfig>(config);
  const wheelDragRef = useRef<{ active: boolean; pointerId: number | null; startX: number; baseDeg: number }>({
    active: false,
    pointerId: null,
    startX: 0,
    baseDeg: 0,
  });
  const brakePointerRef = useRef<number | null>(null);
  const throttlePointerRef = useRef<number | null>(null);
  const simKeysRef = useRef<Set<string>>(new Set());
  const simSliderActiveRef = useRef(false);

  useEffect(() => {
    configRef.current = config;
    pipelineRef.current.setConfig(config);
    try {
      localStorage.setItem(CONFIG_STORAGE_KEY, JSON.stringify(config));
    } catch {
      // ignore storage quota errors
    }
    linkRef.current?.sendSteeringConfig(config);
  }, [config]);

  useEffect(() => {
    gearModeRef.current = gearMode;
  }, [gearMode]);

  useEffect(() => {
    haptics.setEnabled(hapticsOn);
  }, [hapticsOn]);

  // Monitor orientation & fullscreen status (auto-recalibrate zero when flipping portrait <-> landscape)
  const prevPortraitRef = useRef(isPortrait);
  useEffect(() => {
    const onResize = () => {
      const nextPortrait = window.innerHeight > window.innerWidth && window.innerWidth < 900;
      if (nextPortrait !== prevPortraitRef.current) {
        prevPortraitRef.current = nextPortrait;
        if (sensorRef.current && sensorRef.current.getActiveSource() !== 'touch-sim') {
          window.setTimeout(() => {
            sensorRef.current?.calibrateCenter();
            pipelineRef.current.resetFilter();
          }, 260);
        }
      }
      setIsPortrait(nextPortrait);
    };
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    window.addEventListener('resize', onResize);
    document.addEventListener('fullscreenchange', onFsChange);
    return () => {
      window.removeEventListener('resize', onResize);
      document.removeEventListener('fullscreenchange', onFsChange);
    };
  }, []);

  // Initialize motion sensor wrapper
  useEffect(() => {
    const sensor = new SteeringMotionSensor((nextSrc, notice) => {
      setSensorSource(nextSrc);
      if (notice !== null) setSensorNotice(notice);
      linkRef.current?.sendSensorMeta({
        deviceLabel: detectDeviceLabel(),
        sensorSource: nextSrc,
        isSimulator: nextSrc === 'touch-sim',
        calibrated: sensor.isCalibrated(),
      });
    });
    sensorRef.current = sensor;
    return () => {
      sensor.stop();
      sensorRef.current = null;
    };
  }, []);

  // Connect WebSocket / WebRTC client when activeRoom is valid
  useEffect(() => {
    if (!activeRoom) return;
    const deviceLabel = startInSim ? `${detectDeviceLabel()} (模拟)` : detectDeviceLabel();

    const client = new LinkClient({
      role: 'controller',
      roomCode: activeRoom,
      deviceLabel,
      enableWebRtcUpgrade: true,
      preferLocalSim: startInSim,
      callbacks: {
        onMetrics: (m) => setMetrics(m),
        onPeerPaired: () => {
          client.sendSteeringConfig(configRef.current);
          const src = sensorRef.current?.getActiveSource() ?? 'none';
          client.sendSensorMeta({
            deviceLabel,
            sensorSource: src,
            isSimulator: src === 'touch-sim',
            calibrated: sensorRef.current?.isCalibrated() ?? false,
          });
        },
        onTelemetry: (pkt) => {
          setTelemetry(pkt);
          if (pkt.event) {
            haptics.triggerEvent(pkt.event, pkt.intensity ?? 0.7);
            if (pkt.event === 'collision' || pkt.event === 'penalty' || pkt.event === 'rollback') {
              setEdgeFlash('collision');
              window.setTimeout(() => setEdgeFlash('none'), 220);
            } else if (pkt.event === 'curb' || pkt.event === 'abs') {
              setEdgeFlash('curb');
              window.setTimeout(() => setEdgeFlash('none'), 110);
            } else if (pkt.event === 'lap' || pkt.event === 'finish' || pkt.event === 'pass') {
              setEdgeFlash('lap');
              window.setTimeout(() => setEdgeFlash('none'), 350);
            }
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
  }, [activeRoom, startInSim]);

  // Safety wake lock + stuck-pedal prevention on app background / phone call
  const requestWakeLock = useCallback(async () => {
    const nav = navigator as unknown as {
      wakeLock?: { request(type: 'screen'): Promise<WakeLockSentinelLike> };
    };
    if (!nav.wakeLock) return;
    try {
      wakeLockRef.current = await nav.wakeLock.request('screen');
    } catch {
      // Unsupported or rejected — safe to ignore
    }
  }, []);

  const releaseAllPedalsSafely = useCallback(() => {
    throttleRef.current = 0;
    brakeRef.current = 0;
    brakePointerRef.current = null;
    throttlePointerRef.current = null;
    setUiThrottle(0);
    setUiBrake(0);
    linkRef.current?.sendControl({
      steer: 0,
      throttle: 0,
      brake: 0,
      t: Date.now(),
    });
  }, []);

  useEffect(() => {
    const onVisibility = () => {
      if (document.hidden) {
        releaseAllPedalsSafely();
      } else if (activated) {
        void requestWakeLock();
      }
    };
    window.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', releaseAllPedalsSafely);
    window.addEventListener('blur', releaseAllPedalsSafely);
    return () => {
      window.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', releaseAllPedalsSafely);
      window.removeEventListener('blur', releaseAllPedalsSafely);
      void wakeLockRef.current?.release().catch(() => {});
    };
  }, [activated, releaseAllPedalsSafely, requestWakeLock]);

  const handleToggleFullscreen = useCallback(async () => {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else {
        await document.documentElement.requestFullscreen();
        const orientation = screen.orientation as unknown as {
          lock?: (mode: string) => Promise<void>;
        };
        await orientation?.lock?.('landscape').catch(() => {});
      }
    } catch {
      // iOS Safari does not support Fullscreen/Orientation Lock APIs on non-video elements
    }
  }, []);

  const handleActivate = useCallback(
    async (forceSim: boolean) => {
      haptics.unlockAudio();
      haptics.tap();
      const sensor = sensorRef.current;
      if (!sensor) return;

      if (forceSim) {
        setPreferredSensor('touch-sim');
        sensor.setPreferredMode('touch-sim');
      }
      await sensor.startWithUserGesture(forceSim);
      sensor.calibrateCenter();
      pipelineRef.current.resetFilter();
      setActivated(true);
      void requestWakeLock();

      // On real mobile devices, gently try locking landscape when entering wheel
      if (!forceSim && avail.isLikelyMobile) {
        const orientation = screen.orientation as unknown as {
          lock?: (mode: string) => Promise<void>;
        };
        void orientation?.lock?.('landscape').catch(() => {});
      }
    },
    [avail.isLikelyMobile, requestWakeLock]
  );

  // Auto-activate immediately when launched with ?sim=1 from host's "打开模拟手机端"
  useEffect(() => {
    if (startInSim && activeRoom && !activated) {
      void handleActivate(true);
    }
  }, [startInSim, activeRoom, activated, handleActivate]);

  const handleCalibrate = useCallback(() => {
    haptics.unlockAudio();
    sensorRef.current?.calibrateCenter();
    pipelineRef.current.resetFilter();
    setUiRawDeg(0);
    setUiFiltDeg(0);
    setUiSteer(0);
    haptics.calibrateConfirm();
    setCalibratedPulse(true);
    window.setTimeout(() => setCalibratedPulse(false), 700);

    linkRef.current?.sendSensorMeta({
      deviceLabel: detectDeviceLabel(),
      sensorSource: sensorRef.current?.getActiveSource() ?? 'none',
      isSimulator: sensorRef.current?.getActiveSource() === 'touch-sim',
      calibrated: true,
      rawAngleDeg: 0,
      filteredAngleDeg: 0,
    });
  }, []);

  const sendSparseAction = useCallback((action: ControlPacket['action']) => {
    haptics.unlockAudio();
    haptics.tap();
    linkRef.current?.sendControl({
      steer: 0,
      throttle: throttleRef.current,
      brake: brakeRef.current,
      t: Date.now(),
      gearMode: gearModeRef.current,
      action,
    });
  }, []);

  const handleAnswerRemoteQuiz = useCallback((idx: number) => {
    haptics.unlockAudio();
    haptics.tap();
    linkRef.current?.sendControl({
      steer: 0,
      throttle: 0,
      brake: 0,
      t: Date.now(),
      quizAnswer: idx,
    });
  }, []);

  const handleToggleGearMode = useCallback(() => {
    haptics.unlockAudio();
    haptics.tap();
    const next: 'D' | 'R' = gearModeRef.current === 'D' ? 'R' : 'D';
    gearModeRef.current = next;
    setGearMode(next);
    linkRef.current?.sendControl({
      steer: uiSteer,
      throttle: throttleRef.current,
      brake: brakeRef.current,
      t: Date.now(),
      gearMode: next,
    });
  }, [uiSteer]);

  // Desktop simulator keyboard helper (when using simulator popup on laptop)
  useEffect(() => {
    if (!activated || sensorSource !== 'touch-sim') return;
    const onDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement) return;
      simKeysRef.current.add(e.code);
      if (e.code === 'KeyW' || e.code === 'ArrowUp') {
        throttleRef.current = 1;
        setUiThrottle(1);
      }
      if (e.code === 'KeyS' || e.code === 'ArrowDown' || e.code === 'Space') {
        brakeRef.current = 1;
        setUiBrake(1);
      }
    };
    const onUp = (e: KeyboardEvent) => {
      simKeysRef.current.delete(e.code);
      if (e.code === 'KeyW' || e.code === 'ArrowUp') {
        throttleRef.current = 0;
        setUiThrottle(0);
      }
      if (e.code === 'KeyS' || e.code === 'ArrowDown' || e.code === 'Space') {
        brakeRef.current = 0;
        setUiBrake(0);
      }
    };
    window.addEventListener('keydown', onDown);
    window.addEventListener('keyup', onUp);
    return () => {
      window.removeEventListener('keydown', onDown);
      window.removeEventListener('keyup', onUp);
    };
  }, [activated, sensorSource]);

  // Fixed-rate 60Hz / 30Hz control packet transmission loop (< 100 bytes JSON)
  useEffect(() => {
    if (!activated || !activeRoom) return;
    let rafId = 0;
    let lastSendMs = 0;
    let lastUiMs = 0;
    let lastMetaMs = 0;
    let lastTickMs = performance.now();

    const loop = (nowMs: number) => {
      rafId = window.requestAnimationFrame(loop);
      const dtSec = clamp((nowMs - lastTickMs) / 1000, 0.001, 0.08);
      lastTickMs = nowMs;

      const sensor = sensorRef.current;
      if (!sensor) return;

      // Simulator spring-return & keyboard steer
      if (sensor.getActiveSource() === 'touch-sim') {
        const ks = simKeysRef.current;
        const kLeft = ks.has('KeyA') || ks.has('ArrowLeft');
        const kRight = ks.has('KeyD') || ks.has('ArrowRight');
        if (kLeft || kRight) {
          const target = (kRight ? 1 : -1) * configRef.current.maxAngleDeg;
          const next = sensor.getRawAngleDeg() + (target - sensor.getRawAngleDeg()) * (1 - Math.exp(-dtSec * 10));
          sensor.setTouchAngleDeg(next);
        } else if (!wheelDragRef.current.active && !simSliderActiveRef.current) {
          const cur = sensor.getRawAngleDeg();
          const decayed = cur * Math.exp(-dtSec * 9.5);
          sensor.setTouchAngleDeg(Math.abs(decayed) < 0.25 ? 0 : decayed);
        }
      }

      const rawDeg = sensor.getRawAngleDeg();
      const sample = pipelineRef.current.process(rawDeg, nowMs);
      steerRef.current = sample.steer;

      const intervalMs = configRef.current.sendRateHz === 30 ? 32.5 : 15.8;
      if (nowMs - lastSendMs >= intervalMs) {
        lastSendMs = nowMs;
        const pkt: ControlPacket = {
          steer: sample.steer,
          throttle: throttleRef.current,
          brake: brakeRef.current,
          t: Date.now(),
        };
        const sent = linkRef.current?.sendControl(pkt);
        if (sent) setUiLastBytes(sent.bytes);
      }

      if (nowMs - lastUiMs >= 32) {
        lastUiMs = nowMs;
        setUiSteer(sample.steer);
        setUiRawDeg(sample.rawAngleDeg);
        setUiFiltDeg(sample.filteredAngleDeg);
      }

      // Low-rate sensor diagnostic meta to keep Host Telemetry Inspector synced (~5Hz)
      if (nowMs - lastMetaMs >= 220) {
        lastMetaMs = nowMs;
        linkRef.current?.sendSensorMeta({
          deviceLabel: startInSim ? `${detectDeviceLabel()} (模拟)` : detectDeviceLabel(),
          sensorSource: sensor.getActiveSource(),
          isSimulator: sensor.getActiveSource() === 'touch-sim',
          calibrated: sensor.isCalibrated(),
          rawAngleDeg: sample.rawAngleDeg,
          filteredAngleDeg: sample.filteredAngleDeg,
        });
      }
    };

    rafId = window.requestAnimationFrame(loop);
    return () => window.cancelAnimationFrame(rafId);
  }, [activated, activeRoom, startInSim]);

  // Immediate pedal edge packet flush (eliminates up to 16~33ms waiting for next rAF tick)
  const flushControlNow = () => {
    const sent = linkRef.current?.sendControl({
      steer: steerRef.current,
      throttle: throttleRef.current,
      brake: brakeRef.current,
      t: Date.now(),
    });
    if (sent) setUiLastBytes(sent.bytes);
  };

  // Multi-touch ergonomic pedal pointer helpers (snappy analog vertical slide OR instant 1.0 digital)
  const computePedalValue = (el: HTMLElement, clientY: number): number => {
    if (!configRef.current.analogPedals) return 1.0;
    const rect = el.getBoundingClientRect();
    // Bottom edge = 0.35 brisk feather, upper 50% = full 1.0 for effortless crisp thumb tapping!
    const fromBottom = 1 - (clientY - rect.top) / Math.max(1, rect.height);
    const scaled = clamp((fromBottom - 0.02) / 0.48, 0.35, 1.0);
    return Math.round(scaled * 100) / 100;
  };

  const onBrakeDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    haptics.unlockAudio();
    if (brakePointerRef.current !== null && brakePointerRef.current !== e.pointerId) return;
    brakePointerRef.current = e.pointerId;
    e.currentTarget.setPointerCapture(e.pointerId);
    const val = computePedalValue(e.currentTarget, e.clientY);
    brakeRef.current = val;
    setUiBrake(val);
    flushControlNow();
    haptics.tap();
  };

  const onBrakeMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (brakePointerRef.current !== e.pointerId) return;
    e.preventDefault();
    const val = computePedalValue(e.currentTarget, e.clientY);
    brakeRef.current = val;
    setUiBrake(val);
  };

  const onBrakeUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (brakePointerRef.current !== e.pointerId) return;
    brakePointerRef.current = null;
    brakeRef.current = 0;
    setUiBrake(0);
    flushControlNow();
  };

  const onThrottleDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    haptics.unlockAudio();
    if (throttlePointerRef.current !== null && throttlePointerRef.current !== e.pointerId) return;
    throttlePointerRef.current = e.pointerId;
    e.currentTarget.setPointerCapture(e.pointerId);
    const val = computePedalValue(e.currentTarget, e.clientY);
    throttleRef.current = val;
    setUiThrottle(val);
    flushControlNow();
    haptics.tap();
  };

  const onThrottleMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (throttlePointerRef.current !== e.pointerId) return;
    e.preventDefault();
    const val = computePedalValue(e.currentTarget, e.clientY);
    throttleRef.current = val;
    setUiThrottle(val);
  };

  const onThrottleUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (throttlePointerRef.current !== e.pointerId) return;
    throttlePointerRef.current = null;
    throttleRef.current = 0;
    setUiThrottle(0);
    flushControlNow();
  };

  // Virtual wheel drag handlers (for touch-sim mode — brisk 70px full lock)
  const onWheelDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (sensorSource !== 'touch-sim') return;
    e.preventDefault();
    wheelDragRef.current = {
      active: true,
      pointerId: e.pointerId,
      startX: e.clientX,
      baseDeg: sensorRef.current?.getRawAngleDeg() ?? 0,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const onWheelMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = wheelDragRef.current;
    if (!d.active || d.pointerId !== e.pointerId) return;
    e.preventDefault();
    const dx = e.clientX - d.startX;
    const maxA = configRef.current.maxAngleDeg;
    const deg = clamp(d.baseDeg + (dx / 70) * maxA, -maxA * 1.15, maxA * 1.15);
    sensorRef.current?.setTouchAngleDeg(deg);
  };

  const onWheelUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (wheelDragRef.current.pointerId !== e.pointerId) return;
    wheelDragRef.current.active = false;
    wheelDragRef.current.pointerId = null;
  };

  const handleSubmitRoom = (e: React.FormEvent) => {
    e.preventDefault();
    const norm = normalizeRoomCode(roomInput);
    setRoomInput(norm);
    if (!isValidRoomCode(norm)) return;
    setActiveRoom(norm);
    const modeParam = isStaticP2pMode() ? 'mode=controller&' : '';
    const nextUrl = `${window.location.pathname}?${modeParam}room=${norm}${startInSim ? '&sim=1' : ''}`;
    window.history.replaceState({}, '', nextUrl);
  };

  const handleChangeSensorPref = (mode: PreferredSensorMode) => {
    setPreferredSensor(mode);
    sensorRef.current?.setPreferredMode(mode);
    if (mode !== 'touch-sim') {
      setSensorNotice(null);
    }
  };

  // =========================================================================
  // GATE 1: Manual 4-Char Room Code Entry (if opened without ?room=)
  // =========================================================================
  if (!activeRoom) {
    return (
      <div className="min-h-dvh w-screen bg-[#0c1118] text-slate-100 flex items-center justify-center p-5">
        <form
          onSubmit={handleSubmitRoom}
          className="w-full max-w-sm rounded-3xl bg-[#121924] border border-white/12 p-6 shadow-2xl space-y-5"
        >
          <div className="flex items-center gap-3">
            <div className="h-11 w-11 rounded-2xl bg-orange-500/18 border border-orange-400/35 flex items-center justify-center text-orange-400">
              <Smartphone className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-lg font-black text-white">APEX LINK 方向盘</h1>
              <p className="text-xs text-slate-400">输入主机屏幕上的 4 位房间码</p>
            </div>
          </div>

          <div>
            <input
              type="text"
              inputMode="text"
              autoCapitalize="characters"
              autoComplete="off"
              maxLength={4}
              value={roomInput}
              onChange={(e) => setRoomInput(normalizeRoomCode(e.target.value))}
              placeholder="例如 K7M2"
              className="w-full rounded-2xl bg-slate-950 border border-white/15 focus:border-orange-400 focus:outline-none py-4 text-center text-3xl font-black font-mono tracking-[0.42em] text-white placeholder:text-slate-600 placeholder:tracking-normal placeholder:text-base"
            />
          </div>

          <button
            type="submit"
            disabled={!isValidRoomCode(roomInput)}
            className="w-full rounded-2xl bg-orange-500 hover:bg-orange-400 disabled:bg-slate-700 disabled:text-slate-400 py-3.5 text-sm font-extrabold text-slate-950 transition cursor-pointer"
          >
            连接显示端主机
          </button>

          <p className="text-[11px] text-slate-400 text-center leading-relaxed">
            推荐直接使用手机相机扫描主机屏幕上的二维码，10 秒自动配对。
          </p>
        </form>
      </div>
    );
  }

  // =========================================================================
  // GATE 2: One-Tap iOS 13+ Gyroscope Permission & Pairing Onboarding
  // =========================================================================
  if (!activated) {
    const isPaired = metrics.status === 'paired';
    return (
      <div className="min-h-dvh w-screen bg-[#0c1118] text-slate-100 flex items-center justify-center p-5">
        <div className="w-full max-w-md rounded-3xl bg-[#121924] border border-white/12 overflow-hidden shadow-2xl">
          <div className="h-1 bg-gradient-to-r from-orange-500 via-amber-400 to-emerald-400" />
          <div className="p-6 space-y-5 text-center">
            <div className="inline-flex items-center gap-2 rounded-full bg-slate-950/90 border border-white/12 px-3.5 py-1.5 text-xs font-mono">
              <span
                className={`h-2 w-2 rounded-full ${
                  isPaired
                    ? 'bg-emerald-400 shadow-[0_0_8px_#34d399]'
                    : metrics.status === 'error'
                      ? 'bg-rose-500'
                      : 'bg-amber-400 animate-pulse'
                }`}
              />
              <span className="text-slate-300">房间</span>
              <strong className="text-white tracking-widest">{activeRoom}</strong>
              {(telemetry.playerSlot ?? urlPlayerSlot) && (
                <span
                  className={`rounded px-1.5 py-0.5 text-[10px] font-black text-slate-950 ${
                    (telemetry.playerSlot ?? urlPlayerSlot) === 2 ? 'bg-cyan-400' : 'bg-orange-400'
                  }`}
                >
                  P{telemetry.playerSlot ?? urlPlayerSlot}{' '}
                  {(telemetry.playerSlot ?? urlPlayerSlot) === 2 ? '极光青' : '烈焰橙'}
                </span>
              )}
              <span className="text-slate-500">·</span>
              <span className={isPaired ? 'text-emerald-300' : 'text-amber-300'}>
                {isPaired
                  ? `已连主机${metrics.rttMs ? ` (${metrics.rttMs}ms)` : ''}`
                  : metrics.status === 'error'
                    ? '房间未找到'
                    : '连接中…'}
              </span>
            </div>

            {metrics.errorMessage && (
              <div className="rounded-xl bg-rose-500/15 border border-rose-400/35 px-3.5 py-2.5 text-xs text-rose-200 flex items-center justify-between gap-2">
                <span>{metrics.errorMessage}</span>
                <button
                  onClick={() => {
                    setActiveRoom('');
                    setRoomInput('');
                  }}
                  className="shrink-0 underline font-semibold"
                >
                  重输
                </button>
              </div>
            )}

            <div className="py-1">
              <div className="mx-auto mb-3 h-16 w-16 rounded-2xl bg-orange-500/16 border border-orange-400/35 flex items-center justify-center text-orange-400">
                <Compass className="h-8 w-8" />
              </div>
              <h1 className="text-xl font-black text-white">双手横屏握持手机</h1>
              <p className="text-xs text-slate-400 mt-1.5 leading-relaxed">
                像真实方向盘一样左右旋转手机控制转向，左手拇指刹车、右手拇指油门。
                {avail.requiresIosPermission
                  ? ' 点击下方按钮将弹出 iOS 动作与方向授权框，请选择「允许」。'
                  : ''}
              </p>
            </div>

            {!avail.isSecureContext && (
              <div className="rounded-xl bg-amber-500/12 border border-amber-400/30 p-3 text-left text-[11px] text-amber-200 flex items-start gap-2">
                <ShieldAlert className="h-4 w-4 text-amber-400 shrink-0 mt-0.5" />
                <span>
                  当前页面为非 HTTPS 地址，浏览器不允许访问陀螺仪传感器。将自动使用<strong>触控方向盘</strong>；如需真机陀螺仪请使用 <code className="font-mono bg-black/40 px-1 rounded">npm run start:https</code> 启动主机。
                </span>
              </div>
            )}

            <div className="space-y-2.5">
              <button
                onClick={() => void handleActivate(false)}
                className="w-full rounded-2xl bg-gradient-to-r from-orange-500 to-amber-500 hover:brightness-110 py-4 text-base font-black text-slate-950 shadow-lg shadow-orange-500/25 transition cursor-pointer active:scale-[0.99]"
              >
                {avail.isSecureContext ? '启用陀螺仪并进入方向盘' : '进入方向盘 (触控模式)'}
              </button>

              <button
                onClick={() => void handleActivate(true)}
                className="w-full rounded-xl bg-white/7 hover:bg-white/12 border border-white/10 py-2.5 text-xs font-semibold text-slate-300 transition cursor-pointer"
              >
                仅使用触控/滑块模拟方向盘
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // =========================================================================
  // ACTIVE MOBILE STEERING WHEEL COCKPIT
  // =========================================================================
  const isPaired = metrics.status === 'paired';
  const wheelVisualDeg = uiSteer * 102;
  const rpmRatio = clamp(
    ((telemetry.rpm ?? 1150) - 900) / ((telemetry.maxRpm ?? 7800) - 900),
    0,
    1
  );
  const rpmDots = 15;
  const litRpmDots = Math.round(rpmRatio * rpmDots);

  const edgeShadow =
    edgeFlash === 'collision'
      ? 'inset 0 0 85px 24px rgba(239,68,68,0.85)'
      : edgeFlash === 'curb'
        ? 'inset 0 0 42px 10px rgba(245,158,11,0.45)'
        : edgeFlash === 'lap'
          ? 'inset 0 0 65px 16px rgba(16,185,129,0.55)'
          : 'none';

  return (
    <div
      className="relative h-dvh w-screen overflow-hidden bg-[#0b1017] text-slate-100 flex flex-col select-none"
      style={{
        touchAction: 'none',
        overscrollBehavior: 'none',
        paddingLeft: 'env(safe-area-inset-left)',
        paddingRight: 'env(safe-area-inset-right)',
        paddingTop: 'env(safe-area-inset-top)',
        paddingBottom: 'env(safe-area-inset-bottom)',
      }}
    >
      {/* Subtle carbon grid texture */}
      <div
        className="pointer-events-none absolute inset-0 opacity-[0.07]"
        style={{
          backgroundImage:
            'radial-gradient(circle at 1px 1px, rgba(255,255,255,0.6) 1px, transparent 0)',
          backgroundSize: '18px 18px',
        }}
      />

      {/* Event edge flash (visual haptic cue for iOS Safari too!) */}
      <div
        className="pointer-events-none fixed inset-0 z-30 transition-shadow duration-150"
        style={{ boxShadow: edgeShadow }}
      />

      {/* Top Compact Status & Utility Strip */}
      <header className="relative z-10 flex items-center justify-between px-3 py-1.5 border-b border-white/8 bg-slate-950/75 backdrop-blur-md shrink-0 gap-2">
        <div className="flex items-center gap-2 min-w-0">
          {(telemetry.playerSlot ?? urlPlayerSlot) && (
            <span
              className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-black text-slate-950 shadow ${
                (telemetry.playerSlot ?? urlPlayerSlot) === 2 ? 'bg-cyan-400' : 'bg-orange-400'
              }`}
            >
              P{telemetry.playerSlot ?? urlPlayerSlot}
              <span className="hidden xs:inline text-[10px]">
                {(telemetry.playerSlot ?? urlPlayerSlot) === 2 ? '极光青' : '烈焰橙'}
              </span>
            </span>
          )}
          <span
            className={`inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-[11px] font-bold border ${
              isPaired
                ? 'bg-emerald-500/12 border-emerald-400/35 text-emerald-300'
                : 'bg-amber-500/12 border-amber-400/35 text-amber-300'
            }`}
          >
            {isPaired ? <Wifi className="h-3 w-3" /> : <WifiOff className="h-3 w-3 animate-pulse" />}
            <span className="font-mono tracking-wider">{activeRoom}</span>
          </span>

          <span className="hidden xs:inline-flex items-center gap-1 rounded-lg bg-white/6 px-2 py-1 text-[10px] font-mono text-sky-300">
            <Zap className="h-3 w-3" />
            {metrics.transport === 'webrtc-udp'
              ? 'UDP'
              : metrics.transport === 'local-sim'
                ? 'SIM'
                : 'WS'}
          </span>

          <span className={`text-[11px] font-mono font-bold ${getLatencyColorClass(metrics.rttMs)}`}>
            {metrics.rttMs !== null ? `${metrics.rttMs}ms` : '--ms'}
          </span>

          <span className="hidden sm:inline text-[10px] font-mono text-slate-400">
            {metrics.packetsPerSec}Hz · {uiLastBytes || metrics.avgPacketBytes || 0}B
          </span>

          <span className="hidden md:inline truncate rounded-md bg-white/6 px-2 py-0.5 text-[10px] text-slate-300">
            {formatSensorLabel(sensorSource)}
          </span>
        </div>

        {/* Lap / Exam Score / Slope / G-Force mini readout */}
        <div className="hidden sm:flex items-center gap-2 text-[11px] font-mono text-slate-300 min-w-0">
          {telemetry.examScore !== undefined ? (
            <>
              <span
                className={`rounded-md px-1.5 py-0.5 text-[10px] font-black border ${
                  telemetry.examScore >= 90
                    ? 'bg-emerald-500/20 border-emerald-400/40 text-emerald-300'
                    : telemetry.examScore >= 80
                      ? 'bg-amber-500/20 border-amber-400/40 text-amber-300'
                      : 'bg-rose-500/20 border-rose-400/40 text-rose-300'
                }`}
              >
                {telemetry.examScore}分
              </span>
              {telemetry.examHint && (
                <span className="hidden lg:inline font-sans text-[10px] text-cyan-200 truncate max-w-[200px]">
                  {telemetry.examHint}
                </span>
              )}
            </>
          ) : (
            <>
              {telemetry.totalCars && telemetry.totalCars > 1 && telemetry.pos && (
                <span className="rounded-md bg-orange-500/20 border border-orange-400/40 px-1.5 py-0.5 text-[10px] font-black text-orange-300">
                  P{telemetry.pos}/{telemetry.totalCars}
                </span>
              )}
              <span>
                L{telemetry.lap ?? 1}/{telemetry.totalLaps ?? 3}
              </span>
              <span className="text-amber-300 font-bold">{formatLapTime(telemetry.lapMs)}</span>
            </>
          )}
          {telemetry.slopePct !== undefined && Math.abs(telemetry.slopePct) >= 2 && (
            <span
              className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                telemetry.slopePct > 0
                  ? 'bg-amber-500/18 text-amber-300'
                  : 'bg-cyan-500/18 text-cyan-300'
              }`}
            >
              {telemetry.slopePct > 0 ? '↗' : '↘'}
              {telemetry.slopePct > 0 ? '+' : ''}
              {telemetry.slopePct.toFixed(1)}%
            </span>
          )}
          {telemetry.gLat !== undefined && telemetry.gLong !== undefined && (
            <span className="hidden md:inline text-[10px] text-slate-400 tabular-nums">
              {Math.hypot(telemetry.gLat, telemetry.gLong).toFixed(1)}G
            </span>
          )}
        </div>

        {/* Utility buttons */}
        <div className="flex items-center gap-1">
          <button
            onClick={() => sendSparseAction('reset')}
            className="rounded-lg bg-white/8 active:bg-white/20 p-1.5 text-slate-200 cursor-pointer"
            title="复位赛车"
            aria-label="复位赛车"
          >
            <RotateCcw className="h-4 w-4" />
          </button>
          <button
            onClick={() => sendSparseAction('camera')}
            className="rounded-lg bg-white/8 active:bg-white/20 p-1.5 text-slate-200 cursor-pointer"
            title="切换主机视角"
            aria-label="切换视角"
          >
            <Camera className="h-4 w-4" />
          </button>
          <button
            onClick={() => setHapticsOn((v) => !v)}
            className={`rounded-lg p-1.5 cursor-pointer ${
              hapticsOn ? 'bg-white/8 text-emerald-300' : 'bg-white/5 text-slate-500'
            }`}
            title={hapticsOn ? '震动反馈已开启' : '震动反馈已关闭'}
            aria-label="震动开关"
          >
            <Vibrate className="h-4 w-4" />
          </button>
          <button
            onClick={() => void handleToggleFullscreen()}
            className="rounded-lg bg-white/8 active:bg-white/20 p-1.5 text-slate-200 cursor-pointer"
            title="全屏横屏"
            aria-label="全屏"
          >
            {isFullscreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
          </button>
          <button
            onClick={() => setShowTuning(true)}
            className="rounded-lg bg-orange-500/20 border border-orange-400/40 active:bg-orange-500/35 px-2 py-1.5 text-orange-300 flex items-center gap-1 text-[11px] font-bold cursor-pointer"
            aria-label="手感调校"
          >
            <Settings className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">调校</span>
          </button>
        </div>
      </header>

      {/* Non-blocking notice bar (e.g. simulator fallback / portrait hint) */}
      {(sensorNotice || isPortrait) && (
        <div className="relative z-10 flex items-center justify-between gap-2 bg-amber-500/12 border-b border-amber-400/25 px-3 py-1 text-[10px] text-amber-200 shrink-0">
          <span className="truncate">
            {isPortrait
              ? '提示：横屏握持手机手感更像真实方向盘（可点右上角全屏锁定横屏）'
              : sensorNotice}
          </span>
          {sensorNotice && (
            <button
              onClick={() => setSensorNotice(null)}
              className="shrink-0 text-amber-300 hover:text-white"
              aria-label="关闭提示"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      )}

      {/* Main 3-Zone Ergonomic Steering Cockpit */}
      <main
        className={`relative z-10 flex-1 min-h-0 p-2.5 gap-2.5 ${
          isPortrait ? 'grid grid-cols-2 grid-rows-[1fr_190px]' : 'grid grid-cols-[minmax(108px,26%)_1fr_minmax(108px,26%)]'
        }`}
      >
        {/* LEFT PEDAL: BRAKE / 刹车 */}
        <div
          onPointerDown={onBrakeDown}
          onPointerMove={onBrakeMove}
          onPointerUp={onBrakeUp}
          onPointerCancel={onBrakeUp}
          role="button"
          aria-label="刹车踏板"
          className={`relative rounded-3xl border-2 overflow-hidden flex flex-col items-center justify-between py-4 px-2 cursor-pointer transition-colors ${
            isPortrait ? 'order-2' : 'order-1'
          } ${
            uiBrake > 0.05
              ? 'border-rose-400 bg-rose-950/60 shadow-[0_0_28px_rgba(244,63,94,0.35)]'
              : 'border-rose-500/35 bg-[#151218]'
          }`}
          style={{ touchAction: 'none' }}
        >
          {/* Analog vertical fill bar */}
          <div
            className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-rose-600/75 via-rose-500/45 to-rose-400/15 transition-[height] duration-50"
            style={{ height: `${Math.round(uiBrake * 100)}%` }}
          />
          {/* Textured metal pedal ribs */}
          <div className="pointer-events-none relative z-10 w-full flex flex-col items-center gap-1">
            <span className="text-[11px] font-mono font-bold text-rose-300">
              {Math.round(uiBrake * 100)}%
            </span>
          </div>

          <div className="pointer-events-none relative z-10 w-3/4 space-y-2 opacity-60">
            {[0, 1, 2, 3, 4].map((r) => (
              <div key={r} className="h-1.5 rounded-full bg-rose-200/25 border border-black/30" />
            ))}
          </div>

          <div className="pointer-events-none relative z-10 text-center">
            <div className="text-lg sm:text-xl font-black tracking-wider text-rose-200">刹车</div>
            <div className="text-[10px] font-mono font-bold tracking-[0.2em] text-rose-400">
              BRAKE
            </div>
            <div className="text-[9px] text-rose-300/60 mt-0.5">停稳长按可倒车</div>
          </div>
        </div>

        {/* CENTER: LIVE GT STEERING WHEEL & TELEMETRY */}
        <div
          className={`relative flex flex-col items-center justify-between min-h-0 py-1 ${
            isPortrait ? 'order-1 col-span-2' : 'order-2'
          }`}
        >
          {/* RPM Shift Light LED Strip */}
          <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
            {Array.from({ length: rpmDots }).map((_, i) => {
              const lit = i < litRpmDots;
              const cls =
                i < 8
                  ? 'bg-emerald-400 shadow-[0_0_8px_#34d399]'
                  : i < 12
                    ? 'bg-amber-400 shadow-[0_0_8px_#fbbf24]'
                    : 'bg-rose-500 shadow-[0_0_10px_#f43f5e]';
              return (
                <span
                  key={i}
                  className={`h-2.5 w-2.5 sm:w-3 rounded-full transition-colors duration-75 ${
                    lit ? cls : 'bg-slate-800 border border-white/8'
                  }`}
                />
              );
            })}
          </div>

          {/* Interactive SVG GT Wheel Hub */}
          <div
            onPointerDown={onWheelDown}
            onPointerMove={onWheelMove}
            onPointerUp={onWheelUp}
            onPointerCancel={onWheelUp}
            className={`relative flex-1 min-h-0 w-full flex items-center justify-center ${
              sensorSource === 'touch-sim' ? 'cursor-grab active:cursor-grabbing' : ''
            }`}
            style={{ touchAction: 'none' }}
          >
            <svg
              viewBox="0 0 240 240"
              className="h-full max-h-[250px] w-auto aspect-square drop-shadow-[0_12px_28px_rgba(0,0,0,0.65)]"
            >
              {/* Static outer calibration ticks */}
              <circle
                cx="120"
                cy="120"
                r="109"
                fill="none"
                stroke="rgba(255,255,255,0.08)"
                strokeWidth="3"
              />
              {/* 12 o'clock static center marker */}
              <polygon points="120,4 115,13 125,13" fill="#94a3b8" />

              {/* Live steering arc indicator */}
              {Math.abs(uiSteer) > 0.01 && (() => {
                const r = 109;
                const angleRad = uiSteer * ((Math.PI * 102) / 180);
                const startX = 120;
                const startY = 120 - r;
                const endX = 120 + r * Math.sin(angleRad);
                const endY = 120 - r * Math.cos(angleRad);
                const sweep = uiSteer > 0 ? 1 : 0;
                return (
                  <path
                    d={`M ${startX} ${startY} A ${r} ${r} 0 0 ${sweep} ${endX.toFixed(1)} ${endY.toFixed(1)}`}
                    fill="none"
                    stroke="#f97316"
                    strokeWidth="5"
                    strokeLinecap="round"
                  />
                );
              })()}

              {/* Rotating GT Steering Wheel rim & spokes */}
              <g transform={`rotate(${wheelVisualDeg.toFixed(1)} 120 120)`}>
                {/* Thick leather rim */}
                <circle
                  cx="120"
                  cy="120"
                  r="90"
                  fill="none"
                  stroke="#1f2733"
                  strokeWidth="22"
                />
                <circle
                  cx="120"
                  cy="120"
                  r="90"
                  fill="none"
                  stroke="#334155"
                  strokeWidth="1.5"
                  strokeDasharray="6 6"
                  opacity="0.45"
                />
                {/* High-contrast 12 o'clock racing-orange stripe */}
                <path
                  d="M 111 30.5 A 90 90 0 0 1 129 30.5"
                  fill="none"
                  stroke="#f97316"
                  strokeWidth="22.5"
                />
                {/* Metallic 3-spoke core */}
                <line
                  x1="36"
                  y1="126"
                  x2="204"
                  y2="126"
                  stroke="#475569"
                  strokeWidth="16"
                  strokeLinecap="round"
                />
                <line
                  x1="120"
                  y1="130"
                  x2="120"
                  y2="204"
                  stroke="#334155"
                  strokeWidth="18"
                  strokeLinecap="round"
                />
                {/* Side grip bolsters */}
                <path
                  d="M 32 100 A 90 90 0 0 0 32 140"
                  fill="none"
                  stroke="#0f172a"
                  strokeWidth="25"
                  strokeLinecap="round"
                />
                <path
                  d="M 208 100 A 90 90 0 0 1 208 140"
                  fill="none"
                  stroke="#0f172a"
                  strokeWidth="25"
                  strokeLinecap="round"
                />
              </g>

              {/* Static central digital telemetry hub (always upright & easy to read!) */}
              <circle
                cx="120"
                cy="120"
                r="56"
                fill="#0a0f17"
                stroke={calibratedPulse ? '#34d399' : '#334155'}
                strokeWidth={calibratedPulse ? '3.5' : '2'}
              />
              <text
                x="120"
                y="108"
                textAnchor="middle"
                fill="#ffffff"
                fontSize="38"
                fontWeight="900"
                fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
              >
                {String(telemetry.speed).padStart(2, '0')}
              </text>
              <text
                x="120"
                y="125"
                textAnchor="middle"
                fill="#64748b"
                fontSize="9.5"
                fontWeight="700"
                letterSpacing="1.6"
              >
                KM/H
              </text>
              <rect
                x="101"
                y="133"
                width="38"
                height="24"
                rx="7"
                fill={telemetry.gear === 'R' ? '#dc2626' : '#f97316'}
              />
              <text
                x="120"
                y="150"
                textAnchor="middle"
                fill={telemetry.gear === 'R' ? '#ffffff' : '#0f172a'}
                fontSize="16"
                fontWeight="900"
                fontFamily="system-ui, sans-serif"
              >
                {telemetry.gear}
              </text>
            </svg>

            {/* Subtle angle overlay readout */}
            <div className="pointer-events-none absolute bottom-0 inset-x-0 flex justify-center">
              <span className="rounded-full bg-slate-950/75 border border-white/8 px-2.5 py-0.5 text-[10px] font-mono text-slate-400">
                {uiFiltDeg >= 0 ? '+' : ''}
                {uiFiltDeg.toFixed(1)}° → <strong className="text-orange-300">{uiSteer >= 0 ? '+' : ''}{uiSteer.toFixed(2)}</strong>
                {sensorSource === 'touch-sim' ? ' · 左右拖动方向盘' : ''}
              </span>
            </div>
          </div>

          {/* Touch simulator extra precision slider */}
          {sensorSource === 'touch-sim' && (
            <div className="w-full max-w-[260px] px-2 pt-1 shrink-0">
              <input
                type="range"
                min={-config.maxAngleDeg}
                max={config.maxAngleDeg}
                step={0.5}
                value={clamp(uiRawDeg, -config.maxAngleDeg, config.maxAngleDeg)}
                onPointerDown={() => {
                  simSliderActiveRef.current = true;
                }}
                onPointerUp={() => {
                  simSliderActiveRef.current = false;
                }}
                onPointerCancel={() => {
                  simSliderActiveRef.current = false;
                }}
                onChange={(e) => sensorRef.current?.setTouchAngleDeg(Number(e.target.value))}
                className="w-full accent-orange-500 h-2 cursor-pointer"
                aria-label="模拟转向角度滑块"
              />
            </div>
          )}

          {/* Bottom thumb action bar: D/R toggle + Calibrate Zero + Remote Start */}
          <div className="flex items-center justify-center gap-2 pt-1.5 shrink-0">
            <button
              onClick={handleToggleGearMode}
              className={`rounded-xl px-3.5 py-2.5 text-xs font-black border cursor-pointer transition active:scale-95 ${
                gearMode === 'R'
                  ? 'bg-rose-600/25 border-rose-400/60 text-rose-200'
                  : 'bg-slate-800/80 border-white/12 text-slate-200'
              }`}
            >
              {gearMode === 'R' ? 'R 倒挡' : 'D 前进'}
            </button>

            <button
              onClick={handleCalibrate}
              className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2.5 text-xs font-extrabold border cursor-pointer transition active:scale-95 ${
                calibratedPulse
                  ? 'bg-emerald-500 border-emerald-200 text-slate-950'
                  : 'bg-orange-500/20 border-orange-400/55 text-orange-200 hover:bg-orange-500/30'
              }`}
            >
              {calibratedPulse ? (
                <>
                  <Check className="h-3.5 w-3.5 stroke-[3]" />
                  <span>已归零</span>
                </>
              ) : (
                <>
                  <Crosshair className="h-3.5 w-3.5" />
                  <span>归零校准</span>
                </>
              )}
            </button>

            {(telemetry.phase === 'waiting' || telemetry.phase === 'finished') && (
              <button
                onClick={() => sendSparseAction('start')}
                className="inline-flex items-center gap-1 rounded-xl bg-emerald-500 hover:bg-emerald-400 px-3.5 py-2.5 text-xs font-black text-slate-950 cursor-pointer active:scale-95 shadow-lg shadow-emerald-500/25"
              >
                <Play className="h-3.5 w-3.5 fill-current" />
                <span>发车</span>
              </button>
            )}
          </div>
        </div>

        {/* RIGHT PEDAL: GAS / 油门 */}
        <div
          onPointerDown={onThrottleDown}
          onPointerMove={onThrottleMove}
          onPointerUp={onThrottleUp}
          onPointerCancel={onThrottleUp}
          role="button"
          aria-label="油门踏板"
          className={`relative rounded-3xl border-2 overflow-hidden flex flex-col items-center justify-between py-4 px-2 cursor-pointer transition-colors ${
            isPortrait ? 'order-3' : 'order-3'
          } ${
            uiThrottle > 0.05
              ? 'border-emerald-400 bg-emerald-950/60 shadow-[0_0_28px_rgba(16,185,129,0.35)]'
              : 'border-emerald-500/35 bg-[#101815]'
          }`}
          style={{ touchAction: 'none' }}
        >
          {/* Analog vertical fill bar */}
          <div
            className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-emerald-500/80 via-emerald-500/45 to-amber-300/15 transition-[height] duration-50"
            style={{ height: `${Math.round(uiThrottle * 100)}%` }}
          />
          <div className="pointer-events-none relative z-10 w-full flex flex-col items-center gap-1">
            <span className="text-[11px] font-mono font-bold text-emerald-300">
              {Math.round(uiThrottle * 100)}%
            </span>
          </div>

          <div className="pointer-events-none relative z-10 w-3/4 space-y-2 opacity-60">
            {[0, 1, 2, 3, 4].map((r) => (
              <div
                key={r}
                className="h-1.5 rounded-full bg-emerald-200/25 border border-black/30"
              />
            ))}
          </div>

          <div className="pointer-events-none relative z-10 text-center">
            <div className="text-lg sm:text-xl font-black tracking-wider text-emerald-200">
              油门
            </div>
            <div className="text-[10px] font-mono font-bold tracking-[0.2em] text-emerald-400">
              ACCELERATOR
            </div>
            <div className="text-[9px] text-emerald-300/60 mt-0.5">
              {config.analogPedals ? '上下滑动可线性控速' : '全油门开关模式'}
            </div>
          </div>
        </div>
      </main>

      {/* Steering Feel & Sensor Tuning Slide-Over Drawer */}
      {showTuning && (
        <div className="fixed inset-0 z-40 flex justify-end bg-slate-950/65 backdrop-blur-sm">
          <div className="h-full w-full max-w-sm bg-[#0f1621] border-l border-white/14 p-4 overflow-y-auto space-y-4 text-xs">
            <div className="flex items-center justify-between border-b border-white/10 pb-2.5">
              <div className="font-black text-sm text-white flex items-center gap-2">
                <Settings className="h-4 w-4 text-orange-400" />
                <span>陀螺仪与转向手感调校</span>
              </div>
              <button
                onClick={() => setShowTuning(false)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-white/10 hover:text-white cursor-pointer"
                aria-label="关闭调校面板"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Quick 1-tap sensitivity presets */}
            <div>
              <div className="text-[11px] text-slate-400 mb-1.5">一键灵敏度预设（中心灵敏·大角度渐钝）</div>
              <div className="grid grid-cols-3 gap-1.5">
                {SENSITIVITY_PRESETS.map((preset) => {
                  const active =
                    config.maxAngleDeg === preset.patch.maxAngleDeg &&
                    config.smoothingTauMs === preset.patch.smoothingTauMs;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => setConfig((c) => ({ ...c, ...preset.patch }))}
                      className={`rounded-xl py-2 px-1.5 text-center border cursor-pointer transition ${
                        active
                          ? 'bg-emerald-500/20 border-emerald-400 text-emerald-200'
                          : 'bg-slate-900 border-white/8 text-slate-300 hover:border-white/20'
                      }`}
                    >
                      <div className="text-[11px] font-extrabold">{preset.label}</div>
                      <div className="text-[9px] font-mono text-slate-400 mt-0.5">{preset.desc}</div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Live steering curve chart */}
            <div>
              <div className="flex justify-between text-[11px] text-slate-300 mb-1.5">
                <span className="font-semibold">非线性映射曲线（实时）</span>
                <span className="font-mono text-orange-300">
                  {uiFiltDeg.toFixed(1)}° → {uiSteer.toFixed(2)}
                </span>
              </div>
              <SteeringCurveChart
                config={config}
                currentAngleDeg={uiFiltDeg}
                currentSteer={uiSteer}
                height={112}
              />
            </div>

            {/* Curve preset tabs */}
            <div>
              <div className="text-[11px] text-slate-400 mb-1.5">转向曲线类型</div>
              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    { id: 'center-sensitive', label: '中心灵敏·渐钝' },
                    { id: 'linear', label: '线性 1:1' },
                    { id: 'center-smooth', label: '中心柔和·渐锐' },
                  ] as Array<{ id: SteeringCurveMode; label: string }>
                ).map((tab) => (
                  <button
                    key={tab.id}
                    onClick={() => setConfig((c) => ({ ...c, curveMode: tab.id }))}
                    className={`rounded-xl py-2 px-1.5 text-[11px] font-bold border cursor-pointer transition ${
                      config.curveMode === tab.id
                        ? 'bg-orange-500/20 border-orange-400 text-orange-200'
                        : 'bg-slate-900 border-white/8 text-slate-400'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Tuning sliders */}
            <div className="space-y-3 rounded-2xl bg-slate-950/60 border border-white/8 p-3">
              {config.curveMode !== 'linear' && (
                <label className="block">
                  <div className="flex justify-between mb-1">
                    <span className="text-slate-300">非线性强度 (k)</span>
                    <span className="font-mono text-white">{config.curveStrength.toFixed(2)}</span>
                  </div>
                  <input
                    type="range"
                    min={1.0}
                    max={3.2}
                    step={0.05}
                    value={config.curveStrength}
                    onChange={(e) =>
                      setConfig((c) => ({ ...c, curveStrength: Number(e.target.value) }))
                    }
                    className="w-full accent-orange-500"
                  />
                </label>
              )}

              <label className="block">
                <div className="flex justify-between mb-1">
                  <span className="text-slate-300">满舵旋转角度（越小越灵敏）</span>
                  <span className="font-mono text-white">±{config.maxAngleDeg}°</span>
                </div>
                <input
                  type="range"
                  min={18}
                  max={75}
                  step={1}
                  value={config.maxAngleDeg}
                  onChange={(e) =>
                    setConfig((c) => ({ ...c, maxAngleDeg: Number(e.target.value) }))
                  }
                  className="w-full accent-orange-500"
                />
              </label>

              <label className="block">
                <div className="flex justify-between mb-1">
                  <span className="text-slate-300">中心死区 (防手抖)</span>
                  <span className="font-mono text-white">{config.deadzoneDeg.toFixed(1)}°</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={8}
                  step={0.5}
                  value={config.deadzoneDeg}
                  onChange={(e) =>
                    setConfig((c) => ({ ...c, deadzoneDeg: Number(e.target.value) }))
                  }
                  className="w-full accent-orange-500"
                />
              </label>

              <label className="block">
                <div className="flex justify-between mb-1">
                  <span className="text-slate-300">EMA 平滑滤波 τ（越小越跟手）</span>
                  <span className="font-mono text-white">{config.smoothingTauMs} ms</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={2}
                  value={config.smoothingTauMs}
                  onChange={(e) =>
                    setConfig((c) => ({ ...c, smoothingTauMs: Number(e.target.value) }))
                  }
                  className="w-full accent-orange-500"
                />
              </label>
            </div>

            {/* Sensor source switcher */}
            <div>
              <div className="text-[11px] text-slate-400 mb-1.5">
                传感器融合源（当前：{formatSensorLabel(sensorSource)}）
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {(
                  [
                    { id: 'auto', label: '自动优选' },
                    { id: 'rotation-vector', label: '旋转矢量四元数' },
                    { id: 'device-orientation', label: 'DeviceOrientation' },
                    { id: 'complementary-imu', label: 'IMU 互补滤波' },
                    { id: 'touch-sim', label: '触控模拟' },
                  ] as Array<{ id: PreferredSensorMode; label: string }>
                ).map((s) => (
                  <button
                    key={s.id}
                    onClick={() => handleChangeSensorPref(s.id)}
                    className={`rounded-xl py-1.5 px-2 text-[11px] font-semibold border cursor-pointer ${
                      preferredSensor === s.id
                        ? 'bg-sky-500/20 border-sky-400 text-sky-200'
                        : 'bg-slate-900 border-white/8 text-slate-400'
                    }`}
                  >
                    {s.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Toggle switches */}
            <div className="grid grid-cols-2 gap-2">
              <button
                onClick={() =>
                  setConfig((c) => ({ ...c, sendRateHz: c.sendRateHz === 60 ? 30 : 60 }))
                }
                className="rounded-xl bg-slate-900 border border-white/10 p-2.5 text-left cursor-pointer"
              >
                <div className="text-[10px] text-slate-400">发送频率</div>
                <div className="font-mono font-black text-sky-300 mt-0.5">{config.sendRateHz} Hz</div>
              </button>
              <button
                onClick={() => setConfig((c) => ({ ...c, analogPedals: !c.analogPedals }))}
                className="rounded-xl bg-slate-900 border border-white/10 p-2.5 text-left cursor-pointer"
              >
                <div className="text-[10px] text-slate-400">踏板模式</div>
                <div className="font-bold text-white mt-0.5">
                  {config.analogPedals ? '模拟线性' : '开关 0/1'}
                </div>
              </button>
              <button
                onClick={() => setConfig((c) => ({ ...c, invertSteer: !c.invertSteer }))}
                className="rounded-xl bg-slate-900 border border-white/10 p-2.5 text-left cursor-pointer"
              >
                <div className="text-[10px] text-slate-400">转向方向</div>
                <div className="font-bold text-white mt-0.5">
                  {config.invertSteer ? '已反转' : '正常'}
                </div>
              </button>
              <button
                onClick={() => setConfig(DEFAULT_STEERING_CONFIG)}
                className="rounded-xl bg-white/6 hover:bg-white/12 border border-white/10 p-2.5 text-left cursor-pointer"
              >
                <div className="text-[10px] text-slate-400">参数重置</div>
                <div className="font-bold text-amber-300 mt-0.5">恢复默认手感</div>
              </button>
            </div>

            {/* Raw frame preview */}
            <div>
              <div className="flex justify-between text-[10px] text-slate-400 mb-1">
                <span>上行 JSON 实时包</span>
                <span className="font-mono text-emerald-400">{uiLastBytes} B (&lt; 100 B)</span>
              </div>
              <pre className="rounded-xl bg-slate-950 border border-white/8 p-2.5 font-mono text-[10px] text-amber-200 overflow-x-auto">
                {metrics.lastRawPacket || '{"steer":0,"throttle":0,"brake":0,"t":0}'}
              </pre>
            </div>

            <button
              onClick={() => {
                setShowTuning(false);
                setActiveRoom('');
                setActivated(false);
              }}
              className="w-full rounded-xl bg-rose-500/12 border border-rose-400/30 py-2.5 text-xs font-bold text-rose-300 cursor-pointer"
            >
              断开并更换房间码
            </button>
          </div>
        </div>
      )}
      {/* Remote Subject 4 Safety Scenario Quiz Overlay (triggered when host hits a quiz gate!) */}
      {telemetry.quiz && (
        <div className="fixed inset-0 z-40 flex items-center justify-center p-3 bg-slate-950/88 backdrop-blur-md">
          <div className="w-full max-w-xl rounded-2xl bg-[#0d1624] border border-cyan-400/50 p-4 shadow-2xl space-y-2.5">
            <div className="flex items-center justify-between gap-2 text-[11px]">
              <span className="rounded-full bg-cyan-500/20 border border-cyan-400/40 px-2.5 py-0.5 font-extrabold text-cyan-200">
                🎓 科目四远程情景答题
              </span>
              <span className="font-mono text-slate-400">
                第 {telemetry.quiz.index + 1}/{telemetry.quiz.total} 题
              </span>
            </div>
            <div className="text-sm font-black text-white leading-snug">
              {telemetry.quiz.title}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-0.5">
              {telemetry.quiz.options.map((opt, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => handleAnswerRemoteQuiz(idx)}
                  className="flex items-center gap-2 rounded-xl bg-slate-900 active:bg-cyan-500/30 border border-white/15 active:border-cyan-400 px-3 py-2.5 text-left text-xs font-bold text-slate-100 cursor-pointer"
                >
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-cyan-500/25 font-mono text-[11px] font-black text-cyan-200">
                    {['A', 'B', 'C', 'D'][idx] ?? idx + 1}
                  </span>
                  <span className="leading-tight">{opt}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

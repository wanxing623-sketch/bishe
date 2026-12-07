import React, { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import {
  Check,
  CloudRain,
  Columns2,
  Compass,
  Copy,
  Flag,
  Gauge,
  GraduationCap,
  Mountain,
  Play,
  QrCode,
  Rows2,
  Smartphone,
  Sparkles,
  Trophy,
  User,
  Users,
  Volume2,
  VolumeX,
  Wifi,
} from 'lucide-react';
import type { SplitLayout } from '../game/raceScene';
import {
  getAllTrackSummaries,
  type TrackCategory,
  type TrackDefinition,
  type TrackId,
} from '../game/track';
import { formatLapTime } from '../utils/format';

export type PlayMode = '1p' | '2p';

export interface SavedMapRecord {
  bestLapMs?: number;
  bestExamScore?: number;
  examPassed?: boolean;
}

interface HomeLobbyProps {
  playMode: PlayMode;
  splitLayout: SplitLayout;
  selectedTrackId: TrackId;
  aiCount: number;
  roomCode: string;
  controllerUrl: string;
  peerConnected: boolean;
  peerDevice: string;
  roomCode2: string;
  controllerUrl2: string;
  peer2Connected: boolean;
  peer2Device: string;
  transportLabel: string;
  staticP2p: boolean;
  muted: boolean;
  hasActiveSession: boolean;
  records: Partial<Record<TrackId, SavedMapRecord>>;
  onChangePlayMode: (mode: PlayMode) => void;
  onChangeSplitLayout: (layout: SplitLayout) => void;
  onSelectTrack: (trackId: TrackId) => void;
  onChangeAiCount: (count: number) => void;
  onStartDrive: (trackId: TrackId) => void;
  onResumeDrive: () => void;
  onOpenFullPairing: () => void;
  onToggleMute: () => void;
}

const AI_OPTIONS = [
  { count: 0, label: '单人计时' },
  { count: 2, label: '2 辆' },
  { count: 4, label: '4 辆' },
  { count: 5, label: '5 辆' },
];

function buildTrackSvg(track: TrackDefinition, w: number, h: number, pad = 8): string {
  const { minX, maxX, minZ, maxZ } = track.bounds;
  const spanX = Math.max(1, maxX - minX);
  const spanZ = Math.max(1, maxZ - minZ);
  const s = Math.min((w - pad * 2) / spanX, (h - pad * 2) / spanZ);
  const ox = (w - spanX * s) * 0.5 - minX * s;
  const oz = (h - spanZ * s) * 0.5 - minZ * s;
  const parts: string[] = [];
  for (let i = 0; i < track.samples.length; i += 6) {
    const sp = track.samples[i];
    parts.push(`${i === 0 ? 'M' : 'L'}${(sp.x * s + ox).toFixed(1)},${(sp.z * s + oz).toFixed(1)}`);
  }
  parts.push('Z');
  return parts.join(' ');
}

function buildElevationSvg(track: TrackDefinition, w: number, h: number): { line: string; area: string } {
  const spanY = Math.max(4, track.maxY - track.minY);
  const step = Math.max(1, Math.floor(track.samples.length / 44));
  const pts: Array<[number, number]> = [];
  for (let i = 0; i < track.samples.length; i += step) {
    const sp = track.samples[i];
    const x = (i / track.samples.length) * w;
    const normY = (sp.y - track.minY) / spanY;
    const y = h - 3 - normY * (h - 7);
    pts.push([x, y]);
  }
  if (pts.length > 0) {
    pts.push([w, pts[0][1]]);
  }
  const line = pts.map(([x, y], idx) => `${idx === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
  const area = `${line} L${w},${h} L0,${h} Z`;
  return { line, area };
}

export const HomeLobby: React.FC<HomeLobbyProps> = ({
  playMode,
  splitLayout,
  selectedTrackId,
  aiCount,
  roomCode,
  controllerUrl,
  peerConnected,
  peerDevice,
  roomCode2,
  controllerUrl2,
  peer2Connected,
  peer2Device,
  transportLabel,
  staticP2p,
  muted,
  hasActiveSession,
  records,
  onChangePlayMode,
  onChangeSplitLayout,
  onSelectTrack,
  onChangeAiCount,
  onStartDrive,
  onResumeDrive,
  onOpenFullPairing,
  onToggleMute,
}) => {
  const allTracks = useMemo(() => getAllTrackSummaries(), []);
  const [filter, setFilter] = useState<'all' | TrackCategory>('all');
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [qrDataUrl2, setQrDataUrl2] = useState<string>('');
  const [copied, setCopied] = useState<0 | 1 | 2>(0);
  const is2P = playMode === '2p';

  const visibleTracks = useMemo(
    () => (filter === 'all' ? allTracks : allTracks.filter((t) => t.category === filter)),
    [allTracks, filter]
  );

  const selectedTrack = useMemo(
    () => allTracks.find((t) => t.id === selectedTrackId) ?? allTracks[0],
    [allTracks, selectedTrackId]
  );

  const raceCount = useMemo(() => allTracks.filter((t) => t.category === 'race').length, [allTracks]);
  const examCount = useMemo(() => allTracks.filter((t) => t.category === 'exam').length, [allTracks]);

  useEffect(() => {
    let cancelled = false;
    if (!controllerUrl) return;
    QRCode.toDataURL(controllerUrl, {
      width: 220,
      margin: 1,
      color: { dark: '#0f172a', light: '#ffffff' },
    })
      .then((url) => {
        if (!cancelled) setQrDataUrl(url);
      })
      .catch(() => {
        // Fallback button opens full pairing modal
      });
    return () => {
      cancelled = true;
    };
  }, [controllerUrl]);

  useEffect(() => {
    let cancelled = false;
    if (!is2P || !controllerUrl2) {
      setQrDataUrl2('');
      return;
    }
    QRCode.toDataURL(controllerUrl2, {
      width: 200,
      margin: 1,
      color: { dark: '#0f172a', light: '#ffffff' },
    })
      .then((url) => {
        if (!cancelled) setQrDataUrl2(url);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [is2P, controllerUrl2]);

  const handleCopy = (slot: 1 | 2 = 1) => {
    const targetUrl = slot === 1 ? controllerUrl : controllerUrl2;
    if (!targetUrl) return;
    navigator.clipboard?.writeText(targetUrl).then(() => {
      setCopied(slot);
      setTimeout(() => setCopied(0), 1800);
    });
  };

  const selectedElev = useMemo(() => buildElevationSvg(selectedTrack, 240, 38), [selectedTrack]);
  const selectedRec = records[selectedTrack.id];
  const isExam = selectedTrack.category === 'exam';

  return (
    <div className="fixed inset-0 z-30 flex flex-col overflow-hidden bg-gradient-to-br from-slate-950/84 via-slate-950/60 to-slate-950/86 backdrop-blur-[2px] text-white">
      {/* Top Navigation Bar */}
      <header className="flex flex-wrap items-center justify-between gap-3 px-4 sm:px-7 py-3.5 border-b border-white/10 bg-slate-950/55 backdrop-blur-md">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-gradient-to-br from-orange-500 via-amber-500 to-rose-500 shadow-[0_0_24px_rgba(249,115,22,0.45)]">
            <Gauge className="h-5 w-5 text-slate-950 stroke-[2.5]" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-lg sm:text-xl font-black tracking-tight text-white">
                APEXLINK <span className="text-orange-400">RACING</span>
              </h1>
              <span className="hidden sm:inline-flex items-center gap-1 rounded-full bg-white/10 border border-white/15 px-2 py-0.5 text-[10px] font-bold text-cyan-300">
                <Sparkles className="h-2.5 w-2.5" />
                3D 实时预览
              </span>
            </div>
            <p className="text-[11px] text-slate-300/90">
              双端体感赛车 &amp; 驾照模拟考场 · 坡道重力 / 三轴G值 / 多维振动物理引擎
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* 1P / 2P Split-Screen Mode Switcher */}
          <div className="inline-flex items-center gap-0.5 rounded-xl bg-slate-900/90 border border-white/15 p-0.5">
            <button
              type="button"
              onClick={() => onChangePlayMode('1p')}
              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-extrabold transition cursor-pointer ${
                !is2P
                  ? 'bg-orange-500 text-slate-950 shadow'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              <User className="h-3.5 w-3.5" />
              <span>单人</span>
            </button>
            <button
              type="button"
              onClick={() => onChangePlayMode('2p')}
              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-extrabold transition cursor-pointer ${
                is2P
                  ? 'bg-gradient-to-r from-orange-400 to-cyan-400 text-slate-950 shadow'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              <Users className="h-3.5 w-3.5" />
              <span>双人分屏</span>
            </button>
          </div>

          {/* Pairing Status Pill */}
          <button
            type="button"
            onClick={onOpenFullPairing}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold transition cursor-pointer ${
              (is2P ? peerConnected && peer2Connected : peerConnected)
                ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200 hover:bg-emerald-500/30'
                : 'bg-slate-900/80 border-white/15 text-slate-200 hover:border-orange-400/50'
            }`}
          >
            <span
              className={`h-2 w-2 rounded-full ${
                (is2P ? peerConnected || peer2Connected : peerConnected)
                  ? 'bg-emerald-400 animate-pulse'
                  : 'bg-amber-400'
              }`}
            />
            <Smartphone className="h-3.5 w-3.5" />
            <span>
              {is2P
                ? `双人配对 ${(peerConnected ? 1 : 0) + (peer2Connected ? 1 : 0)}/2`
                : peerConnected
                  ? `已连接 ${peerDevice || '手机方向盘'}`
                  : `房间 ${roomCode || '----'}`}
            </span>
          </button>

          <button
            type="button"
            onClick={onToggleMute}
            title={muted ? '开启声音与考官语音' : '静音'}
            className="flex h-9 w-9 items-center justify-center rounded-xl bg-slate-900/80 border border-white/15 text-slate-200 hover:text-white hover:border-white/30 transition cursor-pointer"
          >
            {muted ? <VolumeX className="h-4 w-4 text-slate-400" /> : <Volume2 className="h-4 w-4 text-orange-400" />}
          </button>

          {hasActiveSession && (
            <button
              type="button"
              onClick={onResumeDrive}
              className="hidden sm:inline-flex items-center gap-1.5 rounded-xl bg-white/12 border border-white/20 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-white/20 transition cursor-pointer"
            >
              返回驾驶
            </button>
          )}
        </div>
      </header>

      {/* Main Content Area */}
      <div className="flex-1 min-h-0 overflow-y-auto px-4 sm:px-7 py-4 sm:py-5">
        <div className="mx-auto max-w-7xl grid grid-cols-1 lg:grid-cols-[1fr_320px] xl:grid-cols-[1fr_348px] gap-5 items-start">
          {/* Left: Category Tabs + Map Cards Grid */}
          <div className="space-y-4">
            {/* Tabs & Physics Highlights */}
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div className="inline-flex items-center gap-1 rounded-2xl bg-slate-950/75 border border-white/12 p-1 backdrop-blur-md">
                <button
                  type="button"
                  onClick={() => setFilter('all')}
                  className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-extrabold transition cursor-pointer ${
                    filter === 'all'
                      ? 'bg-white text-slate-950 shadow'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  <Compass className="h-3.5 w-3.5" />
                  <span>全部地图</span>
                  <span className="text-[10px] opacity-70">{allTracks.length}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setFilter('race')}
                  className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-extrabold transition cursor-pointer ${
                    filter === 'race'
                      ? 'bg-gradient-to-r from-orange-500 to-amber-500 text-slate-950 shadow'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  <Flag className="h-3.5 w-3.5" />
                  <span>竞速赛道</span>
                  <span className="text-[10px] opacity-75">{raceCount}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setFilter('exam')}
                  className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-extrabold transition cursor-pointer ${
                    filter === 'exam'
                      ? 'bg-gradient-to-r from-emerald-400 to-cyan-400 text-slate-950 shadow'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  <GraduationCap className="h-3.5 w-3.5" />
                  <span>驾照考场</span>
                  <span className="text-[10px] opacity-75">{examCount}</span>
                </button>
              </div>

              <div className="hidden md:flex items-center gap-1.5 text-[11px] text-slate-300/90">
                <span className="rounded-lg bg-slate-900/75 border border-white/10 px-2 py-1">
                  🪞 三后视镜+倒车下翻
                </span>
                <span className="rounded-lg bg-slate-900/75 border border-white/10 px-2 py-1">
                  ⛰️ 真实上下坡重力
                </span>
                <span className="rounded-lg bg-slate-900/75 border border-white/10 px-2 py-1">
                  🛑 ABS 脉动
                </span>
              </div>
            </div>

            {/* Map Cards Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3.5">
              {visibleTracks.map((tr) => {
                const active = tr.id === selectedTrackId;
                const trackIsExam = tr.category === 'exam';
                const outline = buildTrackSvg(tr, 78, 56, 7);
                const elev = buildElevationSvg(tr, 140, 26);
                const rec = records[tr.id];
                const elevDelta = Math.round(tr.maxY - tr.minY);
                const accent = trackIsExam ? '#34d399' : tr.theme.bannerAccent;

                return (
                  <div
                    key={tr.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => onSelectTrack(tr.id)}
                    onDoubleClick={() => onStartDrive(tr.id)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onSelectTrack(tr.id);
                      }
                    }}
                    className={`group relative flex flex-col justify-between rounded-2xl border p-3.5 text-left transition-all duration-200 cursor-pointer backdrop-blur-md overflow-hidden ${
                      active
                        ? trackIsExam
                          ? 'bg-emerald-950/70 border-emerald-400/85 ring-1 ring-emerald-400/40 shadow-[0_12px_34px_rgba(16,185,129,0.25)] -translate-y-0.5'
                          : 'bg-slate-900/85 border-orange-400/85 ring-1 ring-orange-400/40 shadow-[0_12px_34px_rgba(249,115,22,0.25)] -translate-y-0.5'
                        : 'bg-slate-950/68 border-white/10 hover:border-white/28 hover:bg-slate-900/78'
                    }`}
                  >
                    {/* Top Theme Accent Strip */}
                    <div
                      className="absolute top-0 inset-x-0 h-1.5"
                      style={{
                        background: `linear-gradient(90deg, ${tr.theme.skyTop}, ${tr.theme.skyHorizon}, ${tr.theme.bannerAccent})`,
                      }}
                    />

                    <div>
                      {/* Badge Row */}
                      <div className="flex items-center justify-between gap-2 mb-2 mt-0.5">
                        <span
                          className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-extrabold tracking-wide ${
                            trackIsExam
                              ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/35'
                              : 'bg-orange-500/20 text-orange-300 border border-orange-400/35'
                          }`}
                        >
                          {trackIsExam ? (
                            <GraduationCap className="h-3 w-3" />
                          ) : (
                            <Flag className="h-3 w-3" />
                          )}
                          {tr.badge}
                        </span>

                        {tr.theme.hasRain && (
                          <span className="inline-flex items-center gap-0.5 rounded-full bg-cyan-500/20 border border-cyan-400/35 px-1.5 py-0.5 text-[9px] font-bold text-cyan-200">
                            <CloudRain className="h-2.5 w-2.5" />
                            雨雾湿滑
                          </span>
                        )}
                        {!tr.theme.hasRain && (
                          <span className="text-[10px] font-bold text-slate-400">{tr.difficulty}</span>
                        )}
                      </div>

                      {/* Title + Track Outline SVG */}
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <h3 className="text-base font-black text-white leading-tight truncate">
                            {tr.name}
                          </h3>
                          <p className="text-[11px] text-slate-300/85 mt-0.5 line-clamp-1">
                            {tr.subtitle}
                          </p>
                        </div>

                        <svg
                          width="78"
                          height="56"
                          viewBox="0 0 78 56"
                          className="shrink-0 rounded-xl bg-slate-950/60 border border-white/8"
                        >
                          <path
                            d={outline}
                            fill="none"
                            stroke="rgba(148,163,184,0.22)"
                            strokeWidth="6"
                            strokeLinejoin="round"
                          />
                          <path
                            d={outline}
                            fill="none"
                            stroke={active ? accent : '#cbd5e1'}
                            strokeWidth="2.8"
                            strokeLinejoin="round"
                          />
                        </svg>
                      </div>

                      {/* Elevation Profile Sparkline */}
                      <div className="mt-2.5 rounded-xl bg-slate-950/55 border border-white/6 px-2 py-1.5">
                        <div className="flex items-center justify-between text-[9px] text-slate-400 mb-0.5">
                          <span className="inline-flex items-center gap-1">
                            <Mountain className="h-2.5 w-2.5 text-amber-400" />
                            海拔起伏 Δ{elevDelta}m
                          </span>
                          <span className="font-mono text-amber-300/90">
                            最大坡 {tr.maxSlopePct.toFixed(1)}%
                          </span>
                        </div>
                        <svg
                          viewBox="0 0 140 26"
                          preserveAspectRatio="none"
                          className="w-full h-5 block overflow-visible"
                        >
                          <path d={elev.area} fill={accent} fillOpacity={active ? 0.28 : 0.14} />
                          <path
                            d={elev.line}
                            fill="none"
                            stroke={accent}
                            strokeWidth="1.8"
                            strokeLinejoin="round"
                          />
                        </svg>
                      </div>

                      {/* Highlight Tags */}
                      <div className="mt-2.5 flex flex-wrap gap-1">
                        {tr.highlights.slice(0, 3).map((tag) => (
                          <span
                            key={tag}
                            className="rounded-md bg-white/7 border border-white/8 px-1.5 py-0.5 text-[10px] text-slate-200/90"
                          >
                            {tag}
                          </span>
                        ))}
                      </div>
                    </div>

                    {/* Footer Stats + Record */}
                    <div className="mt-3 pt-2 border-t border-white/8 flex items-center justify-between text-[10px]">
                      <span className="font-mono text-slate-300">
                        {(tr.totalLength / 1000).toFixed(2)} km ·{' '}
                        {trackIsExam ? `${tr.passingScore}分及格` : `${tr.recommendedLaps} 圈`}
                      </span>

                      {trackIsExam && rec?.bestExamScore !== undefined ? (
                        <span
                          className={`inline-flex items-center gap-1 font-bold ${
                            rec.examPassed ? 'text-emerald-300' : 'text-amber-300'
                          }`}
                        >
                          <Trophy className="h-3 w-3" />
                          {rec.bestExamScore}分
                        </span>
                      ) : !trackIsExam && rec?.bestLapMs !== undefined ? (
                        <span className="inline-flex items-center gap-1 font-mono font-bold text-amber-300">
                          <Trophy className="h-3 w-3" />
                          {formatLapTime(rec.bestLapMs)}
                        </span>
                      ) : (
                        <span
                          className={`font-bold transition ${
                            active
                              ? trackIsExam
                                ? 'text-emerald-300'
                                : 'text-orange-300'
                              : 'text-slate-500 group-hover:text-slate-300'
                          }`}
                        >
                          {active ? '已选中 · 双击出发' : '点击预览'}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Right Sticky Panel: Selected Map Spotlight + Launch + QR Pairing */}
          <aside className="space-y-3.5 lg:sticky lg:top-0">
            {/* Selected Track Spotlight Card */}
            <div className="rounded-3xl bg-slate-950/82 border border-white/15 p-4 backdrop-blur-xl shadow-2xl space-y-3.5">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-extrabold ${
                      isExam
                        ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/35'
                        : 'bg-orange-500/20 text-orange-300 border border-orange-400/35'
                    }`}
                  >
                    {isExam ? '驾照模拟考场' : '3D 竞速赛道'}
                  </span>
                  <span className="text-[11px] font-mono text-slate-400">
                    抓地力 {Math.round(selectedTrack.surfaceGrip * 100)}%
                  </span>
                </div>
                <h2 className="text-xl font-black text-white mt-1.5">{selectedTrack.name}</h2>
                <p className="text-xs text-slate-300 leading-relaxed mt-1">
                  {selectedTrack.description}
                </p>
              </div>

              {/* Telemetry Preview Grid */}
              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="rounded-xl bg-white/5 border border-white/8 py-2 px-1">
                  <div className="text-[10px] text-slate-400">总长</div>
                  <div className="text-sm font-black font-mono text-white">
                    {(selectedTrack.totalLength / 1000).toFixed(2)}km
                  </div>
                </div>
                <div className="rounded-xl bg-white/5 border border-white/8 py-2 px-1">
                  <div className="text-[10px] text-slate-400">最大坡度</div>
                  <div className="text-sm font-black font-mono text-amber-300">
                    {selectedTrack.maxSlopePct.toFixed(1)}%
                  </div>
                </div>
                <div className="rounded-xl bg-white/5 border border-white/8 py-2 px-1">
                  <div className="text-[10px] text-slate-400">{isExam ? '及格线' : '累计爬升'}</div>
                  <div className="text-sm font-black font-mono text-emerald-300">
                    {isExam
                      ? `${selectedTrack.passingScore}分`
                      : `+${Math.round(selectedTrack.elevationGain)}m`}
                  </div>
                </div>
              </div>

              {/* Large Elevation Strip */}
              <div className="rounded-xl bg-slate-900/80 border border-white/8 px-3 py-2">
                <div className="flex items-center justify-between text-[10px] text-slate-400 mb-1">
                  <span>赛道纵断面（高程 {selectedTrack.minY.toFixed(0)}m ~ {selectedTrack.maxY.toFixed(0)}m）</span>
                  {selectedTrack.speedLimitKmh && (
                    <span className="font-mono text-rose-300">限速 {selectedTrack.speedLimitKmh} km/h</span>
                  )}
                </div>
                <svg viewBox="0 0 240 38" preserveAspectRatio="none" className="w-full h-8 block">
                  <path
                    d={selectedElev.area}
                    fill={isExam ? '#34d399' : selectedTrack.theme.bannerAccent}
                    fillOpacity="0.24"
                  />
                  <path
                    d={selectedElev.line}
                    fill="none"
                    stroke={isExam ? '#34d399' : selectedTrack.theme.bannerAccent}
                    strokeWidth="2.2"
                  />
                </svg>
              </div>

              {/* Mode options: 2P Split-Screen Layout + AI OR 1P Exam Info */}
              {is2P && (
                <div className="rounded-2xl bg-gradient-to-r from-orange-500/12 to-cyan-500/12 border border-white/14 p-2.5 space-y-2">
                  <div className="flex items-center justify-between text-[11px] font-bold">
                    <span className="text-white inline-flex items-center gap-1">
                      <Users className="h-3.5 w-3.5 text-cyan-300" />
                      双人分屏布局
                    </span>
                    <div className="inline-flex gap-1 rounded-lg bg-slate-950/80 p-0.5 border border-white/10">
                      <button
                        type="button"
                        onClick={() => onChangeSplitLayout('side')}
                        className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-bold cursor-pointer ${
                          splitLayout === 'side' ? 'bg-white text-slate-950' : 'text-slate-400 hover:text-white'
                        }`}
                      >
                        <Columns2 className="h-3 w-3" />
                        左右
                      </button>
                      <button
                        type="button"
                        onClick={() => onChangeSplitLayout('stack')}
                        className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-bold cursor-pointer ${
                          splitLayout === 'stack' ? 'bg-white text-slate-950' : 'text-slate-400 hover:text-white'
                        }`}
                      >
                        <Rows2 className="h-3 w-3" />
                        上下
                      </button>
                    </div>
                  </div>
                  <div className="text-[10px] text-slate-300 leading-snug">
                    {isExam
                      ? '双人模式下将在考场进行 1 圈同屏 PK（完整 100 分语音评分与科四答题请切回单人模式）。'
                      : 'P1 烈焰橙 vs P2 极光青：双方独立视角、独立三后视镜、真实车体碰撞与尾流超车！'}
                  </div>
                </div>
              )}

              {isExam && !is2P ? (
                <div className="rounded-xl bg-emerald-500/10 border border-emerald-400/25 px-3 py-2 text-[11px] text-emerald-100/95 space-y-1">
                  <div className="font-bold text-emerald-300">
                    📋 满分 100 分 · 支持语音考官播报
                  </div>
                  <div className="text-slate-300 text-[10px] leading-relaxed">
                    {selectedTrack.id === 'kemu2' &&
                      '含倒车入库、侧方停车、10% 坡道定点停车与防后溜起步、直角转弯、S 弯；挂 R 挡后视镜自动下翻看线！'}
                    {selectedTrack.id === 'kemu3' &&
                      '内置动态红绿灯、学校/人行横道/公交站 30km/h 限速、直线行驶、加减挡与靠边停车，配 3 辆社会陪练车流。'}
                    {selectedTrack.id === 'kemu4' &&
                      '模拟雨雾湿滑低抓地路面（76% 抓地力），沿途 6 道情景龙门触发安全文明答题，支持电脑键盘 1~4 或手机端远程作答！'}
                  </div>
                </div>
              ) : !isExam ? (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[11px] font-bold text-slate-300">
                    <span className="inline-flex items-center gap-1">
                      <Users className="h-3.5 w-3.5 text-orange-400" />
                      AI 竞速对手数量
                    </span>
                    <span className="text-[10px] text-slate-400">
                      {aiCount === 0
                        ? is2P
                          ? '纯 1v1 双人对决'
                          : '无碰撞纯计时'
                        : `共 ${aiCount + (is2P ? 2 : 1)} 车同场`}
                    </span>
                  </div>
                  <div className="grid grid-cols-4 gap-1.5">
                    {AI_OPTIONS.map((opt) => {
                      const on = aiCount === opt.count;
                      return (
                        <button
                          key={opt.count}
                          type="button"
                          onClick={() => onChangeAiCount(opt.count)}
                          className={`rounded-xl py-1.5 text-[11px] font-extrabold transition cursor-pointer border ${
                            on
                              ? 'bg-orange-500 border-orange-400 text-slate-950 shadow'
                              : 'bg-slate-900/80 border-white/10 text-slate-300 hover:border-white/25'
                          }`}
                        >
                          {opt.count === 0 && is2P ? '1v1' : opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ) : null}

              {/* Saved Best Record Banner */}
              {selectedRec &&
                ((isExam && selectedRec.bestExamScore !== undefined) ||
                  (!isExam && selectedRec.bestLapMs !== undefined)) && (
                  <div className="flex items-center justify-between rounded-xl bg-amber-500/12 border border-amber-400/25 px-3 py-1.5 text-[11px]">
                    <span className="inline-flex items-center gap-1 text-amber-200 font-bold">
                      <Trophy className="h-3.5 w-3.5 text-amber-400" />
                      个人最佳记录
                    </span>
                    <span className="font-mono font-black text-amber-300">
                      {isExam
                        ? `${selectedRec.bestExamScore} 分 ${selectedRec.examPassed ? '· 合格' : ''}`
                        : formatLapTime(selectedRec.bestLapMs!)}
                    </span>
                  </div>
                )}

              {/* Primary CTA Button */}
              <button
                type="button"
                onClick={() => onStartDrive(selectedTrack.id)}
                className={`w-full flex items-center justify-center gap-2 rounded-2xl py-3.5 px-4 text-sm font-black tracking-wide transition transform active:scale-[0.99] cursor-pointer shadow-xl ${
                  is2P
                    ? 'bg-gradient-to-r from-orange-500 via-amber-400 to-cyan-400 text-slate-950 hover:brightness-105 shadow-cyan-500/25'
                    : isExam
                      ? 'bg-gradient-to-r from-emerald-400 via-teal-400 to-cyan-400 text-slate-950 hover:brightness-105 shadow-emerald-500/25'
                      : 'bg-gradient-to-r from-orange-500 via-amber-500 to-orange-400 text-slate-950 hover:brightness-105 shadow-orange-500/30'
                }`}
              >
                <Play className="h-4 w-4 fill-current" />
                <span>
                  {is2P
                    ? `双人分屏发车 · ${selectedTrack.name}`
                    : isExam
                      ? `进入 ${selectedTrack.name}`
                      : `发车 · ${selectedTrack.name}`}
                </span>
              </button>
              <div className="text-center text-[10px] text-slate-400">
                {is2P ? (
                  <>
                    两台手机各自扫码 · 或键盘 <span className="font-mono text-orange-300">WASD</span> vs{' '}
                    <span className="font-mono text-cyan-300">↑↓←→</span> ·{' '}
                    <span className="font-mono text-slate-300">B</span> 后视镜
                  </>
                ) : (
                  <>
                    支持手机陀螺仪 · 键盘 <span className="font-mono text-slate-300">WASD / 方向键</span> ·{' '}
                    <span className="font-mono text-slate-300">C</span> 切视角 ·{' '}
                    <span className="font-mono text-slate-300">B</span> 后视镜
                  </>
                )}
              </div>
            </div>

            {/* Compact Phone QR Pairing Sidebar Card (1 QR in 1P, Dual Side-by-Side QR in 2P!) */}
            <div className="rounded-3xl bg-slate-950/78 border border-white/12 p-3.5 backdrop-blur-xl shadow-xl">
              <div className="flex items-center justify-between mb-2.5">
                <div className="inline-flex items-center gap-1.5 text-xs font-extrabold text-white">
                  <QrCode className="h-3.5 w-3.5 text-cyan-400" />
                  <span>{is2P ? '双人独立扫码配对' : '手机扫码当方向盘'}</span>
                </div>
                <button
                  type="button"
                  onClick={onOpenFullPairing}
                  className="inline-flex items-center gap-1 text-[10px] font-bold text-cyan-300 hover:text-cyan-200 cursor-pointer"
                >
                  <Wifi className="h-3 w-3 text-emerald-400" />
                  {is2P ? '展开双码大图' : staticP2p ? 'P2P' : transportLabel || 'LAN'}
                </button>
              </div>

              {is2P ? (
                <div className="grid grid-cols-2 gap-2.5">
                  {[
                    {
                      slot: 1 as const,
                      label: 'P1 烈焰橙',
                      code: roomCode,
                      qr: qrDataUrl,
                      ok: peerConnected,
                      dev: peerDevice,
                      border: 'border-orange-400/40 bg-orange-950/20',
                      text: 'text-orange-400',
                    },
                    {
                      slot: 2 as const,
                      label: 'P2 极光青',
                      code: roomCode2,
                      qr: qrDataUrl2,
                      ok: peer2Connected,
                      dev: peer2Device,
                      border: 'border-cyan-400/40 bg-cyan-950/20',
                      text: 'text-cyan-400',
                    },
                  ].map((s) => (
                    <div
                      key={s.slot}
                      className={`rounded-2xl border p-2 flex flex-col items-center text-center gap-1 ${s.border}`}
                    >
                      <div className="w-full flex items-center justify-between text-[10px] font-black px-0.5">
                        <span className={s.text}>{s.label}</span>
                        <span
                          className={`h-2 w-2 rounded-full ${
                            s.ok ? 'bg-emerald-400 animate-pulse' : 'bg-slate-600'
                          }`}
                        />
                      </div>
                      <button
                        type="button"
                        onClick={onOpenFullPairing}
                        className="rounded-xl bg-white p-1 shadow hover:scale-[1.03] transition cursor-pointer"
                        title="点击放大双人二维码"
                      >
                        {s.qr ? (
                          <img src={s.qr} alt={`${s.label} 二维码`} className="h-24 w-24 block rounded" />
                        ) : (
                          <div className="h-24 w-24 flex items-center justify-center text-[9px] text-slate-500">
                            生成中…
                          </div>
                        )}
                      </button>
                      <div className={`text-sm font-black font-mono tracking-[0.18em] ${s.text}`}>
                        {s.code || '----'}
                      </div>
                      <div className="text-[9px] text-slate-300 truncate w-full">
                        {s.ok ? `✅ ${s.dev || '已连接'}` : '待扫码'}
                      </div>
                      <button
                        type="button"
                        onClick={() => handleCopy(s.slot)}
                        className="w-full inline-flex items-center justify-center gap-1 rounded-lg bg-white/10 hover:bg-white/18 py-0.5 text-[9px] font-bold text-slate-200 cursor-pointer"
                      >
                        {copied === s.slot ? (
                          <Check className="h-2.5 w-2.5 text-emerald-400" />
                        ) : (
                          <Copy className="h-2.5 w-2.5" />
                        )}
                        {copied === s.slot ? '已复制' : '复制'}
                      </button>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={onOpenFullPairing}
                    title="点击放大二维码"
                    className="shrink-0 rounded-2xl bg-white p-1.5 shadow hover:scale-[1.03] transition cursor-pointer"
                  >
                    {qrDataUrl ? (
                      <img src={qrDataUrl} alt="手机扫码配对二维码" className="h-24 w-24 block rounded-lg" />
                    ) : (
                      <div className="h-24 w-24 flex items-center justify-center text-[10px] text-slate-500">
                        生成中…
                      </div>
                    )}
                  </button>

                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="text-[10px] text-slate-400">配对房间号</div>
                    <div className="text-2xl font-black font-mono tracking-[0.22em] text-orange-400 leading-none">
                      {roomCode || '----'}
                    </div>
                    <div className="text-[10px] text-slate-300 truncate">
                      {peerConnected
                        ? `✅ 已连接：${peerDevice || '移动设备'}`
                        : '扫码后横屏握持，支持震动反馈'}
                    </div>
                    <div className="flex items-center gap-1.5 pt-0.5">
                      <button
                        type="button"
                        onClick={() => handleCopy(1)}
                        className="inline-flex items-center gap-1 rounded-lg bg-white/10 hover:bg-white/18 px-2 py-1 text-[10px] font-bold text-slate-200 transition cursor-pointer"
                      >
                        {copied === 1 ? (
                          <Check className="h-3 w-3 text-emerald-400" />
                        ) : (
                          <Copy className="h-3 w-3" />
                        )}
                        {copied === 1 ? '已复制' : '复制链接'}
                      </button>
                      <button
                        type="button"
                        onClick={onOpenFullPairing}
                        className="inline-flex items-center gap-1 rounded-lg bg-white/10 hover:bg-white/18 px-2 py-1 text-[10px] font-bold text-cyan-300 transition cursor-pointer"
                      >
                        放大二维码
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
};

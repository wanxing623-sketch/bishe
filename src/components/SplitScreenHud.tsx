import React from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Camera,
  Columns2,
  Eye,
  EyeOff,
  Flag,
  Flame,
  Home,
  Map as MapIcon,
  Mountain,
  QrCode,
  RotateCcw,
  Rows2,
  Trophy,
  Volume2,
  VolumeX,
  Wind,
} from 'lucide-react';
import { clamp, type GearLabel } from '@shared/protocol';
import type { RaceStandingEntry } from '../game/aiRacers';
import type { CameraMode, SplitLayout } from '../game/raceScene';
import type { TrackDefinition } from '../game/track';
import type { RacePhase } from '../game/vehiclePhysics';
import type { LinkMetrics } from '../net/linkClient';
import { formatLapTime, getLatencyColorClass } from '../utils/format';
import { TrackMinimap, type MinimapRivalDot } from './TrackMinimap';

export interface SplitPlayerHudState {
  speedKmh: number;
  gear: GearLabel;
  rpm: number;
  maxRpm: number;
  steer: number;
  throttle: number;
  brake: number;
  slipRatio: number;
  slipstream: number;
  gLong: number;
  gLat: number;
  slopePct: number;
  absActive: boolean;
  lap: number;
  totalLaps: number;
  currentLapMs: number;
  bestLapMs: number | null;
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
  totalDist: number;
  upcomingTurn: { severity: number; direction: -1 | 0 | 1; distanceM: number };
  inputSource: 'mobile' | 'keyboard' | 'idle';
  playerPos: number;
}

interface SplitScreenHudProps {
  track: TrackDefinition;
  layout: SplitLayout;
  p1: SplitPlayerHudState;
  p2: SplitPlayerHudState;
  p1Metrics: LinkMetrics;
  p2Metrics: LinkMetrics;
  p1Cam: CameraMode;
  p2Cam: CameraMode;
  p1Flash: number;
  p2Flash: number;
  rivals: MinimapRivalDot[];
  standings: RaceStandingEntry[];
  totalCars: number;
  mirrorsEnabled: boolean;
  muted: boolean;
  goBanner: boolean;
  showResults: boolean;
  onToggleLayout: () => void;
  onToggleMirrors: () => void;
  onToggleMute: () => void;
  onOpenLobby: () => void;
  onOpenPairing: () => void;
  onOpenTrackModal: () => void;
  onCycleCam: (slot: 1 | 2) => void;
  onResetCar: (slot: 1 | 2) => void;
  onForceResults: () => void;
  onRestartRace: () => void;
}

function camShort(mode: CameraMode): string {
  if (mode === 'cockpit') return '舱内';
  if (mode === 'hood') return '机盖';
  return '追尾';
}

const PlayerPaneHud: React.FC<{
  slot: 1 | 2;
  data: SplitPlayerHudState;
  rivalDist: number;
  metrics: LinkMetrics;
  camMode: CameraMode;
  totalCars: number;
  flash: number;
  layout: SplitLayout;
  goBanner: boolean;
  otherFinished: boolean;
  onCycleCam: () => void;
  onReset: () => void;
  onOpenPairing: () => void;
  onForceResults: () => void;
}> = ({
  slot,
  data,
  rivalDist,
  metrics,
  camMode,
  totalCars,
  flash,
  layout,
  goBanner,
  otherFinished,
  onCycleCam,
  onReset,
  onOpenPairing,
  onForceResults,
}) => {
  const isP1 = slot === 1;
  const isPaired = metrics.status === 'paired';
  const rpmRatio = clamp((data.rpm - 900) / (data.maxRpm - 900), 0, 1);
  const segs = 14;
  const activeSegs = Math.round(rpmRatio * segs);
  const deltaMeters = data.totalDist - rivalDist;
  const deltaSec = deltaMeters / 42;
  const isAhead = deltaMeters >= 0;

  return (
    <div className="relative h-full w-full overflow-hidden pointer-events-none select-none">
      {/* Per-player collision red vignette */}
      <div
        className="absolute inset-0 transition-opacity duration-150"
        style={{
          opacity: flash * 0.6,
          boxShadow: 'inset 0 0 70px 22px rgba(239, 68, 68, 0.85)',
        }}
      />

      {/* Top Row inside this player's viewport */}
      <div
        className={`absolute top-2.5 inset-x-2.5 flex items-start justify-between gap-2 ${
          layout === 'side' && isP1 ? 'pr-12' : layout === 'side' && !isP1 ? 'pl-12' : ''
        }`}
      >
        {/* Player Badge + Live Connection & Quick Controls */}
        <div className="pointer-events-auto flex items-center gap-1.5 flex-wrap">
          <button
            type="button"
            onClick={onOpenPairing}
            className={`inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1 text-[11px] font-black border backdrop-blur-md shadow cursor-pointer ${
              isP1
                ? 'bg-orange-500/22 border-orange-400/60 text-orange-100'
                : 'bg-cyan-500/22 border-cyan-400/60 text-cyan-100'
            }`}
            title="点击打开双人扫码配对窗口 (P)"
          >
            <span
              className={`inline-flex h-4 w-5 items-center justify-center rounded text-[10px] font-black text-slate-950 ${
                isP1 ? 'bg-orange-400' : 'bg-cyan-400'
              }`}
            >
              P{slot}
            </span>
            <span className="font-mono text-[10px] tracking-wider">{metrics.room || '----'}</span>
            {isPaired ? (
              <span className={`font-mono text-[10px] ${getLatencyColorClass(metrics.rttMs)}`}>
                {metrics.rttMs !== null ? `${metrics.rttMs}ms` : 'OK'}
              </span>
            ) : (
              <span className="text-[9px] text-slate-300 opacity-85">
                {data.inputSource === 'keyboard' ? (isP1 ? 'WASD' : '↑↓←→') : '待扫码'}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={onCycleCam}
            className="inline-flex items-center gap-1 rounded-lg bg-slate-950/70 hover:bg-slate-900 border border-white/14 px-2 py-1 text-[10px] font-bold text-slate-200 backdrop-blur-md cursor-pointer"
            title={`切换 P${slot} 视角 (${isP1 ? 'C' : 'V'})`}
          >
            <Camera className="h-3 w-3" />
            <span className="hidden sm:inline">{camShort(camMode)}</span>
          </button>

          <button
            type="button"
            onClick={onReset}
            className="rounded-lg bg-slate-950/70 hover:bg-slate-900 border border-white/14 p-1 text-slate-200 backdrop-blur-md cursor-pointer"
            title={`复位 P${slot} (${isP1 ? 'R' : 'Backspace'})`}
          >
            <RotateCcw className="h-3 w-3" />
          </button>
        </div>

        {/* Compact Timing & Position Pill */}
        <div className="flex items-center divide-x divide-white/12 rounded-xl bg-slate-950/72 border border-white/14 backdrop-blur-md px-1 py-1 text-center shadow-lg">
          <div className="px-2">
            <div className="text-[8px] font-bold text-slate-400 leading-none">POS</div>
            <div
              className={`text-xs font-black font-mono leading-tight ${
                isP1 ? 'text-orange-400' : 'text-cyan-400'
              }`}
            >
              {data.playerPos}/{totalCars}
            </div>
          </div>
          <div className="px-2">
            <div className="text-[8px] font-bold text-slate-400 leading-none">LAP</div>
            <div className="text-xs font-black font-mono text-white leading-tight">
              {data.lap}/{data.totalLaps}
            </div>
          </div>
          <div className="px-2.5">
            <div className="text-[8px] font-bold text-slate-400 leading-none">圈速</div>
            <div className="text-xs font-black font-mono text-amber-300 leading-tight tabular-nums">
              {formatLapTime(data.currentLapMs)}
            </div>
          </div>
          {Math.abs(deltaMeters) >= 2 && data.phase === 'racing' && (
            <div className="px-2 hidden sm:block">
              <div className="text-[8px] font-bold text-slate-400 leading-none">
                vs P{isP1 ? 2 : 1}
              </div>
              <div
                className={`text-[11px] font-black font-mono leading-tight tabular-nums ${
                  isAhead ? 'text-emerald-400' : 'text-rose-400'
                }`}
              >
                {isAhead ? `+${Math.abs(deltaSec).toFixed(1)}s` : `-${Math.abs(deltaSec).toFixed(1)}s`}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Center Alerts (Wrong-way / Upcoming Turn / Countdown / Finished Waiting) */}
      <div className="absolute top-14 inset-x-0 flex flex-col items-center gap-1.5">
        {data.phase === 'countdown' && data.countdownLights > 0 && (
          <div className="mt-8 flex items-center gap-2 rounded-2xl bg-slate-950/85 border border-white/15 px-4 py-2.5 shadow-2xl">
            {Array.from({ length: 5 }).map((_, i) => (
              <span
                key={i}
                className={`h-4 w-4 rounded-full ${
                  i < data.countdownLights
                    ? 'bg-rose-500 shadow-[0_0_12px_#ef4444]'
                    : 'bg-slate-800'
                }`}
              />
            ))}
          </div>
        )}

        {goBanner && (
          <div className="mt-8 rounded-2xl bg-emerald-500/92 px-6 py-1.5 text-2xl font-black tracking-widest text-slate-950 shadow-2xl animate-pulse">
            GO!
          </div>
        )}

        {data.wrongWay && data.phase === 'racing' && (
          <div className="inline-flex items-center gap-1.5 rounded-full bg-rose-600/92 px-3 py-1 text-[11px] font-black text-white shadow animate-pulse">
            <AlertTriangle className="h-3.5 w-3.5" />
            逆行（{isP1 ? 'R' : '⌫'} 复位）
          </div>
        )}

        {!data.wrongWay &&
          data.phase === 'racing' &&
          data.speedKmh > 55 &&
          data.upcomingTurn.direction !== 0 && (
            <div
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-extrabold shadow backdrop-blur-md ${
                data.upcomingTurn.severity > 0.55
                  ? 'bg-rose-600/85 text-white'
                  : 'bg-amber-400/90 text-slate-950'
              }`}
            >
              {data.upcomingTurn.direction < 0 ? (
                <ArrowLeft className="h-3 w-3 stroke-[3]" />
              ) : (
                <ArrowRight className="h-3 w-3 stroke-[3]" />
              )}
              <span>
                {data.upcomingTurn.severity > 0.55 ? '急' : ''}
                {data.upcomingTurn.direction < 0 ? '左' : '右'} {data.upcomingTurn.distanceM}m
              </span>
            </div>
          )}

        {data.phase === 'finished' && !otherFinished && (
          <div className="pointer-events-auto mt-10 rounded-2xl bg-slate-950/88 border border-emerald-400/50 px-5 py-3 text-center shadow-2xl backdrop-blur-md space-y-1.5">
            <div className="text-sm font-black text-emerald-300">
              🏁 P{slot} 已冲线 · 第 {data.playerPos} 名！
            </div>
            <div className="text-xs font-mono text-white">
              总用时 {formatLapTime(data.totalRaceMs)}
            </div>
            <button
              type="button"
              onClick={onForceResults}
              className="mt-1 rounded-xl bg-white/14 hover:bg-white/24 px-3 py-1 text-[10px] font-bold text-slate-100 cursor-pointer"
            >
              直接结算成绩
            </button>
          </div>
        )}
      </div>

      {/* Bottom Compact Telemetry Bar per Player */}
      <div className="absolute bottom-2.5 inset-x-2.5 flex items-end justify-between gap-2">
        {/* Status pills (slope / ABS / drift / slipstream / reverse mirror dip) */}
        <div className="flex flex-wrap items-center gap-1 max-w-[46%]">
          {Math.abs(data.slopePct) >= 2 && (
            <span
              className={`inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[9px] font-mono font-bold border backdrop-blur-sm ${
                data.slopePct > 0
                  ? 'bg-amber-500/22 border-amber-400/45 text-amber-200'
                  : 'bg-cyan-500/22 border-cyan-400/45 text-cyan-200'
              }`}
            >
              <Mountain className="h-2.5 w-2.5" />
              {data.slopePct > 0 ? `+${data.slopePct.toFixed(0)}%` : `${data.slopePct.toFixed(0)}%`}
            </span>
          )}
          {data.absActive && (
            <span className="rounded bg-amber-400 text-slate-950 px-1.5 py-0.5 text-[9px] font-black animate-pulse">
              ABS
            </span>
          )}
          {data.gear === 'R' && camMode === 'cockpit' && (
            <span className="rounded bg-amber-500/25 border border-amber-400/45 px-1.5 py-0.5 text-[9px] font-bold text-amber-200">
              镜下翻
            </span>
          )}
          {data.slipstream > 0.25 && (
            <span className="inline-flex items-center gap-0.5 rounded bg-sky-500/28 border border-sky-400/50 px-1.5 py-0.5 text-[9px] font-black text-sky-200">
              <Wind className="h-2.5 w-2.5" />
              尾流
            </span>
          )}
          {data.slipRatio > 0.34 && data.speedKmh > 45 && data.surface === 'asphalt' && (
            <span className="inline-flex items-center gap-0.5 rounded bg-orange-500/28 border border-orange-400/50 px-1.5 py-0.5 text-[9px] font-black text-orange-200">
              <Flame className="h-2.5 w-2.5" />
              DRIFT
            </span>
          )}
        </div>

        {/* Speed / Gear / RPM / Pedals / Mini G-dot */}
        <div className="flex items-center gap-2 rounded-2xl bg-slate-950/76 border border-white/14 backdrop-blur-md px-2.5 py-1.5 shadow-xl">
          {/* Mini G-Force Radar */}
          <svg
            width="30"
            height="30"
            viewBox="-15 -15 30 30"
            className="hidden sm:block shrink-0"
          >
            <circle r="13" fill="rgba(15,23,42,0.85)" stroke="rgba(255,255,255,0.16)" strokeWidth="1" />
            <line x1="-12" y1="0" x2="12" y2="0" stroke="rgba(255,255,255,0.1)" strokeWidth="1" />
            <line x1="0" y1="-12" x2="0" y2="12" stroke="rgba(255,255,255,0.1)" strokeWidth="1" />
            <circle
              cx={clamp(data.gLat * 6.5, -10, 10).toFixed(1)}
              cy={clamp(data.gLong * 6.5, -10, 10).toFixed(1)}
              r="2.8"
              fill={isP1 ? '#f97316' : '#06b6d4'}
              stroke="#fff"
              strokeWidth="0.7"
            />
          </svg>

          {/* Brake bar */}
          <div className="h-8 w-1.5 rounded-full bg-slate-800 overflow-hidden flex flex-col justify-end">
            <div
              className="w-full bg-rose-500"
              style={{ height: `${Math.round(data.brake * 100)}%` }}
            />
          </div>

          <div className="flex flex-col items-center min-w-[104px]">
            <div className="flex items-center gap-[2px] mb-1">
              {Array.from({ length: segs }).map((_, idx) => {
                const on = idx < activeSegs;
                const col =
                  idx < 8 ? 'bg-emerald-400' : idx < 11 ? 'bg-amber-400' : 'bg-rose-500';
                return (
                  <span
                    key={idx}
                    className={`h-1.5 w-1 rounded-[1px] ${on ? col : 'bg-slate-800'}`}
                  />
                );
              })}
            </div>
            <div className="flex items-baseline gap-1.5">
              <span className="text-xl font-black font-mono text-white leading-none tabular-nums">
                {String(data.speedKmh).padStart(3, '0')}
              </span>
              <span
                className={`inline-flex h-5 w-5 items-center justify-center rounded text-[11px] font-black ${
                  data.gear === 'R'
                    ? 'bg-rose-600 text-white'
                    : data.gear === 'N'
                      ? 'bg-slate-700 text-slate-200'
                      : isP1
                        ? 'bg-orange-400 text-slate-950'
                        : 'bg-cyan-400 text-slate-950'
                }`}
              >
                {data.gear}
              </span>
            </div>
          </div>

          {/* Gas bar */}
          <div className="h-8 w-1.5 rounded-full bg-slate-800 overflow-hidden flex flex-col justify-end">
            <div
              className="w-full bg-emerald-400"
              style={{ height: `${Math.round(data.throttle * 100)}%` }}
            />
          </div>
        </div>
      </div>
    </div>
  );
};

export const SplitScreenHud: React.FC<SplitScreenHudProps> = ({
  track,
  layout,
  p1,
  p2,
  p1Metrics,
  p2Metrics,
  p1Cam,
  p2Cam,
  p1Flash,
  p2Flash,
  rivals,
  standings,
  totalCars,
  mirrorsEnabled,
  muted,
  goBanner,
  showResults,
  onToggleLayout,
  onToggleMirrors,
  onToggleMute,
  onOpenLobby,
  onOpenPairing,
  onOpenTrackModal,
  onCycleCam,
  onResetCar,
  onForceResults,
  onRestartRace,
}) => {
  const p1Wins =
    p1.phase === 'finished' && p2.phase === 'finished'
      ? p1.totalRaceMs <= p2.totalRaceMs
      : p1.totalDist >= p2.totalDist;

  return (
    <div className="pointer-events-none fixed inset-0 z-20">
      {/* Split Grid Layer matching WebGL setViewport halves */}
      <div
        className={`h-full w-full grid ${
          layout === 'side' ? 'grid-cols-2 grid-rows-1' : 'grid-cols-1 grid-rows-2'
        }`}
      >
        <PlayerPaneHud
          slot={1}
          data={p1}
          rivalDist={p2.totalDist}
          metrics={p1Metrics}
          camMode={p1Cam}
          totalCars={totalCars}
          flash={p1Flash}
          layout={layout}
          goBanner={goBanner}
          otherFinished={p2.phase === 'finished'}
          onCycleCam={() => onCycleCam(1)}
          onReset={() => onResetCar(1)}
          onOpenPairing={onOpenPairing}
          onForceResults={onForceResults}
        />
        <PlayerPaneHud
          slot={2}
          data={p2}
          rivalDist={p1.totalDist}
          metrics={p2Metrics}
          camMode={p2Cam}
          totalCars={totalCars}
          flash={p2Flash}
          layout={layout}
          goBanner={goBanner}
          otherFinished={p1.phase === 'finished'}
          onCycleCam={() => onCycleCam(2)}
          onReset={() => onResetCar(2)}
          onOpenPairing={onOpenPairing}
          onForceResults={onForceResults}
        />
      </div>

      {/* Crisp Glowing Split Seam Divider */}
      {layout === 'side' ? (
        <div className="absolute top-0 bottom-0 left-1/2 -translate-x-1/2 w-[3px] bg-gradient-to-b from-orange-400/80 via-white/75 to-cyan-400/80 shadow-[0_0_12px_rgba(255,255,255,0.4)]" />
      ) : (
        <div className="absolute left-0 right-0 top-1/2 -translate-y-1/2 h-[3px] bg-gradient-to-r from-orange-400/80 via-white/75 to-cyan-400/80 shadow-[0_0_12px_rgba(255,255,255,0.4)]" />
      )}

      {/* Center Floating Shared Minimap + Quick Utility Dock */}
      <div
        className={`pointer-events-auto absolute z-30 flex items-center gap-1.5 ${
          layout === 'side'
            ? 'bottom-2.5 left-1/2 -translate-x-1/2 flex-col'
            : 'top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 flex-row'
        }`}
      >
        {layout === 'side' && (
          <div className="hidden md:block">
            <TrackMinimap
              track={track}
              carX={p1.carX}
              carZ={p1.carZ}
              carHeading={p1.carHeading}
              player2={{ x: p2.carX, z: p2.carZ, heading: p2.carHeading, color: '#06b6d4' }}
              rivals={rivals}
              size={92}
              compactFooter
            />
          </div>
        )}
        <div className="flex items-center gap-1 rounded-2xl bg-slate-950/88 border border-white/18 px-2 py-1 shadow-2xl backdrop-blur-md">
          <button
            type="button"
            onClick={onOpenLobby}
            className="rounded-lg p-1.5 text-slate-200 hover:bg-white/12 hover:text-cyan-300 cursor-pointer"
            title="返回首页选图 (H)"
          >
            <Home className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={onOpenPairing}
            className="rounded-lg p-1.5 text-slate-200 hover:bg-white/12 hover:text-orange-300 cursor-pointer"
            title="双人扫码配对 (P)"
          >
            <QrCode className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={onToggleLayout}
            className="rounded-lg p-1.5 text-slate-200 hover:bg-white/12 hover:text-white cursor-pointer"
            title={layout === 'side' ? '切换为上下分屏' : '切换为左右分屏'}
          >
            {layout === 'side' ? (
              <Rows2 className="h-3.5 w-3.5" />
            ) : (
              <Columns2 className="h-3.5 w-3.5" />
            )}
          </button>
          <button
            type="button"
            onClick={onToggleMirrors}
            className={`rounded-lg p-1.5 cursor-pointer ${
              mirrorsEnabled
                ? 'text-emerald-300 hover:bg-white/12'
                : 'text-slate-500 hover:bg-white/12'
            }`}
            title={`第一人称三后视镜：${mirrorsEnabled ? '已开启' : '已关闭'} (B)`}
          >
            {mirrorsEnabled ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
          </button>
          <button
            type="button"
            onClick={onOpenTrackModal}
            className="rounded-lg p-1.5 text-slate-200 hover:bg-white/12 hover:text-amber-300 cursor-pointer"
            title="切换赛道与 AI (T)"
          >
            <MapIcon className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={onToggleMute}
            className="rounded-lg p-1.5 text-slate-200 hover:bg-white/12 cursor-pointer"
            title={muted ? '取消静音 (M)' : '静音 (M)'}
          >
            {muted ? (
              <VolumeX className="h-3.5 w-3.5 text-rose-400" />
            ) : (
              <Volume2 className="h-3.5 w-3.5" />
            )}
          </button>
        </div>
      </div>

      {/* Shared compact minimap on right edge when stacked top/bottom */}
      {layout === 'stack' && (
        <div className="hidden md:block absolute top-1/2 right-3 -translate-y-1/2 z-25">
          <TrackMinimap
            track={track}
            carX={p1.carX}
            carZ={p1.carZ}
            carHeading={p1.carHeading}
            player2={{ x: p2.carX, z: p2.carZ, heading: p2.carHeading, color: '#06b6d4' }}
            rivals={rivals}
            size={88}
            compactFooter
          />
        </div>
      )}

      {/* 2-Player Head-to-Head Results Podium Modal */}
      {showResults && (
        <div className="pointer-events-auto fixed inset-0 z-40 flex items-center justify-center p-4 bg-slate-950/72 backdrop-blur-md">
          <div className="w-full max-w-lg rounded-3xl bg-[#0d1420]/96 border border-white/16 shadow-2xl overflow-hidden text-slate-100">
            <div
              className={`h-1.5 ${
                p1Wins
                  ? 'bg-gradient-to-r from-orange-500 via-amber-400 to-orange-500'
                  : 'bg-gradient-to-r from-cyan-400 via-sky-300 to-cyan-500'
              }`}
            />
            <div className="p-6 text-center space-y-4">
              <div className="inline-flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-400/18 border border-amber-300/40 mx-auto">
                <Trophy className="h-8 w-8 text-amber-300" />
              </div>
              <div>
                <div className="text-xs font-bold text-slate-400">
                  {track.name} · 双人同屏对决结算
                </div>
                <h2
                  className={`text-3xl font-black mt-1 ${
                    p1Wins ? 'text-orange-400' : 'text-cyan-400'
                  }`}
                >
                  🏆 {p1Wins ? '玩家 1 (烈焰橙) 获胜！' : '玩家 2 (极光青) 获胜！'}
                </h2>
              </div>

              {/* Head-to-head comparison cards */}
              <div className="grid grid-cols-2 gap-3 text-left">
                {[
                  {
                    slot: 1,
                    title: 'P1 烈焰橙',
                    win: p1Wins,
                    st: p1,
                    border: 'border-orange-400/45 bg-orange-950/25',
                    accent: 'text-orange-400',
                  },
                  {
                    slot: 2,
                    title: 'P2 极光青',
                    win: !p1Wins,
                    st: p2,
                    border: 'border-cyan-400/45 bg-cyan-950/25',
                    accent: 'text-cyan-400',
                  },
                ].map((item) => (
                  <div key={item.slot} className={`rounded-2xl border p-3 space-y-1.5 ${item.border}`}>
                    <div className="flex items-center justify-between">
                      <span className={`text-xs font-black ${item.accent}`}>{item.title}</span>
                      <span className="text-[10px] font-mono font-bold text-white">
                        #{item.st.playerPos}
                      </span>
                    </div>
                    <div className="text-xs font-mono text-slate-200 flex justify-between">
                      <span className="text-slate-400">总用时</span>
                      <span>
                        {item.st.phase === 'finished' ? formatLapTime(item.st.totalRaceMs) : '未完赛'}
                      </span>
                    </div>
                    <div className="text-xs font-mono text-emerald-300 flex justify-between">
                      <span className="text-slate-400">最快圈</span>
                      <span>{formatLapTime(item.st.bestLapMs)}</span>
                    </div>
                    <div className="text-xs font-mono text-slate-300 flex justify-between">
                      <span className="text-slate-400">碰撞</span>
                      <span>{item.st.collisionCount} 次</span>
                    </div>
                  </div>
                ))}
              </div>

              {/* Full standings if AI cars also raced */}
              {standings.length > 2 && (
                <div className="rounded-2xl bg-slate-900/75 border border-white/8 p-2.5 space-y-1 text-xs font-mono max-h-36 overflow-y-auto">
                  {standings.map((row) => (
                    <div
                      key={row.id}
                      className={`flex items-center justify-between rounded-lg px-2 py-1 ${
                        row.isPlayer ? 'bg-white/10 text-white font-bold' : 'text-slate-400'
                      }`}
                    >
                      <span className="flex items-center gap-2">
                        <span className="w-4 text-left text-amber-300">#{row.position}</span>
                        <span
                          className="h-2 w-2 rounded-full"
                          style={{ backgroundColor: row.color }}
                        />
                        <span className="font-sans text-[11px]">{row.name}</span>
                      </span>
                      <span className="text-[10px]">
                        {row.position === 1
                          ? row.finishTimeMs
                            ? formatLapTime(row.finishTimeMs)
                            : '领跑'
                          : `+${row.gapSec.toFixed(2)}s`}
                      </span>
                    </div>
                  ))}
                </div>
              )}

              <div className="flex gap-2 pt-1">
                <button
                  type="button"
                  onClick={onRestartRace}
                  className="flex-1 inline-flex items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-orange-500 to-cyan-400 hover:brightness-105 px-4 py-3 text-sm font-black text-slate-950 cursor-pointer"
                >
                  <Flag className="h-4 w-4" />
                  再来一局
                </button>
                <button
                  type="button"
                  onClick={onOpenLobby}
                  className="inline-flex items-center justify-center gap-1.5 rounded-2xl bg-white/10 hover:bg-white/18 border border-white/14 px-4 py-3 text-xs font-bold text-white cursor-pointer"
                >
                  <Home className="h-4 w-4 text-cyan-300" />
                  回首页
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

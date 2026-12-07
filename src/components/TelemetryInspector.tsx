import React from 'react';
import { Activity, X, Zap } from 'lucide-react';
import type { SteeringConfig, TelemetryPacket } from '@shared/protocol';
import type { LinkMetrics } from '../net/linkClient';
import { formatSensorLabel } from '../sensors/motionSensor';
import { getLatencyColorClass } from '../utils/format';
import { SteeringCurveChart } from './SteeringCurveChart';

interface TelemetryInspectorProps {
  metrics: LinkMetrics;
  steeringConfig: SteeringConfig;
  lastTelemetry: TelemetryPacket | null;
  liveSteer: number;
  onClose: () => void;
}

export const TelemetryInspector: React.FC<TelemetryInspectorProps> = ({
  metrics,
  steeringConfig,
  lastTelemetry,
  liveSteer,
  onClose,
}) => {
  const hist = metrics.rttHistory;
  const maxY = Math.max(100, ...hist, 90);
  const sparkW = 240;
  const sparkH = 56;
  const targetY = sparkH - (80 / maxY) * (sparkH - 8) - 4;

  const sparkPath =
    hist.length > 1
      ? hist
          .map((v, i) => {
            const x = (i / (hist.length - 1)) * sparkW;
            const y = sparkH - (Math.min(v, maxY) / maxY) * (sparkH - 8) - 4;
            return `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
          })
          .join(' ')
      : '';

  const avgRtt =
    hist.length > 0 ? Math.round(hist.reduce((a, b) => a + b, 0) / hist.length) : null;

  const rawCtrl = metrics.lastRawPacket || '{"steer":0,"throttle":0,"brake":0,"t":0}';
  const rawCtrlBytes = rawCtrl.length;
  const rawTel = lastTelemetry ? JSON.stringify(lastTelemetry) : '{"speed":0,"gear":"N"}';

  return (
    <aside className="fixed top-16 right-4 z-30 w-80 max-w-[calc(100vw-2rem)] rounded-2xl bg-[#0c121b]/90 backdrop-blur-xl border border-white/14 shadow-2xl p-4 text-xs text-slate-200 space-y-3">
      <div className="flex items-center justify-between border-b border-white/8 pb-2">
        <div className="flex items-center gap-2 font-bold text-white">
          <Activity className="h-4 w-4 text-orange-400" />
          <span>通信协议与遥测监视器</span>
        </div>
        <button
          onClick={onClose}
          className="rounded-lg p-1 text-slate-400 hover:bg-white/10 hover:text-white"
          aria-label="关闭监视器"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Key network metrics grid */}
      <div className="grid grid-cols-3 gap-2 text-center font-mono">
        <div className="rounded-xl bg-slate-950/75 border border-white/8 py-2 px-1">
          <div className="text-[10px] text-slate-400">当前 RTT</div>
          <div className={`text-sm font-black ${getLatencyColorClass(metrics.rttMs)}`}>
            {metrics.rttMs !== null ? `${metrics.rttMs}ms` : '--'}
          </div>
        </div>
        <div className="rounded-xl bg-slate-950/75 border border-white/8 py-2 px-1">
          <div className="text-[10px] text-slate-400">接收频率</div>
          <div className="text-sm font-black text-sky-300">{metrics.packetsPerSec} Hz</div>
        </div>
        <div className="rounded-xl bg-slate-950/75 border border-white/8 py-2 px-1">
          <div className="text-[10px] text-slate-400">帧大小</div>
          <div
            className={`text-sm font-black ${
              rawCtrlBytes < 100 ? 'text-emerald-400' : 'text-amber-400'
            }`}
          >
            {metrics.avgPacketBytes || rawCtrlBytes} B
          </div>
        </div>
      </div>

      {/* Transport & sensor badge row */}
      <div className="flex items-center justify-between text-[11px] bg-slate-950/60 rounded-xl px-3 py-1.5 border border-white/6">
        <span className="inline-flex items-center gap-1 text-sky-300 font-semibold">
          <Zap className="h-3 w-3" />
          {metrics.transport === 'webrtc-udp'
            ? 'WebRTC DataChannel (UDP)'
            : metrics.transport === 'local-sim'
              ? 'BroadcastChannel (本机模拟)'
              : 'WebSocket (NoDelay)'}
        </span>
        <span className="text-slate-400">
          丢弃旧帧 <strong className="font-mono text-slate-200">{metrics.droppedLateFrames}</strong>
        </span>
      </div>

      {/* RTT sparkline with 80ms budget threshold */}
      <div>
        <div className="flex items-center justify-between text-[10px] text-slate-400 mb-1">
          <span>延迟波动曲线 (目标 &lt; 80ms)</span>
          <span className="font-mono">均值 {avgRtt !== null ? `${avgRtt}ms` : '--'}</span>
        </div>
        <svg
          viewBox={`0 0 ${sparkW} ${sparkH}`}
          className="w-full h-14 rounded-lg bg-slate-950/80 border border-slate-800/80"
        >
          <line
            x1="0"
            y1={targetY}
            x2={sparkW}
            y2={targetY}
            stroke="rgba(251,191,36,0.5)"
            strokeWidth="1"
            strokeDasharray="4 3"
          />
          <text x="4" y={Math.max(9, targetY - 2)} fontSize="7.5" fill="#fbbf24" fontFamily="monospace">
            80ms
          </text>
          {sparkPath && (
            <path d={sparkPath} fill="none" stroke="#34d399" strokeWidth="1.8" strokeLinejoin="round" />
          )}
        </svg>
      </div>

      {/* Live non-linear steering curve */}
      <div>
        <div className="flex items-center justify-between text-[10px] text-slate-400 mb-1">
          <span>
            非线性转向曲线 ·{' '}
            {steeringConfig.curveMode === 'center-sensitive'
              ? '中心灵敏/渐钝'
              : steeringConfig.curveMode === 'center-smooth'
                ? '中心柔和/渐锐'
                : '线性'}
          </span>
          <span className="font-mono">死区 {steeringConfig.deadzoneDeg}°</span>
        </div>
        <SteeringCurveChart
          config={steeringConfig}
          currentAngleDeg={metrics.peerMeta?.filteredAngleDeg ?? liveSteer * steeringConfig.maxAngleDeg}
          currentSteer={liveSteer}
          height={96}
        />
        <div className="flex items-center justify-between text-[10px] text-slate-400 mt-1">
          <span>传感器：{formatSensorLabel(metrics.peerMeta?.sensorSource ?? 'none')}</span>
          <span className="font-mono">EMA τ={steeringConfig.smoothingTauMs}ms</span>
        </div>
      </div>

      {/* Live raw JSON wire frames */}
      <div className="space-y-1.5">
        <div>
          <div className="flex justify-between text-[10px] text-slate-400 mb-0.5">
            <span>控制端 → 显示端 (上行)</span>
            <span className="font-mono text-emerald-400">{rawCtrlBytes} B</span>
          </div>
          <pre className="rounded-lg bg-slate-950/90 border border-white/8 px-2.5 py-1.5 font-mono text-[10px] text-amber-200 overflow-x-auto whitespace-nowrap">
            {rawCtrl}
          </pre>
        </div>
        <div>
          <div className="flex justify-between text-[10px] text-slate-400 mb-0.5">
            <span>显示端 → 控制端 (状态回传)</span>
            <span className="font-mono text-sky-300">{rawTel.length} B</span>
          </div>
          <pre className="rounded-lg bg-slate-950/90 border border-white/8 px-2.5 py-1.5 font-mono text-[10px] text-sky-200 overflow-x-auto whitespace-nowrap">
            {rawTel}
          </pre>
        </div>
      </div>
    </aside>
  );
};

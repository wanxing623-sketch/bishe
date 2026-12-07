import React, { useMemo } from 'react';
import type { SteeringConfig } from '@shared/protocol';
import { clamp } from '@shared/protocol';
import { sampleSteeringCurve } from '@shared/steeringMath';

interface SteeringCurveChartProps {
  config: SteeringConfig;
  currentAngleDeg?: number;
  currentSteer?: number;
  height?: number;
}

export const SteeringCurveChart: React.FC<SteeringCurveChartProps> = ({
  config,
  currentAngleDeg = 0,
  currentSteer = 0,
  height = 116,
}) => {
  const w = 220;
  const h = height;
  const pad = 12;
  const innerW = w - pad * 2;
  const innerH = h - pad * 2;

  const toX = (v: number) => pad + ((v + 1) * 0.5) * innerW;
  const toY = (v: number) => pad + ((1 - v) * 0.5) * innerH;

  const dzRatio = clamp(config.deadzoneDeg / Math.max(10, config.maxAngleDeg), 0, 0.4);

  const pathD = useMemo(() => {
    const pts = sampleSteeringCurve(config.curveMode, config.curveStrength, dzRatio, 56);
    return pts
      .map((p, i) => `${i === 0 ? 'M' : 'L'}${toX(p.x).toFixed(1)},${toY(p.y).toFixed(1)}`)
      .join(' ');
  }, [config.curveMode, config.curveStrength, dzRatio, innerW, innerH]);

  const inputNorm = clamp(
    (config.invertSteer ? -currentAngleDeg : currentAngleDeg) / Math.max(10, config.maxAngleDeg),
    -1,
    1
  );
  const dotX = toX(inputNorm);
  const dotY = toY(clamp(currentSteer, -1, 1));

  const dzLeft = toX(-dzRatio);
  const dzRight = toX(dzRatio);

  return (
    <svg
      viewBox={`0 0 ${w} ${h}`}
      className="w-full rounded-lg bg-slate-950/80 border border-slate-800/80"
      role="img"
      aria-label="转向映射曲线"
    >
      {/* Deadzone band */}
      {dzRatio > 0.005 && (
        <rect
          x={dzLeft}
          y={pad}
          width={Math.max(1, dzRight - dzLeft)}
          height={innerH}
          fill="rgba(251, 191, 36, 0.12)"
        />
      )}

      {/* Center axes */}
      <line x1={pad} y1={toY(0)} x2={w - pad} y2={toY(0)} stroke="#1e293b" strokeWidth="1" />
      <line x1={toX(0)} y1={pad} x2={toX(0)} y2={h - pad} stroke="#1e293b" strokeWidth="1" />

      {/* Linear reference diagonal */}
      <line
        x1={toX(-1)}
        y1={toY(-1)}
        x2={toX(1)}
        y2={toY(1)}
        stroke="#334155"
        strokeWidth="1"
        strokeDasharray="3 3"
      />

      {/* Active non-linear curve */}
      <path d={pathD} fill="none" stroke="#f97316" strokeWidth="2.4" strokeLinecap="round" />

      {/* Live crosshair & operating point */}
      <line
        x1={dotX}
        y1={toY(0)}
        x2={dotX}
        y2={dotY}
        stroke="rgba(249,115,22,0.45)"
        strokeWidth="1"
        strokeDasharray="2 2"
      />
      <circle cx={dotX} cy={dotY} r="5.5" fill="rgba(249,115,22,0.28)" />
      <circle cx={dotX} cy={dotY} r="3.2" fill="#fb923c" stroke="#fff" strokeWidth="1.1" />

      <text x={pad + 3} y={pad + 9} fontSize="8" fill="#64748b" fontFamily="monospace">
        +1.0 右
      </text>
      <text x={pad + 3} y={h - pad - 2} fontSize="8" fill="#64748b" fontFamily="monospace">
        -1.0 左
      </text>
      <text
        x={w - pad - 3}
        y={h - pad - 2}
        textAnchor="end"
        fontSize="8"
        fill="#64748b"
        fontFamily="monospace"
      >
        ±{config.maxAngleDeg}°
      </text>
    </svg>
  );
};

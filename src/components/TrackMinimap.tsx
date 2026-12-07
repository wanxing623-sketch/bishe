import React, { useMemo } from 'react';
import { getExamZoneMarkers } from '../game/drivingExam';
import { sampleTrackAtS, type TrackDefinition } from '../game/track';

export interface MinimapRivalDot {
  id: string;
  x: number;
  z: number;
  color: string;
}

interface TrackMinimapProps {
  track: TrackDefinition;
  carX: number;
  carZ: number;
  carHeading: number;
  player2?: { x: number; z: number; heading: number; color?: string } | null;
  rivals?: MinimapRivalDot[];
  size?: number;
  compactFooter?: boolean;
}

export const TrackMinimap: React.FC<TrackMinimapProps> = ({
  track,
  carX,
  carZ,
  carHeading,
  player2 = null,
  rivals = [],
  size = 152,
  compactFooter = false,
}) => {
  const pad = 16;
  const { pathD, startPt, examDots, scale, offsetX, offsetZ } = useMemo(() => {
    const { minX, maxX, minZ, maxZ } = track.bounds;
    const spanX = Math.max(1, maxX - minX);
    const spanZ = Math.max(1, maxZ - minZ);
    const s = (size - pad * 2) / Math.max(spanX, spanZ);
    const ox = (size - spanX * s) * 0.5 - minX * s;
    const oz = (size - spanZ * s) * 0.5 - minZ * s;

    const pts: string[] = [];
    for (let i = 0; i < track.samples.length; i += 4) {
      const sp = track.samples[i];
      const px = sp.x * s + ox;
      const py = sp.z * s + oz;
      pts.push(`${i === 0 ? 'M' : 'L'}${px.toFixed(1)},${py.toFixed(1)}`);
    }
    pts.push('Z');
    const st = track.samples[0];

    const markers =
      track.category === 'exam'
        ? getExamZoneMarkers(track.id).map((m) => {
            const sMid = ((m.progressStart + m.progressEnd) * 0.5) * track.totalLength;
            const sp = sampleTrackAtS(track, sMid);
            return {
              id: m.id,
              x: sp.x * s + ox,
              y: sp.z * s + oz,
              color: m.color,
            };
          })
        : [];

    return {
      pathD: pts.join(' '),
      startPt: { x: st.x * s + ox, y: st.z * s + oz },
      examDots: markers,
      scale: s,
      offsetX: ox,
      offsetZ: oz,
    };
  }, [track, size]);

  const cx = carX * scale + offsetX;
  const cy = carZ * scale + offsetZ;
  const angleDeg = (Math.atan2(Math.sin(carHeading), -Math.cos(carHeading)) * 180) / Math.PI;

  return (
    <div className="rounded-2xl bg-slate-950/66 backdrop-blur-md border border-white/12 p-2 shadow-xl">
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="block">
        <path
          d={pathD}
          fill="none"
          stroke="rgba(15, 23, 42, 0.88)"
          strokeWidth="10"
          strokeLinejoin="round"
        />
        <path
          d={pathD}
          fill="none"
          stroke={
            track.category === 'exam'
              ? 'rgba(52, 211, 153, 0.68)'
              : track.theme.isNight
                ? 'rgba(34, 211, 238, 0.65)'
                : 'rgba(226, 232, 240, 0.72)'
          }
          strokeWidth="5"
          strokeLinejoin="round"
        />

        {/* Driving exam station / traffic-light / quiz-gate dots */}
        {examDots.map((d) => (
          <circle
            key={d.id}
            cx={d.x.toFixed(1)}
            cy={d.y.toFixed(1)}
            r="3.2"
            fill={d.color}
            stroke="#0f172a"
            strokeWidth="1"
          />
        ))}

        <circle
          cx={startPt.x}
          cy={startPt.y}
          r="4.2"
          fill="#f8fafc"
          stroke="#0f172a"
          strokeWidth="1.5"
        />

        {/* AI rival / traffic dots */}
        {rivals.map((r) => (
          <circle
            key={r.id}
            cx={(r.x * scale + offsetX).toFixed(1)}
            cy={(r.z * scale + offsetZ).toFixed(1)}
            r="3.6"
            fill={r.color}
            stroke="#0f172a"
            strokeWidth="1.2"
          />
        ))}

        {/* Player 2 arrow (cyan) in 2-player split-screen mode */}
        {player2 && (
          <g
            transform={`translate(${(player2.x * scale + offsetX).toFixed(1)}, ${(player2.z * scale + offsetZ).toFixed(1)}) rotate(${((Math.atan2(Math.sin(player2.heading), -Math.cos(player2.heading)) * 180) / Math.PI).toFixed(1)})`}
          >
            <circle r="7.2" fill="rgba(6, 182, 212, 0.3)" />
            <polygon
              points="0,-6.2 4.6,5.0 0,2.7 -4.6,5.0"
              fill={player2.color ?? '#06b6d4'}
              stroke="#fff"
              strokeWidth="1"
            />
          </g>
        )}

        {/* Player 1 arrow on top */}
        <g transform={`translate(${cx.toFixed(1)}, ${cy.toFixed(1)}) rotate(${angleDeg.toFixed(1)})`}>
          <circle r="7.5" fill="rgba(249, 115, 22, 0.28)" />
          <polygon
            points="0,-6.5 4.8,5.2 0,2.8 -4.8,5.2"
            fill="#f97316"
            stroke="#fff"
            strokeWidth="1"
          />
        </g>
      </svg>
      {!compactFooter && (
        <div className="flex items-center justify-between px-1.5 -mt-1 text-[10px] font-semibold tracking-wider text-slate-300/90">
          <span className="truncate">{track.name}</span>
          <span className="font-mono text-slate-400">{(track.totalLength / 1000).toFixed(2)} km</span>
        </div>
      )}
    </div>
  );
};

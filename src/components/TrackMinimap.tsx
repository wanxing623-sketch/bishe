import React, { useMemo } from 'react';
import type { TrackDefinition } from '../game/track';

interface TrackMinimapProps {
  track: TrackDefinition;
  carX: number;
  carZ: number;
  carHeading: number;
  size?: number;
}

export const TrackMinimap: React.FC<TrackMinimapProps> = ({
  track,
  carX,
  carZ,
  carHeading,
  size = 148,
}) => {
  const pad = 16;
  const { pathD, startPt, scale, offsetX, offsetZ } = useMemo(() => {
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
    return {
      pathD: pts.join(' '),
      startPt: { x: st.x * s + ox, y: st.z * s + oz },
      scale: s,
      offsetX: ox,
      offsetZ: oz,
    };
  }, [track, size]);

  const cx = carX * scale + offsetX;
  const cy = carZ * scale + offsetZ;
  // Forward in XZ is (sin(h), cos(h)). On SVG where +X is right and +Y is down (+Z):
  // Default arrow triangle points UP (0, -1). Angle to (sin(h), cos(h)) in SVG CW degrees:
  const angleDeg = (Math.atan2(Math.sin(carHeading), -Math.cos(carHeading)) * 180) / Math.PI;

  return (
    <div className="rounded-2xl bg-slate-950/62 backdrop-blur-md border border-white/12 p-2 shadow-xl">
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="block">
        {/* Track outer halo */}
        <path
          d={pathD}
          fill="none"
          stroke="rgba(15, 23, 42, 0.85)"
          strokeWidth="10"
          strokeLinejoin="round"
        />
        {/* Track tarmac */}
        <path
          d={pathD}
          fill="none"
          stroke="rgba(226, 232, 240, 0.72)"
          strokeWidth="5"
          strokeLinejoin="round"
        />
        {/* Start / Finish gate marker */}
        <circle cx={startPt.x} cy={startPt.y} r="4.2" fill="#f8fafc" stroke="#0f172a" strokeWidth="1.5" />
        {/* Player arrow */}
        <g transform={`translate(${cx.toFixed(1)}, ${cy.toFixed(1)}) rotate(${angleDeg.toFixed(1)})`}>
          <circle r="7.5" fill="rgba(249, 115, 22, 0.28)" />
          <polygon points="0,-6.5 4.8,5.2 0,2.8 -4.8,5.2" fill="#f97316" stroke="#fff" strokeWidth="1" />
        </g>
      </svg>
      <div className="flex items-center justify-between px-1.5 -mt-1 text-[10px] font-semibold tracking-wider text-slate-300/90 uppercase">
        <span>{track.name}</span>
        <span className="font-mono text-slate-400">{(track.totalLength / 1000).toFixed(2)} km</span>
      </div>
    </div>
  );
};

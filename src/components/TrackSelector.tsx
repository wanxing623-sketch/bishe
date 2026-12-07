import React, { useMemo } from 'react';
import { Car, Flag, Map as MapIcon, Users } from 'lucide-react';
import { getAllTrackSummaries, type TrackDefinition, type TrackId } from '../game/track';

interface TrackSelectorProps {
  selectedTrackId: TrackId;
  aiCount: number;
  compact?: boolean;
  onSelectTrack: (trackId: TrackId) => void;
  onChangeAiCount: (count: number) => void;
}

function buildSilhouettePath(track: TrackDefinition, w: number, h: number, pad = 7): string {
  const { minX, maxX, minZ, maxZ } = track.bounds;
  const spanX = Math.max(1, maxX - minX);
  const spanZ = Math.max(1, maxZ - minZ);
  const s = Math.min((w - pad * 2) / spanX, (h - pad * 2) / spanZ);
  const ox = (w - spanX * s) * 0.5 - minX * s;
  const oz = (h - spanZ * s) * 0.5 - minZ * s;

  const parts: string[] = [];
  for (let i = 0; i < track.samples.length; i += 8) {
    const sp = track.samples[i];
    parts.push(`${i === 0 ? 'M' : 'L'}${(sp.x * s + ox).toFixed(1)},${(sp.z * s + oz).toFixed(1)}`);
  }
  parts.push('Z');
  return parts.join(' ');
}

const AI_COUNT_OPTIONS = [
  { count: 0, label: '单人计时' },
  { count: 2, label: '2 辆 AI' },
  { count: 4, label: '4 辆 AI' },
  { count: 5, label: '5 辆 AI' },
];

export const TrackSelector: React.FC<TrackSelectorProps> = ({
  selectedTrackId,
  aiCount,
  compact = false,
  onSelectTrack,
  onChangeAiCount,
}) => {
  const tracks = useMemo(() => getAllTrackSummaries(), []);
  const activeTrack = tracks.find((t) => t.id === selectedTrackId) ?? tracks[0];

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex items-center gap-1.5 text-[11px] font-bold text-slate-200">
          <MapIcon className="h-3.5 w-3.5 text-orange-400" />
          <span>选择赛道地图</span>
          <span className="text-slate-500 font-normal">({tracks.length} 张主题赛道)</span>
        </div>

        {/* AI opponents count selector */}
        <div className="inline-flex items-center gap-1 rounded-xl bg-slate-950/85 border border-white/10 p-0.5">
          <span className="inline-flex items-center gap-1 px-1.5 text-[10px] text-slate-400">
            <Users className="h-3 w-3" />
            <span>对手</span>
          </span>
          {AI_COUNT_OPTIONS.map((opt) => {
            const active = aiCount === opt.count;
            return (
              <button
                key={opt.count}
                type="button"
                onClick={() => onChangeAiCount(opt.count)}
                className={`rounded-lg px-2 py-0.5 text-[10px] font-bold transition cursor-pointer ${
                  active
                    ? 'bg-orange-500 text-slate-950 shadow-sm'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Track grid */}
      <div className={`grid gap-2 ${compact ? 'grid-cols-2 sm:grid-cols-4' : 'grid-cols-1 sm:grid-cols-2'}`}>
        {tracks.map((tr) => {
          const active = tr.id === selectedTrackId;
          const svgPath = buildSilhouettePath(tr, 54, 42, 6);
          return (
            <button
              key={tr.id}
              type="button"
              onClick={() => onSelectTrack(tr.id)}
              className={`group relative text-left rounded-2xl border overflow-hidden transition cursor-pointer ${
                compact ? 'p-2.5' : 'p-3.5'
              } ${
                active
                  ? 'bg-white/11 border-orange-400/75 shadow-[0_0_22px_rgba(249,115,22,0.18)]'
                  : 'bg-slate-900/72 border-white/8 hover:border-white/22 hover:bg-slate-900'
              }`}
            >
              {/* Theme top sky gradient strip */}
              <div
                className="absolute top-0 inset-x-0 h-1"
                style={{
                  background: `linear-gradient(90deg, ${tr.theme.skyTop}, ${tr.theme.skyHorizon}, ${tr.theme.bannerAccent})`,
                }}
              />

              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="text-xs font-extrabold text-white truncate">{tr.name}</span>
                  </div>
                  <div className="text-[10px] font-mono text-slate-400 mt-0.5">
                    {(tr.totalLength / 1000).toFixed(2)} km · {tr.difficulty}
                  </div>
                </div>
                <svg
                  width="54"
                  height="42"
                  viewBox="0 0 54 42"
                  className="shrink-0 rounded-lg bg-slate-950/75 border border-white/8"
                >
                  <path
                    d={svgPath}
                    fill="none"
                    stroke={active ? tr.theme.uiAccent : '#94a3b8'}
                    strokeWidth="2.8"
                    strokeLinejoin="round"
                  />
                </svg>
              </div>

              {!compact && (
                <p className="text-[11px] text-slate-400 mt-2 leading-snug">{tr.description}</p>
              )}

              <div className="mt-1.5 flex items-center justify-between gap-1 text-[10px]">
                <span
                  className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 font-semibold ${
                    tr.defaultAiCount > 0
                      ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-400/25'
                      : 'bg-sky-500/15 text-sky-300 border border-sky-400/25'
                  }`}
                >
                  {tr.defaultAiCount > 0 ? (
                    <>
                      <Car className="h-2.5 w-2.5" />
                      <span>{tr.defaultAiCount} 车竞速</span>
                    </>
                  ) : (
                    <>
                      <Flag className="h-2.5 w-2.5" />
                      <span>单人计时</span>
                    </>
                  )}
                </span>
                {tr.theme.isNight && (
                  <span className="rounded-md bg-fuchsia-500/18 border border-fuchsia-400/30 px-1.5 py-0.5 text-[9px] font-bold text-fuchsia-200">
                    夜赛
                  </span>
                )}
              </div>
            </button>
          );
        })}
      </div>

      {compact && (
        <div className="text-[11px] text-slate-400 flex items-center justify-between px-0.5">
          <span className="truncate">{activeTrack.description}</span>
          <span className="shrink-0 font-mono text-[10px] text-slate-500 ml-2">
            路宽 {(activeTrack.halfRoadWidth * 2).toFixed(1)}m
          </span>
        </div>
      )}
    </div>
  );
};

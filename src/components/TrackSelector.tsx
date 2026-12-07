import React, { useMemo } from 'react';
import { Car, Flag, GraduationCap, Map as MapIcon, Mountain, Users } from 'lucide-react';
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
  const raceTracks = useMemo(() => tracks.filter((t) => t.category === 'race'), [tracks]);
  const examTracks = useMemo(() => tracks.filter((t) => t.category === 'exam'), [tracks]);
  const activeTrack = tracks.find((t) => t.id === selectedTrackId) ?? tracks[0];

  const renderCard = (tr: TrackDefinition) => {
    const active = tr.id === selectedTrackId;
    const isExam = tr.category === 'exam';
    const svgPath = buildSilhouettePath(tr, 52, 38, 5);
    return (
      <button
        key={tr.id}
        type="button"
        onClick={() => onSelectTrack(tr.id)}
        className={`group relative text-left rounded-2xl border overflow-hidden transition cursor-pointer ${
          compact ? 'p-2.5' : 'p-3'
        } ${
          active
            ? isExam
              ? 'bg-emerald-500/14 border-emerald-400/75 shadow-[0_0_20px_rgba(16,185,129,0.2)]'
              : 'bg-white/11 border-orange-400/75 shadow-[0_0_20px_rgba(249,115,22,0.18)]'
            : 'bg-slate-900/72 border-white/8 hover:border-white/22 hover:bg-slate-900'
        }`}
      >
        <div
          className="absolute top-0 inset-x-0 h-1"
          style={{
            background: `linear-gradient(90deg, ${tr.theme.skyTop}, ${tr.theme.skyHorizon}, ${tr.theme.bannerAccent})`,
          }}
        />
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="text-xs font-extrabold text-white truncate">{tr.name}</div>
            <div className="text-[10px] font-mono text-slate-400 mt-0.5">
              {(tr.totalLength / 1000).toFixed(2)} km · {isExam ? `${tr.passingScore}分过` : `坡${tr.maxSlopePct.toFixed(0)}%`}
            </div>
          </div>
          <svg
            width="52"
            height="38"
            viewBox="0 0 52 38"
            className="shrink-0 rounded-lg bg-slate-950/60 border border-white/8"
          >
            <path
              d={svgPath}
              fill="none"
              stroke={active ? (isExam ? '#34d399' : tr.theme.bannerAccent) : '#94a3b8'}
              strokeWidth="2.4"
              strokeLinejoin="round"
            />
          </svg>
        </div>
        {!compact && (
          <div className="mt-1.5 flex items-center justify-between text-[10px] text-slate-400">
            <span className="truncate">{tr.subtitle}</span>
            <span className="inline-flex items-center gap-0.5 font-mono text-amber-300/90 shrink-0 ml-1">
              <Mountain className="h-2.5 w-2.5" />
              Δ{Math.round(tr.maxY - tr.minY)}m
            </span>
          </div>
        )}
      </button>
    );
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex items-center gap-1.5 text-[11px] font-bold text-slate-200">
          <MapIcon className="h-3.5 w-3.5 text-orange-400" />
          <span>快速切换地图</span>
          <span className="text-slate-500 font-normal">({raceTracks.length} 竞速 + {examTracks.length} 驾考)</span>
        </div>

        {activeTrack.category === 'race' && (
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
        )}
      </div>

      {/* Racing Tracks */}
      <div className="space-y-1.5">
        <div className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-orange-300">
          <Flag className="h-3 w-3" />
          <span>竞速赛道（含真实上下坡）</span>
        </div>
        <div className={`grid gap-2 ${compact ? 'grid-cols-2 sm:grid-cols-4' : 'grid-cols-1 sm:grid-cols-2'}`}>
          {raceTracks.map(renderCard)}
        </div>
      </div>

      {/* Driving License Exam Tracks */}
      <div className="space-y-1.5">
        <div className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-emerald-300">
          <GraduationCap className="h-3 w-3" />
          <span>驾照考试练习（科目二 / 科目三 / 科目四）</span>
        </div>
        <div className={`grid gap-2 ${compact ? 'grid-cols-1 sm:grid-cols-3' : 'grid-cols-1 sm:grid-cols-3'}`}>
          {examTracks.map(renderCard)}
        </div>
      </div>

      {/* Selected description footer */}
      <div className="flex items-center justify-between gap-2 rounded-xl bg-slate-950/75 border border-white/8 px-3 py-2 text-[11px] text-slate-300">
        <span className="inline-flex items-center gap-1.5 truncate">
          <Car className="h-3.5 w-3.5 text-orange-400 shrink-0" />
          <span className="font-bold text-white shrink-0">{activeTrack.name}：</span>
          <span className="truncate text-slate-400">{activeTrack.description}</span>
        </span>
      </div>
    </div>
  );
};

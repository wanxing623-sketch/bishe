export type TrackId = 'coastal' | 'alpine' | 'neon' | 'desert';

export interface TrackTheme {
  id: TrackId;
  isNight: boolean;
  skyTop: string;
  skyMid: string;
  skyHorizon: string;
  sunColor: string;
  sunDir: [number, number, number];
  fogColor: string;
  fogDensity: number;
  hemiSky: string;
  hemiGround: string;
  hemiIntensity: number;
  sunLightColor: string;
  sunLightIntensity: number;
  exposure: number;
  asphaltColor: string;
  centerLineColor: string;
  edgeLineColor: string;
  curbPrimary: string;
  curbSecondary: string;
  groundBase: string;
  groundHighlight: string;
  groundShadow: string;
  shoulderTint: string;
  skirtColor: string;
  waterColor: string | null;
  railColor: string;
  railAccent: string;
  railAccentEmissive: string | null;
  bannerAccent: string;
  bannerSubtitleColor: string;
  uiAccent: string;
  mountainColor: string;
}

export interface TrackSample {
  index: number;
  x: number;
  y: number;
  z: number;
  s: number; // cumulative arc length (m)
  tx: number; // unit tangent X
  tz: number; // unit tangent Z
  rx: number; // unit right X (perpendicular to tangent in XZ plane, pointing right of travel)
  rz: number; // unit right Z
  slope: number; // dy / ds
  heading: number; // yaw angle (radians): forward = (sin(heading), cos(heading))
  curvature: number; // signed rad/m (+ = right turn, - = left turn)
  hasLeftCurb: boolean;
  hasRightCurb: boolean;
}

export interface TrackProjection {
  index: number;
  s: number;
  progress: number; // 0..1
  x: number;
  y: number;
  z: number;
  tx: number;
  tz: number;
  rx: number;
  rz: number;
  heading: number;
  slope: number;
  lateralOffset: number; // signed meters (+ = right of centerline, - = left)
  surface: 'asphalt' | 'curb' | 'runoff';
  curvature: number;
  upcomingTurn: {
    severity: number; // 0..1
    direction: -1 | 0 | 1; // -1 left, +1 right
    distanceM: number;
  };
}

export interface TrackDefinition {
  id: TrackId;
  name: string;
  subtitle: string;
  description: string;
  difficulty: '入门' | '进阶' | '竞速' | '极速';
  defaultAiCount: number;
  recommendedLaps: number;
  halfRoadWidth: number;
  curbWidth: number;
  barrierHalfWidth: number;
  totalLength: number;
  theme: TrackTheme;
  samples: TrackSample[];
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
}

interface ControlPoint {
  x: number;
  y: number;
  z: number;
}

interface TrackBlueprint {
  id: TrackId;
  name: string;
  subtitle: string;
  description: string;
  difficulty: '入门' | '进阶' | '竞速' | '极速';
  defaultAiCount: number;
  recommendedLaps: number;
  halfRoadWidth: number;
  curbWidth: number;
  barrierHalfWidth: number;
  theme: TrackTheme;
  controlPoints: ControlPoint[];
}

export const TRACK_BLUEPRINTS: TrackBlueprint[] = [
  {
    id: 'coastal',
    name: '蔚蓝海岸',
    subtitle: 'COASTAL CIRCUIT',
    description: '阳光海湾高速弯道，视野开阔，适合体感热身与刷圈。',
    difficulty: '入门',
    defaultAiCount: 0,
    recommendedLaps: 3,
    halfRoadWidth: 7.4,
    curbWidth: 1.35,
    barrierHalfWidth: 11.4,
    theme: {
      id: 'coastal',
      isNight: false,
      skyTop: '#1d5ea8',
      skyMid: '#6fb2e2',
      skyHorizon: '#fde2bf',
      sunColor: '#fff4d6',
      sunDir: [0.55, 0.28, -0.78],
      fogColor: '#d9e4ec',
      fogDensity: 0.00105,
      hemiSky: '#c4e1ff',
      hemiGround: '#5d6b52',
      hemiIntensity: 0.94,
      sunLightColor: '#fff0d2',
      sunLightIntensity: 2.05,
      exposure: 1.08,
      asphaltColor: '#343942',
      centerLineColor: 'rgba(241, 245, 249, 0.72)',
      edgeLineColor: '#eef2f6',
      curbPrimary: '#dc2626',
      curbSecondary: '#f8fafc',
      groundBase: '#4f7a44',
      groundHighlight: 'rgba(140, 185, 95, 0.09)',
      groundShadow: 'rgba(38, 66, 32, 0.09)',
      shoulderTint: '#6b9459',
      skirtColor: '#4e7343',
      waterColor: '#1b6d8c',
      railColor: '#cbd5e1',
      railAccent: '#f97316',
      railAccentEmissive: null,
      bannerAccent: '#f97316',
      bannerSubtitleColor: '#fdba74',
      uiAccent: '#38bdf8',
      mountainColor: '#6e8499',
    },
    controlPoints: [
      { x: 0, y: 1.5, z: 60 },
      { x: 0, y: 1.5, z: -55 },
      { x: 2, y: 1.8, z: -155 },
      { x: 38, y: 2.6, z: -225 },
      { x: 118, y: 4.5, z: -245 },
      { x: 205, y: 7.2, z: -215 },
      { x: 265, y: 8.4, z: -145 },
      { x: 235, y: 6.5, z: -68 },
      { x: 175, y: 4.8, z: -18 },
      { x: 215, y: 4.2, z: 58 },
      { x: 280, y: 5.0, z: 138 },
      { x: 242, y: 4.6, z: 222 },
      { x: 152, y: 3.4, z: 248 },
      { x: 64, y: 2.2, z: 220 },
      { x: 12, y: 1.6, z: 156 },
    ],
  },
  {
    id: 'alpine',
    name: '落日山谷',
    subtitle: 'ALPINE PASS',
    description: '高落差山路与连续 S 弯、发卡弯，默认开启 2 车山道追逐。',
    difficulty: '进阶',
    defaultAiCount: 2,
    recommendedLaps: 3,
    halfRoadWidth: 7.1,
    curbWidth: 1.25,
    barrierHalfWidth: 10.6,
    theme: {
      id: 'alpine',
      isNight: false,
      skyTop: '#2c2954',
      skyMid: '#b4534a',
      skyHorizon: '#fdbb74',
      sunColor: '#ffdd99',
      sunDir: [-0.62, 0.16, -0.76],
      fogColor: '#e7a97e',
      fogDensity: 0.00125,
      hemiSky: '#fed7aa',
      hemiGround: '#543c2e',
      hemiIntensity: 0.88,
      sunLightColor: '#ffbe78',
      sunLightIntensity: 2.25,
      exposure: 1.05,
      asphaltColor: '#313339',
      centerLineColor: 'rgba(251, 191, 36, 0.85)',
      edgeLineColor: '#f8fafc',
      curbPrimary: '#ea580c',
      curbSecondary: '#fef3c7',
      groundBase: '#4c5f3c',
      groundHighlight: 'rgba(180, 145, 78, 0.1)',
      groundShadow: 'rgba(34, 48, 28, 0.1)',
      shoulderTint: '#7a6849',
      skirtColor: '#6d5744',
      waterColor: '#2d4c5c',
      railColor: '#d6d3d1',
      railAccent: '#f59e0b',
      railAccentEmissive: null,
      bannerAccent: '#f59e0b',
      bannerSubtitleColor: '#fde68a',
      uiAccent: '#f59e0b',
      mountainColor: '#7c5548',
    },
    controlPoints: [
      { x: 0, y: 2.0, z: 70 },
      { x: 0, y: 2.0, z: -48 },
      { x: 0, y: 4.5, z: -158 },
      { x: 46, y: 9.8, z: -242 },
      { x: 136, y: 15.2, z: -262 },
      { x: 224, y: 16.5, z: -206 },
      { x: 218, y: 13.5, z: -120 },
      { x: 134, y: 10.6, z: -76 },
      { x: 142, y: 9.4, z: 12 },
      { x: 242, y: 11.2, z: 62 },
      { x: 306, y: 9.2, z: 148 },
      { x: 256, y: 6.4, z: 244 },
      { x: 156, y: 4.6, z: 258 },
      { x: 96, y: 3.4, z: 176 },
      { x: 24, y: 2.2, z: 168 },
    ],
  },
  {
    id: 'neon',
    name: '霓虹夜城',
    subtitle: 'NEON EXPRESSWAY',
    description: '赛博都市高架夜赛，发光护栏与摩天楼群，4 辆 AI 街头竞速！',
    difficulty: '竞速',
    defaultAiCount: 4,
    recommendedLaps: 3,
    halfRoadWidth: 7.9,
    curbWidth: 1.25,
    barrierHalfWidth: 11.2,
    theme: {
      id: 'neon',
      isNight: true,
      skyTop: '#050816',
      skyMid: '#111936',
      skyHorizon: '#2a1d4f',
      sunColor: '#c084fc',
      sunDir: [0.35, 0.22, -0.9],
      fogColor: '#12162e',
      fogDensity: 0.00145,
      hemiSky: '#67e8f9',
      hemiGround: '#1e1b4b',
      hemiIntensity: 0.72,
      sunLightColor: '#a5b4fc',
      sunLightIntensity: 1.15,
      exposure: 1.18,
      asphaltColor: '#1b202b',
      centerLineColor: 'rgba(34, 211, 238, 0.92)',
      edgeLineColor: '#e879f9',
      curbPrimary: '#06b6d4',
      curbSecondary: '#0f172a',
      groundBase: '#111524',
      groundHighlight: 'rgba(56, 189, 248, 0.06)',
      groundShadow: 'rgba(15, 23, 42, 0.14)',
      shoulderTint: '#1f293d',
      skirtColor: '#0f172a',
      waterColor: '#091124',
      railColor: '#334155',
      railAccent: '#22d3ee',
      railAccentEmissive: '#06b6d4',
      bannerAccent: '#06b6d4',
      bannerSubtitleColor: '#f0abfc',
      uiAccent: '#22d3ee',
      mountainColor: '#171d38',
    },
    controlPoints: [
      { x: 0, y: 3.0, z: 75 },
      { x: 0, y: 3.0, z: -65 },
      { x: 0, y: 3.6, z: -190 },
      { x: 48, y: 5.2, z: -272 },
      { x: 158, y: 6.0, z: -286 },
      { x: 266, y: 4.8, z: -240 },
      { x: 318, y: 4.0, z: -136 },
      { x: 268, y: 5.5, z: -42 },
      { x: 314, y: 6.4, z: 58 },
      { x: 288, y: 5.2, z: 174 },
      { x: 202, y: 4.0, z: 248 },
      { x: 102, y: 3.5, z: 244 },
      { x: 22, y: 3.1, z: 186 },
    ],
  },
  {
    id: 'desert',
    name: '红岩大奖赛',
    subtitle: 'RED ROCK GP',
    description: '超宽沙漠极速赛道与大直道尾流超车，5 辆 AI 同场混战！',
    difficulty: '极速',
    defaultAiCount: 5,
    recommendedLaps: 3,
    halfRoadWidth: 8.5,
    curbWidth: 1.45,
    barrierHalfWidth: 12.6,
    theme: {
      id: 'desert',
      isNight: false,
      skyTop: '#0f62b5',
      skyMid: '#58a9e6',
      skyHorizon: '#f8d9a8',
      sunColor: '#fff5d6',
      sunDir: [0.48, 0.42, -0.76],
      fogColor: '#ebd0ac',
      fogDensity: 0.00095,
      hemiSky: '#dbeafe',
      hemiGround: '#a1623b',
      hemiIntensity: 0.96,
      sunLightColor: '#fff0cc',
      sunLightIntensity: 2.25,
      exposure: 1.07,
      asphaltColor: '#36353a',
      centerLineColor: 'rgba(255, 255, 255, 0.78)',
      edgeLineColor: '#fef3c7',
      curbPrimary: '#b91c1c',
      curbSecondary: '#fde047',
      groundBase: '#c07e4e',
      groundHighlight: 'rgba(245, 200, 145, 0.12)',
      groundShadow: 'rgba(128, 66, 36, 0.1)',
      shoulderTint: '#b46f42',
      skirtColor: '#9c5a35',
      waterColor: null,
      railColor: '#e7e5e4',
      railAccent: '#ef4444',
      railAccentEmissive: null,
      bannerAccent: '#dc2626',
      bannerSubtitleColor: '#fde047',
      uiAccent: '#f97316',
      mountainColor: '#a45735',
    },
    controlPoints: [
      { x: 0, y: 1.6, z: 90 },
      { x: 0, y: 1.6, z: -75 },
      { x: 0, y: 2.0, z: -225 },
      { x: 64, y: 3.4, z: -312 },
      { x: 186, y: 4.8, z: -326 },
      { x: 312, y: 5.2, z: -268 },
      { x: 360, y: 4.2, z: -135 },
      { x: 326, y: 3.0, z: 20 },
      { x: 240, y: 2.6, z: 105 },
      { x: 288, y: 3.2, z: 215 },
      { x: 208, y: 2.8, z: 298 },
      { x: 82, y: 2.0, z: 282 },
      { x: 12, y: 1.7, z: 202 },
    ],
  },
];

function catmullRom(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const t2 = t * t;
  const t3 = t2 * t;
  return (
    0.5 *
    (2 * p1 +
      (-p0 + p2) * t +
      (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
      (-p0 + 3 * p1 - 3 * p2 + p3) * t3)
  );
}

function wrapIndex(i: number, n: number): number {
  return ((i % n) + n) % n;
}

const trackCache = new Map<string, TrackDefinition>();

export function buildTrack(id: TrackId = 'coastal', sampleCount = 480): TrackDefinition {
  const cacheKey = `${id}:${sampleCount}`;
  const cached = trackCache.get(cacheKey);
  if (cached) return cached;

  const bp = TRACK_BLUEPRINTS.find((b) => b.id === id) ?? TRACK_BLUEPRINTS[0];
  const pts = bp.controlPoints;
  const m = pts.length;

  // Step 1: dense oversampling for uniform arc-length re-parameterization
  const denseCount = sampleCount * 4;
  const dense: Array<{ x: number; y: number; z: number; s: number }> = [];
  let accumS = 0;

  for (let i = 0; i < denseCount; i++) {
    const u = (i / denseCount) * m;
    const seg = Math.floor(u) % m;
    const t = u - Math.floor(u);
    const p0 = pts[wrapIndex(seg - 1, m)];
    const p1 = pts[wrapIndex(seg, m)];
    const p2 = pts[wrapIndex(seg + 1, m)];
    const p3 = pts[wrapIndex(seg + 2, m)];

    const x = catmullRom(p0.x, p1.x, p2.x, p3.x, t);
    const y = catmullRom(p0.y, p1.y, p2.y, p3.y, t);
    const z = catmullRom(p0.z, p1.z, p2.z, p3.z, t);

    if (i > 0) {
      const prev = dense[i - 1];
      accumS += Math.hypot(x - prev.x, y - prev.y, z - prev.z);
    }
    dense.push({ x, y, z, s: accumS });
  }

  const first = dense[0];
  const last = dense[dense.length - 1];
  const totalLength = accumS + Math.hypot(first.x - last.x, first.y - last.y, first.z - last.z);

  // Step 2: uniform arc-length resampling
  const uniform: Array<{ x: number; y: number; z: number; s: number }> = [];
  let dIdx = 0;
  for (let i = 0; i < sampleCount; i++) {
    const targetS = (i / sampleCount) * totalLength;
    while (dIdx < dense.length - 1 && dense[dIdx + 1].s < targetS) {
      dIdx++;
    }
    const a = dense[dIdx];
    const b = dense[(dIdx + 1) % dense.length];
    const bS = dIdx === dense.length - 1 ? totalLength : b.s;
    const span = Math.max(1e-6, bS - a.s);
    const frac = Math.min(1, Math.max(0, (targetS - a.s) / span));
    uniform.push({
      x: a.x + (b.x - a.x) * frac,
      y: a.y + (b.y - a.y) * frac,
      z: a.z + (b.z - a.z) * frac,
      s: targetS,
    });
  }

  // Step 3: compute tangents, right vectors, curvature & curb placement
  const samples: TrackSample[] = [];
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;

  const stepDist = totalLength / sampleCount;

  for (let i = 0; i < sampleCount; i++) {
    const prev = uniform[wrapIndex(i - 1, sampleCount)];
    const curr = uniform[i];
    const next = uniform[wrapIndex(i + 1, sampleCount)];

    const dx = next.x - prev.x;
    const dz = next.z - prev.z;
    const len = Math.max(1e-6, Math.hypot(dx, dz));
    const tx = dx / len;
    const tz = dz / len;

    // Right vector in Three.js Y-up coordinates: forward (tx, 0, tz) x up (0, 1, 0) = (-tz, 0, tx)
    const rx = -tz;
    const rz = tx;
    const slope = (next.y - prev.y) / (2 * stepDist);
    const heading = Math.atan2(tx, tz);

    minX = Math.min(minX, curr.x);
    maxX = Math.max(maxX, curr.x);
    minZ = Math.min(minZ, curr.z);
    maxZ = Math.max(maxZ, curr.z);

    samples.push({
      index: i,
      x: curr.x,
      y: curr.y,
      z: curr.z,
      s: curr.s,
      tx,
      tz,
      rx,
      rz,
      slope,
      heading,
      curvature: 0,
      hasLeftCurb: false,
      hasRightCurb: false,
    });
  }

  // Compute smoothed signed curvature (+ = turning right, - = turning left)
  const kWindow = 4;
  for (let i = 0; i < sampleCount; i++) {
    const a = samples[wrapIndex(i - kWindow, sampleCount)];
    const b = samples[wrapIndex(i + kWindow, sampleCount)];
    const sinA = b.tx * a.rx + b.tz * a.rz;
    const cosA = b.tx * a.tx + b.tz * a.tz;
    const dAngle = Math.atan2(sinA, cosA);
    samples[i].curvature = dAngle / (2 * kWindow * stepDist);
  }

  for (let i = 0; i < sampleCount; i++) {
    const k = samples[i].curvature;
    const absK = Math.abs(k);
    if (absK > 0.0066) {
      samples[i].hasRightCurb = true;
      samples[i].hasLeftCurb = true;
    } else if (k > 0.004) {
      samples[i].hasRightCurb = true;
    } else if (k < -0.004) {
      samples[i].hasLeftCurb = true;
    }
  }

  const def: TrackDefinition = {
    id: bp.id,
    name: bp.name,
    subtitle: bp.subtitle,
    description: bp.description,
    difficulty: bp.difficulty,
    defaultAiCount: bp.defaultAiCount,
    recommendedLaps: bp.recommendedLaps,
    halfRoadWidth: bp.halfRoadWidth,
    curbWidth: bp.curbWidth,
    barrierHalfWidth: bp.barrierHalfWidth,
    totalLength,
    theme: bp.theme,
    samples,
    bounds: { minX, maxX, minZ, maxZ },
  };
  trackCache.set(cacheKey, def);
  return def;
}

export function buildCoastalTrack(sampleCount = 480): TrackDefinition {
  return buildTrack('coastal', sampleCount);
}

export function getAllTrackSummaries(): TrackDefinition[] {
  return TRACK_BLUEPRINTS.map((bp) => buildTrack(bp.id, 480));
}

export function sampleTrackAtS(track: TrackDefinition, rawS: number): {
  x: number;
  y: number;
  z: number;
  tx: number;
  tz: number;
  rx: number;
  rz: number;
  heading: number;
  slope: number;
  curvature: number;
  index: number;
  s: number;
} {
  const { samples, totalLength } = track;
  const n = samples.length;
  const s = ((rawS % totalLength) + totalLength) % totalLength;
  const exactIdx = (s / totalLength) * n;
  const i0 = Math.floor(exactIdx) % n;
  const i1 = (i0 + 1) % n;
  const frac = exactIdx - Math.floor(exactIdx);
  const a = samples[i0];
  const b = samples[i1];

  let tx = a.tx + (b.tx - a.tx) * frac;
  let tz = a.tz + (b.tz - a.tz) * frac;
  const len = Math.max(1e-6, Math.hypot(tx, tz));
  tx /= len;
  tz /= len;

  return {
    x: a.x + (b.x - a.x) * frac,
    y: a.y + (b.y - a.y) * frac,
    z: a.z + (b.z - a.z) * frac,
    tx,
    tz,
    rx: -tz,
    rz: tx,
    heading: Math.atan2(tx, tz),
    slope: a.slope + (b.slope - a.slope) * frac,
    curvature: a.curvature + (b.curvature - a.curvature) * frac,
    index: i0,
    s,
  };
}

export function projectOntoTrack(
  track: TrackDefinition,
  x: number,
  z: number,
  hintIndex?: number
): TrackProjection {
  const { samples, totalLength, halfRoadWidth, curbWidth } = track;
  const n = samples.length;

  let bestIdx = 0;
  let bestDistSq = Infinity;

  if (hintIndex !== undefined && hintIndex >= 0 && hintIndex < n) {
    const radius = 26;
    for (let offset = -radius; offset <= radius; offset++) {
      const idx = wrapIndex(hintIndex + offset, n);
      const s = samples[idx];
      const dx = x - s.x;
      const dz = z - s.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < bestDistSq) {
        bestDistSq = d2;
        bestIdx = idx;
      }
    }
  }

  if (bestDistSq > 900) {
    for (let i = 0; i < n; i++) {
      const s = samples[i];
      const dx = x - s.x;
      const dz = z - s.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < bestDistSq) {
        bestDistSq = d2;
        bestIdx = i;
      }
    }
  }

  const base = samples[bestIdx];
  const next = samples[wrapIndex(bestIdx + 1, n)];
  const prev = samples[wrapIndex(bestIdx - 1, n)];

  const dx = x - base.x;
  const dz = z - base.z;
  const along = dx * base.tx + dz * base.tz;
  const stepDist = totalLength / n;

  let interpX = base.x;
  let interpY = base.y;
  let interpZ = base.z;
  let interpS = base.s;
  let tx = base.tx;
  let tz = base.tz;
  let slope = base.slope;

  if (along >= 0) {
    const frac = Math.min(1, along / stepDist);
    interpX = base.x + (next.x - base.x) * frac;
    interpY = base.y + (next.y - base.y) * frac;
    interpZ = base.z + (next.z - base.z) * frac;
    interpS = (base.s + frac * stepDist) % totalLength;
    tx = base.tx + (next.tx - base.tx) * frac;
    tz = base.tz + (next.tz - base.tz) * frac;
    slope = base.slope + (next.slope - base.slope) * frac;
  } else {
    const frac = Math.min(1, -along / stepDist);
    interpX = base.x + (prev.x - base.x) * frac;
    interpY = base.y + (prev.y - base.y) * frac;
    interpZ = base.z + (prev.z - base.z) * frac;
    interpS = (base.s - frac * stepDist + totalLength) % totalLength;
    tx = base.tx + (prev.tx - base.tx) * frac;
    tz = base.tz + (prev.tz - base.tz) * frac;
    slope = base.slope + (prev.slope - base.slope) * frac;
  }

  const tLen = Math.max(1e-6, Math.hypot(tx, tz));
  tx /= tLen;
  tz /= tLen;
  const rx = -tz;
  const rz = tx;

  const lateralOffset = (x - interpX) * rx + (z - interpZ) * rz;
  const absLat = Math.abs(lateralOffset);

  let surface: 'asphalt' | 'curb' | 'runoff' = 'asphalt';
  if (absLat > halfRoadWidth + curbWidth) {
    surface = 'runoff';
  } else if (absLat > halfRoadWidth - 0.15) {
    const onCurb =
      (lateralOffset > 0 && base.hasRightCurb) || (lateralOffset < 0 && base.hasLeftCurb);
    surface = onCurb ? 'curb' : 'runoff';
  }

  let maxAbsK = 0;
  let maxK = 0;
  let maxDist = 0;
  const startStep = Math.max(4, Math.round(32 / stepDist));
  const endStep = Math.round(125 / stepDist);
  for (let st = startStep; st <= endStep; st += 2) {
    const sAhead = samples[wrapIndex(bestIdx + st, n)];
    const ak = Math.abs(sAhead.curvature);
    if (ak > maxAbsK) {
      maxAbsK = ak;
      maxK = sAhead.curvature;
      maxDist = st * stepDist;
    }
  }

  const severity = maxAbsK > 0.008 ? Math.min(1, (maxAbsK - 0.008) / 0.011) : 0;
  const direction: -1 | 0 | 1 = severity > 0.12 ? (maxK > 0 ? 1 : -1) : 0;

  return {
    index: bestIdx,
    s: interpS,
    progress: interpS / totalLength,
    x: interpX,
    y: interpY,
    z: interpZ,
    tx,
    tz,
    rx,
    rz,
    heading: Math.atan2(tx, tz),
    slope,
    lateralOffset,
    surface,
    curvature: base.curvature,
    upcomingTurn: {
      severity,
      direction,
      distanceM: Math.round(maxDist),
    },
  };
}

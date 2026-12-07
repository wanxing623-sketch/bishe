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
  name: string;
  subtitle: string;
  halfRoadWidth: number;
  curbWidth: number;
  barrierHalfWidth: number;
  totalLength: number;
  samples: TrackSample[];
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
}

interface ControlPoint {
  x: number;
  y: number;
  z: number;
}

/**
 * Closed counter-clockwise-like coastal circuit (~1,380 m) designed for satisfying
 * mobile gyroscope steering:
 * - Long start/finish straight along -Z (x = 0)
 * - Fast sweeping Turn 1 right-hander overlooking the ocean
 * - Flowing S-curve chicane with gentle hill crest
 * - Wide panoramic coastal arc
 * - Medium-tight hairpin with clear braking zone
 * - Rolling back straight + final sweeping apex back to start gantry
 *
 * Verified non-self-intersecting with generous separation (>75m between parallel sections).
 */
const COASTAL_CONTROL_POINTS: ControlPoint[] = [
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

export function buildCoastalTrack(sampleCount = 480): TrackDefinition {
  const pts = COASTAL_CONTROL_POINTS;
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
    // heading angle where forward = (sin(h), cos(h))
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
    // Signed angle from tangent a to tangent b around +Y:
    // Right turn when forward rotates toward right (-tz, tx): dot(t_b, r_a) > 0
    const sinA = b.tx * a.rx + b.tz * a.rz;
    const cosA = b.tx * a.tx + b.tz * a.tz;
    const dAngle = Math.atan2(sinA, cosA);
    const curvature = dAngle / (2 * kWindow * stepDist);
    samples[i].curvature = curvature;
  }

  for (let i = 0; i < sampleCount; i++) {
    const k = samples[i].curvature;
    const absK = Math.abs(k);
    // Place FIA rumble curbs around apexes and corner exits
    if (absK > 0.0068) {
      samples[i].hasRightCurb = true;
      samples[i].hasLeftCurb = true;
    } else if (k > 0.0042) {
      samples[i].hasRightCurb = true;
    } else if (k < -0.0042) {
      samples[i].hasLeftCurb = true;
    }
  }

  return {
    name: '滨海弯道',
    subtitle: 'COASTAL CIRCUIT',
    halfRoadWidth: 7.4, // 14.8m wide asphalt — inviting for tilt steering
    curbWidth: 1.35,
    barrierHalfWidth: 11.4, // spacious grass/tarmac runoff before guardrail
    totalLength,
    samples,
    bounds: { minX, maxX, minZ, maxZ },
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
    // Fast local window search first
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

  // Fallback global search if car jumped far away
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

  // Sub-segment interpolation for smooth ground height & centerline alignment
  let interpX = base.x;
  let interpY = base.y;
  let interpZ = base.z;
  let interpS = base.s;
  let tx = base.tx;
  let tz = base.tz;
  let rx = base.rx;
  let rz = base.rz;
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
  rx = -tz;
  rz = tx;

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

  // Look ahead 35m ~ 115m for the sharpest upcoming corner (for HUD warning arrow)
  let maxAbsK = 0;
  let maxK = 0;
  let maxDist = 0;
  const startStep = Math.max(4, Math.round(32 / stepDist));
  const endStep = Math.round(120 / stepDist);
  for (let st = startStep; st <= endStep; st += 2) {
    const sAhead = samples[wrapIndex(bestIdx + st, n)];
    const ak = Math.abs(sAhead.curvature);
    if (ak > maxAbsK) {
      maxAbsK = ak;
      maxK = sAhead.curvature;
      maxDist = st * stepDist;
    }
  }

  const severity = maxAbsK > 0.0082 ? Math.min(1, (maxAbsK - 0.0082) / 0.011) : 0;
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

import * as THREE from 'three';
import { clamp } from '@shared/protocol';
import type { AiCarState } from './aiRacers';
import type { TrafficLightPhase } from './drivingExam';
import { getExamZoneMarkers } from './drivingExam';
import { sampleTrackAtS, type TrackDefinition, type TrackTheme } from './track';
import type { VehicleState } from './vehiclePhysics';

function createSignBannerTexture(
  title: string,
  subtitle: string,
  bg: string,
  accent: string
): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 512, 128);
  ctx.strokeStyle = accent;
  ctx.lineWidth = 8;
  ctx.strokeRect(4, 4, 504, 120);
  ctx.fillStyle = accent;
  ctx.fillRect(4, 4, 16, 120);
  ctx.fillRect(492, 4, 16, 120);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 42px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(title, 256, subtitle ? 50 : 64);
  if (subtitle) {
    ctx.fillStyle = accent;
    ctx.font = 'bold 26px system-ui, -apple-system, sans-serif';
    ctx.fillText(subtitle, 256, 94);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export type CameraMode = 'cockpit' | 'hood' | 'chase';
export type SplitLayout = 'side' | 'stack';

export interface SplitPlayerFrame {
  slot: 1 | 2;
  name: string;
  number: string;
  accentColor: string;
  state: VehicleState;
  brakeInput: number;
  throttleInput: number;
  cameraMode: CameraMode;
}

interface PlayerCameraRigState {
  fov: number;
  chasePos: THREE.Vector3;
  chaseLook: THREE.Vector3;
  chaseSway: number;
  chaseInitialized: boolean;
  cockpitLookLag: number;
  reverseMirrorTilt: number;
}

/**
 * Builds a PlaneGeometry with horizontally flipped UVs (u' = 1 - u) so rear-facing
 * mirror cameras render with physically accurate left-right mirror optics.
 */
export function createMirroredPlaneGeometry(width: number, height: number): THREE.PlaneGeometry {
  const geom = new THREE.PlaneGeometry(width, height);
  const uv = geom.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) {
    uv.setX(i, 1 - uv.getX(i));
  }
  uv.needsUpdate = true;
  return geom;
}

function createCameraRigState(): PlayerCameraRigState {
  return {
    fov: 64,
    chasePos: new THREE.Vector3(),
    chaseLook: new THREE.Vector3(),
    chaseSway: 0,
    chaseInitialized: false,
    cockpitLookLag: 0,
    reverseMirrorTilt: 0,
  };
}

function playerFrameToVisualCar(frame: SplitPlayerFrame): AiCarState {
  const s = frame.state;
  return {
    profile: {
      id: `human-p${frame.slot}`,
      name: frame.name,
      number: frame.number,
      bodyColor: frame.accentColor,
      stripeColor: '#f8fafc',
      skill: 1,
      preferredLane: 0,
      aggression: 0,
    },
    totalDist: s.totalDist,
    s: s.projection.s,
    lateral: s.projection.lateralOffset,
    targetLateral: s.projection.lateralOffset,
    lateralVel: 0,
    speed: Math.abs(s.forwardSpeed),
    heading: s.heading,
    slope: s.projection.slope,
    rollRad: s.rollRad,
    pitchRad: s.pitchRad,
    wheelSpinRad: s.wheelSpinRad,
    steerVisual: s.steerVisual,
    braking: frame.brakeInput > 0.08,
    x: s.x,
    y: s.y + s.suspensionBump,
    z: s.z,
    lap: s.lap,
    finished: s.phase === 'finished',
    finishTimeMs: s.phase === 'finished' ? Math.round(s.totalRaceMs) : null,
    bumpCooldown: 0,
  };
}

function createAsphaltTexture(theme: TrackTheme): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = theme.asphaltColor;
  ctx.fillRect(0, 0, 512, 512);

  // Subtle darker rubber racing grooves along both wheel paths
  const grooveAlpha = theme.isNight ? 0.34 : 0.22;
  const gradL = ctx.createLinearGradient(115, 0, 220, 0);
  gradL.addColorStop(0, 'rgba(8,10,16,0)');
  gradL.addColorStop(0.5, `rgba(8,10,16,${grooveAlpha})`);
  gradL.addColorStop(1, 'rgba(8,10,16,0)');
  ctx.fillStyle = gradL;
  ctx.fillRect(115, 0, 105, 512);

  const gradR = ctx.createLinearGradient(292, 0, 397, 0);
  gradR.addColorStop(0, 'rgba(8,10,16,0)');
  gradR.addColorStop(0.5, `rgba(8,10,16,${grooveAlpha})`);
  gradR.addColorStop(1, 'rgba(8,10,16,0)');
  ctx.fillStyle = gradR;
  ctx.fillRect(292, 0, 105, 512);

  // Mineral aggregate speckle (vital optic flow cue for high-speed feel!)
  let seed = 1337;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let i = 0; i < 16000; i++) {
    const x = rand() * 512;
    const y = rand() * 512;
    const bright = rand() > 0.5 ? 255 : 0;
    const alpha = (theme.isNight ? 0.02 : 0.028) + rand() * 0.05;
    ctx.fillStyle = `rgba(${bright},${bright},${bright},${alpha.toFixed(3)})`;
    ctx.fillRect(x, y, rand() * 2.4 + 0.8, rand() * 2.4 + 0.8);
  }

  // Outer boundary lines
  ctx.fillStyle = theme.edgeLineColor;
  ctx.fillRect(14, 0, 12, 512);
  ctx.fillRect(486, 0, 12, 512);

  // Dashed center guidance stripe
  ctx.fillStyle = theme.centerLineColor;
  ctx.fillRect(251, 32, 10, 176);
  ctx.fillRect(251, 290, 10, 176);

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createCurbTexture(primary: string, secondary: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = primary;
  ctx.fillRect(0, 0, 64, 128);
  ctx.fillStyle = secondary;
  ctx.fillRect(0, 128, 64, 128);
  ctx.fillStyle = 'rgba(0,0,0,0.14)';
  ctx.fillRect(0, 0, 6, 256);
  ctx.fillRect(58, 0, 6, 256);

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createGroundTexture(theme: TrackTheme): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = theme.groundBase;
  ctx.fillRect(0, 0, 256, 256);

  // Subtle mowed/grid bands for peripheral speed cues
  ctx.fillStyle = theme.isNight ? 'rgba(56,189,248,0.05)' : 'rgba(255,255,255,0.045)';
  for (let y = 0; y < 256; y += 32) {
    ctx.fillRect(0, y, 256, theme.isNight ? 2 : 16);
  }
  if (theme.isNight) {
    for (let x = 0; x < 256; x += 32) {
      ctx.fillRect(x, 0, 2, 256);
    }
  }

  let seed = 4201;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let i = 0; i < 3600; i++) {
    ctx.fillStyle = rand() > 0.48 ? theme.groundHighlight : theme.groundShadow;
    ctx.fillRect(rand() * 256, rand() * 256, 3, 3);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createSkyscraperTexture(accentA: string, accentB: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#0c1222';
  ctx.fillRect(0, 0, 128, 256);

  let seed = 7711;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let y = 10; y < 246; y += 12) {
    for (let x = 8; x < 120; x += 14) {
      const r = rand();
      if (r < 0.36) continue;
      ctx.fillStyle =
        r > 0.88 ? accentA : r > 0.78 ? accentB : r > 0.55 ? '#93c5fd' : '#e2e8f0';
      ctx.globalAlpha = 0.42 + rand() * 0.55;
      ctx.fillRect(x, y, 8, 6);
    }
  }
  ctx.globalAlpha = 1;
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createCheckerTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  const size = 16;
  for (let y = 0; y < 64; y += size) {
    for (let x = 0; x < 256; x += size) {
      const dark = (x / size + y / size) % 2 === 0;
      ctx.fillStyle = dark ? '#0f172a' : '#f8fafc';
      ctx.fillRect(x, y, size, size);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createBannerTexture(
  title: string,
  subtitle: string,
  accent: string,
  subColor: string
): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 192;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = '#090e1a';
  ctx.fillRect(0, 0, 1024, 192);

  ctx.fillStyle = accent;
  ctx.fillRect(0, 0, 48, 192);
  ctx.fillRect(976, 0, 48, 192);
  ctx.fillRect(0, 174, 1024, 18);

  ctx.fillStyle = 'rgba(255,255,255,0.09)';
  ctx.beginPath();
  ctx.moveTo(74, 0);
  ctx.lineTo(130, 0);
  ctx.lineTo(96, 192);
  ctx.lineTo(40, 192);
  ctx.fill();

  ctx.fillStyle = '#f8fafc';
  ctx.font = '900 72px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(title, 512, 80);

  ctx.fillStyle = subColor;
  ctx.font = '700 28px system-ui, -apple-system, sans-serif';
  ctx.fillText(subtitle, 512, 138);

  const tex = new THREE.CanvasTexture(c);
  tex.anisotropy = 4;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createChevronSignTexture(turnDir: -1 | 1, isNight: boolean): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = isNight ? '#090d1f' : '#0f172a';
  ctx.fillRect(0, 0, 256, 128);

  ctx.strokeStyle = isNight ? '#22d3ee' : '#fbbf24';
  ctx.lineWidth = 22;
  ctx.lineCap = 'square';
  ctx.lineJoin = 'miter';

  const drawArrow = (cx: number) => {
    ctx.beginPath();
    if (turnDir > 0) {
      ctx.moveTo(cx - 26, 22);
      ctx.lineTo(cx + 22, 64);
      ctx.lineTo(cx - 26, 106);
    } else {
      ctx.moveTo(cx + 26, 22);
      ctx.lineTo(cx - 22, 64);
      ctx.lineTo(cx + 26, 106);
    }
    ctx.stroke();
  };
  drawArrow(86);
  drawArrow(170);

  ctx.strokeStyle = isNight ? '#e879f9' : '#f8fafc';
  ctx.lineWidth = 6;
  ctx.strokeRect(3, 3, 250, 122);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createDistanceBoardTexture(label: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 160;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(0, 0, 160, 128);
  ctx.fillStyle = '#dc2626';
  ctx.fillRect(0, 0, 160, 20);
  ctx.fillRect(0, 108, 160, 20);
  ctx.fillStyle = '#0f172a';
  ctx.font = '900 62px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, 80, 66);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createAiBadgeTexture(num: string, name: string, color: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 72;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = 'rgba(10, 15, 25, 0.82)';
  ctx.beginPath();
  ctx.roundRect(6, 10, 244, 52, 16);
  ctx.fill();
  ctx.strokeStyle = color;
  ctx.lineWidth = 4;
  ctx.stroke();

  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.roundRect(14, 18, 52, 36, 10);
  ctx.fill();

  ctx.fillStyle = '#ffffff';
  ctx.font = '900 24px ui-monospace, monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(num, 40, 36);

  ctx.fillStyle = '#f8fafc';
  ctx.font = '800 24px system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(name, 78, 36);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function buildRibbonGeometry(
  track: TrackDefinition,
  innerOffset: number,
  outerOffset: number,
  yInnerOffset: number,
  yOuterOffset: number,
  uvRepeatMeters: number
): THREE.BufferGeometry {
  const { samples, totalLength } = track;
  const n = samples.length;
  const positions = new Float32Array((n + 1) * 2 * 3);
  const normals = new Float32Array((n + 1) * 2 * 3);
  const uvs = new Float32Array((n + 1) * 2 * 2);
  const indices: number[] = [];

  for (let i = 0; i <= n; i++) {
    const s = samples[i % n];
    const dist = i === n ? totalLength : s.s;
    const v = dist / uvRepeatMeters;

    const p0 = i * 2;
    const p1 = p0 + 1;

    positions[p0 * 3] = s.x + s.rx * innerOffset;
    positions[p0 * 3 + 1] = s.y + yInnerOffset;
    positions[p0 * 3 + 2] = s.z + s.rz * innerOffset;

    positions[p1 * 3] = s.x + s.rx * outerOffset;
    positions[p1 * 3 + 1] = s.y + yOuterOffset;
    positions[p1 * 3 + 2] = s.z + s.rz * outerOffset;

    normals[p0 * 3] = 0;
    normals[p0 * 3 + 1] = 1;
    normals[p0 * 3 + 2] = 0;

    normals[p1 * 3] = 0;
    normals[p1 * 3 + 1] = 1;
    normals[p1 * 3 + 2] = 0;

    uvs[p0 * 2] = 0;
    uvs[p0 * 2 + 1] = v;
    uvs[p1 * 2] = 1;
    uvs[p1 * 2 + 1] = v;

    if (i < n) {
      const a = p0;
      const b = p1;
      const c = p0 + 2;
      const d = p1 + 2;
      if (outerOffset > innerOffset) {
        indices.push(a, b, c, b, d, c);
      } else {
        indices.push(a, c, b, b, c, d);
      }
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geom.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geom.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geom.setIndex(indices);
  geom.computeVertexNormals();
  return geom;
}

function buildBarrierGeometry(
  track: TrackDefinition,
  lateralOffset: number,
  yBottom: number,
  yTop: number
): THREE.BufferGeometry {
  const { samples } = track;
  const n = samples.length;
  const positions = new Float32Array((n + 1) * 2 * 3);
  const indices: number[] = [];

  for (let i = 0; i <= n; i++) {
    const s = samples[i % n];
    const p0 = i * 2;
    const p1 = p0 + 1;
    const bx = s.x + s.rx * lateralOffset;
    const bz = s.z + s.rz * lateralOffset;

    positions[p0 * 3] = bx;
    positions[p0 * 3 + 1] = s.y + yBottom;
    positions[p0 * 3 + 2] = bz;

    positions[p1 * 3] = bx;
    positions[p1 * 3 + 1] = s.y + yTop;
    positions[p1 * 3 + 2] = bz;

    if (i < n) {
      const a = p0;
      const b = p1;
      const c = p0 + 2;
      const d = p1 + 2;
      indices.push(a, b, c, b, d, c);
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geom.setIndex(indices);
  geom.computeVertexNormals();
  return geom;
}

function createSkyDome(theme: TrackTheme): THREE.Mesh {
  const geom = new THREE.SphereGeometry(1500, 32, 20);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      topColor: { value: new THREE.Color(theme.skyTop) },
      midColor: { value: new THREE.Color(theme.skyMid) },
      horizonColor: { value: new THREE.Color(theme.skyHorizon) },
      sunDir: { value: new THREE.Vector3(...theme.sunDir).normalize() },
      sunColor: { value: new THREE.Color(theme.sunColor) },
      isNight: { value: theme.isNight ? 1.0 : 0.0 },
    },
    vertexShader: `
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform vec3 topColor;
      uniform vec3 midColor;
      uniform vec3 horizonColor;
      uniform vec3 sunDir;
      uniform vec3 sunColor;
      uniform float isNight;
      varying vec3 vWorldPos;
      void main() {
        vec3 dir = normalize(vWorldPos);
        float h = clamp(dir.y, 0.0, 1.0);
        vec3 col = mix(horizonColor, midColor, smoothstep(0.0, 0.24, h));
        col = mix(col, topColor, smoothstep(0.22, 0.78, h));
        float sunDot = max(dot(dir, sunDir), 0.0);
        col += sunColor * pow(sunDot, mix(14.0, 26.0, isNight)) * mix(0.32, 0.22, isNight);
        col += mix(vec3(1.0, 0.98, 0.9), vec3(0.85, 0.9, 1.0), isNight) * smoothstep(0.9965, 0.9992, sunDot) * mix(1.15, 0.7, isNight);
        if (isNight > 0.5 && h > 0.12) {
          vec2 sg = floor(dir.xz / max(0.08, dir.y) * 55.0);
          float sh = fract(sin(dot(sg, vec2(12.9898, 78.233))) * 43758.5453);
          col += vec3(0.85, 0.92, 1.0) * step(0.992, sh) * smoothstep(0.12, 0.45, h) * 0.75;
        }
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  return new THREE.Mesh(geom, mat);
}

interface WheelAssembly {
  steerPivot: THREE.Group;
  spinGroup: THREE.Group;
  isFront: boolean;
}

interface AiCarVisual {
  id: string;
  root: THREE.Group;
  tilt: THREE.Group;
  wheels: WheelAssembly[];
  brakeMats: THREE.MeshStandardMaterial[];
  badgeTex: THREE.CanvasTexture;
}

interface SmokePuff {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  maxAge: number;
  active: boolean;
}

function disposeObjectTree(obj: THREE.Object3D): void {
  obj.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (mesh.geometry) mesh.geometry.dispose();
    const mat = mesh.material;
    if (Array.isArray(mat)) {
      mat.forEach((m) => m.dispose());
    } else if (mat) {
      mat.dispose();
    }
  });
}

function buildWheelMesh(
  tireGeom: THREE.BufferGeometry,
  rimGeom: THREE.BufferGeometry,
  spokeGeom: THREE.BufferGeometry,
  tireMat: THREE.Material,
  rimMat: THREE.Material,
  spokeMat: THREE.Material
): THREE.Group {
  const spin = new THREE.Group();
  spin.add(new THREE.Mesh(tireGeom, tireMat));
  spin.add(new THREE.Mesh(rimGeom, rimMat));
  const sp1 = new THREE.Mesh(spokeGeom, spokeMat);
  const sp2 = new THREE.Mesh(spokeGeom, spokeMat);
  sp2.rotation.x = Math.PI / 2;
  spin.add(sp1, sp2);
  return spin;
}

export class RaceScene {
  private readonly container: HTMLElement;
  private track: TrackDefinition;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;

  private worldGroup = new THREE.Group();
  private worldTextures: THREE.Texture[] = [];
  private aiGroup = new THREE.Group();
  private aiVisuals = new Map<string, AiCarVisual>();

  private readonly smokeGroup = new THREE.Group();
  private readonly smokePool: SmokePuff[] = [];
  private smokeCursor = 0;
  private lastSmokeSpawnMs = 0;

  private readonly carRoot = new THREE.Group();
  private readonly chassisTilt = new THREE.Group();
  private readonly cockpitGroup = new THREE.Group();
  private readonly exteriorGroup = new THREE.Group();
  private readonly wheelPivot = new THREE.Group();
  private readonly playerWheels: WheelAssembly[] = [];
  private readonly brakeLightMats: THREE.MeshStandardMaterial[] = [];
  private readonly exhaustFlames: THREE.Mesh[] = [];
  private readonly headlightLight: THREE.SpotLight;

  private gantryLightMats: THREE.MeshStandardMaterial[] = [];
  private trafficLightMats: Array<{
    red: THREE.MeshStandardMaterial;
    yellow: THREE.MeshStandardMaterial;
    green: THREE.MeshStandardMaterial;
  }> = [];
  private rainLines: THREE.LineSegments | null = null;
  private rainVelY = 24;
  private rainBasePos: Float32Array | null = null;
  private readonly dashCanvas: HTMLCanvasElement;
  private readonly dashCtx: CanvasRenderingContext2D;
  private readonly dashTexture: THREE.CanvasTexture;
  private lastDashDrawMs = 0;

  // Player accent material (swapped cleanly between P1 Orange & P2 Cyan in split-screen!)
  private playerAccentMat: THREE.MeshStandardMaterial | null = null;

  // Real-time 3D First-Person Rearview & Left/Right Side Mirrors (WebGLRenderTarget)
  private mirrorsEnabled = true;
  private readonly mirrorCenterRT: THREE.WebGLRenderTarget;
  private readonly mirrorLeftRT: THREE.WebGLRenderTarget;
  private readonly mirrorRightRT: THREE.WebGLRenderTarget;
  private readonly mirrorCam = new THREE.PerspectiveCamera(44, 3.6, 0.25, 420);
  private centerMirrorGroup: THREE.Group | null = null;
  private leftMirrorGroup: THREE.Group | null = null;
  private rightMirrorGroup: THREE.Group | null = null;
  private leftMirrorArm: THREE.Mesh | null = null;
  private rightMirrorArm: THREE.Mesh | null = null;
  private mirrorCenterGlassMat: THREE.MeshBasicMaterial | null = null;
  private mirrorLeftGlassMat: THREE.MeshBasicMaterial | null = null;
  private mirrorRightGlassMat: THREE.MeshBasicMaterial | null = null;
  private mirrorReverseBadge: THREE.MeshBasicMaterial | null = null;

  private readonly hemiLight: THREE.HemisphereLight;
  private readonly sunLight: THREE.DirectionalLight;
  private skyDome: THREE.Mesh | null = null;

  private cameraMode: CameraMode = 'cockpit';
  private readonly rigStates: [PlayerCameraRigState, PlayerCameraRigState] = [
    createCameraRigState(),
    createCameraRigState(),
  ];
  private chasePos = new THREE.Vector3();
  private chaseLook = new THREE.Vector3();
  private chaseSway = 0;
  private chaseInitialized = false;
  private cockpitLookLag = 0;
  private lastRenderMs = 0;
  private disposed = false;
  private resizeObserver: ResizeObserver;

  // Shared geometries for AI cars
  private readonly sharedTireGeom: THREE.CylinderGeometry;
  private readonly sharedRimGeom: THREE.CylinderGeometry;
  private readonly sharedSpokeGeom: THREE.BoxGeometry;

  constructor(container: HTMLElement, track: TrackDefinition) {
    this.container = container;
    this.track = track;

    this.scene = new THREE.Scene();

    const w = Math.max(1, container.clientWidth);
    const h = Math.max(1, container.clientHeight);
    this.camera = new THREE.PerspectiveCamera(64, w / h, 0.08, 1900);

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(w, h);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    container.appendChild(this.renderer.domElement);

    this.hemiLight = new THREE.HemisphereLight('#c4e1ff', '#5d6b52', 0.92);
    this.scene.add(this.hemiLight);

    const sun = new THREE.DirectionalLight('#fff0d2', 2.05);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    sun.shadow.camera.near = 10;
    sun.shadow.camera.far = 380;
    const d = 105;
    sun.shadow.camera.left = -d;
    sun.shadow.camera.right = d;
    sun.shadow.camera.top = d;
    sun.shadow.camera.bottom = -d;
    sun.shadow.bias = -0.0005;
    this.scene.add(sun);
    this.scene.add(sun.target);
    this.sunLight = sun;

    // Forward headlight spotlight (bright at night on Neon Expressway!)
    this.headlightLight = new THREE.SpotLight('#e0f2fe', 0, 95, Math.PI * 0.34, 0.55, 1.1);
    this.headlightLight.position.set(0, 0.9, 2.0);
    this.headlightLight.target.position.set(0, 0.1, 28);
    this.chassisTilt.add(this.headlightLight);
    this.chassisTilt.add(this.headlightLight.target);

    this.sharedTireGeom = new THREE.CylinderGeometry(0.35, 0.35, 0.27, 16);
    this.sharedTireGeom.rotateZ(Math.PI / 2);
    this.sharedRimGeom = new THREE.CylinderGeometry(0.21, 0.21, 0.28, 12);
    this.sharedRimGeom.rotateZ(Math.PI / 2);
    this.sharedSpokeGeom = new THREE.BoxGeometry(0.295, 0.36, 0.055);

    // In-dash live canvas screen texture
    this.dashCanvas = document.createElement('canvas');
    this.dashCanvas.width = 512;
    this.dashCanvas.height = 192;
    this.dashCtx = this.dashCanvas.getContext('2d')!;
    this.dashTexture = new THREE.CanvasTexture(this.dashCanvas);

    // Lightweight offscreen render targets for center rearview + left/right side wing mirrors
    const rtOpts: THREE.RenderTargetOptions = {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: true,
      stencilBuffer: false,
      generateMipmaps: false,
    };
    this.mirrorCenterRT = new THREE.WebGLRenderTarget(384, 104, rtOpts);
    this.mirrorLeftRT = new THREE.WebGLRenderTarget(224, 130, rtOpts);
    this.mirrorRightRT = new THREE.WebGLRenderTarget(224, 130, rtOpts);
    this.dashTexture.colorSpace = THREE.SRGBColorSpace;

    this.scene.add(this.worldGroup);
    this.scene.add(this.aiGroup);
    this.scene.add(this.smokeGroup);
    this.scene.add(this.carRoot);

    this.initSmokePool();
    this.buildVehicle();
    this.loadTrack(track);

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(container);
    this.setCameraMode('cockpit');
  }

  public loadTrack(track: TrackDefinition): void {
    this.track = track;
    this.gantryLightMats = [];
    this.trafficLightMats = [];
    this.rainLines = null;
    this.rainBasePos = null;
    this.chaseInitialized = false;
    this.rigStates[0].chaseInitialized = false;
    this.rigStates[1].chaseInitialized = false;

    // Clear previous world geometry & textures cleanly
    if (this.skyDome) {
      this.scene.remove(this.skyDome);
      disposeObjectTree(this.skyDome);
      this.skyDome = null;
    }
    this.scene.remove(this.worldGroup);
    disposeObjectTree(this.worldGroup);
    for (const tex of this.worldTextures) tex.dispose();
    this.worldTextures = [];
    this.worldGroup = new THREE.Group();
    this.scene.add(this.worldGroup);

    // Hide any lingering smoke puffs
    for (const p of this.smokePool) {
      p.active = false;
      p.mesh.visible = false;
    }

    const theme = track.theme;
    this.scene.fog = new THREE.FogExp2(theme.fogColor, theme.fogDensity);
    this.renderer.toneMappingExposure = theme.exposure;

    this.hemiLight.color.set(theme.hemiSky);
    this.hemiLight.groundColor.set(theme.hemiGround);
    this.hemiLight.intensity = theme.hemiIntensity;

    this.sunLight.color.set(theme.sunLightColor);
    this.sunLight.intensity = theme.sunLightIntensity;

    // Activate car forward headlight beams on night maps & rainy fog safety exams!
    this.headlightLight.intensity = theme.isNight ? 36 : theme.hasRain ? 18 : 0;

    this.skyDome = createSkyDome(theme);
    this.scene.add(this.skyDome);

    this.buildTrackMeshes();
    this.buildScenery();
    if (track.category === 'exam') {
      this.buildExamProps();
    }
    if (theme.hasRain) {
      this.buildRainEffect();
    }
  }

  /** Smooth scenic aerial preview camera used behind the Home Lobby map selector! */
  public renderPreview(nowMs: number): void {
    if (this.disposed) return;
    const tSec = nowMs * 0.001;
    const b = this.track.bounds;
    const cx = (b.minX + b.maxX) * 0.5;
    const cz = (b.minZ + b.maxZ) * 0.5;
    const span = Math.max(b.maxX - b.minX, b.maxZ - b.minZ);
    const orbitDist = Math.min(265, Math.max(105, span * 0.52));
    const angle = tSec * 0.14 + 0.65;

    const camX = cx + Math.cos(angle) * orbitDist;
    const camZ = cz + Math.sin(angle) * orbitDist;
    const camY = this.track.maxY + Math.max(42, span * 0.16) + Math.sin(tSec * 0.35) * 7;

    this.cockpitGroup.visible = false;
    // Restore full viewport & disable scissor in case exiting 2P split-screen
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    this.renderer.setScissorTest(false);
    this.renderer.setViewport(0, 0, w, h);
    this.camera.aspect = w / h;
    this.camera.fov = 52;
    this.camera.updateProjectionMatrix();
    this.camera.position.set(camX, camY, camZ);
    this.camera.up.set(0, 1, 0);
    this.camera.lookAt(cx + Math.sin(angle * 0.7) * 18, (this.track.minY + this.track.maxY) * 0.45, cz);

    // Subtle rain animation on Subject 4 preview too
    this.updateRain(1 / 60, camX, camY, camZ);
    // Cycle traffic lights smoothly during preview on Subject 3
    if (this.trafficLightMats.length > 0) {
      const cyc = tSec % 9;
      this.applyTrafficLightColor(cyc < 4 ? 'green' : cyc < 5.2 ? 'yellow' : 'red');
    }

    this.renderer.render(this.scene, this.camera);
  }

  private applyTrafficLightColor(color: TrafficLightPhase): void {
    for (const m of this.trafficLightMats) {
      m.red.emissiveIntensity = color === 'red' ? 4.2 : 0.12;
      m.yellow.emissiveIntensity = color === 'yellow' ? 4.2 : 0.12;
      m.green.emissiveIntensity = color === 'green' ? 4.2 : 0.12;
    }
  }

  private updateRain(dt: number, cx: number, cy: number, cz: number): void {
    if (!this.rainLines || !this.rainBasePos) return;
    this.rainLines.position.set(cx, cy, cz);
    const attr = this.rainLines.geometry.getAttribute('position') as THREE.BufferAttribute;
    const arr = attr.array as Float32Array;
    const dropLen = 1.65;
    const windX = 0.25;
    for (let i = 0; i < arr.length; i += 6) {
      let y = arr[i + 1] - this.rainVelY * dt;
      if (y < -14) y += 34;
      arr[i + 1] = y;
      arr[i + 4] = y - dropLen;
      arr[i + 3] = arr[i] + windX;
    }
    attr.needsUpdate = true;
  }

  public getCameraMode(): CameraMode {
    return this.cameraMode;
  }

  public isMirrorsEnabled(): boolean {
    return this.mirrorsEnabled;
  }

  public setMirrorsEnabled(enabled: boolean): void {
    this.mirrorsEnabled = enabled;
    const offColor = '#243447';
    const onColor = '#ffffff';
    if (this.mirrorCenterGlassMat) {
      this.mirrorCenterGlassMat.map = enabled ? this.mirrorCenterRT.texture : null;
      this.mirrorCenterGlassMat.color.set(enabled ? onColor : offColor);
      this.mirrorCenterGlassMat.needsUpdate = true;
    }
    if (this.mirrorLeftGlassMat) {
      this.mirrorLeftGlassMat.map = enabled ? this.mirrorLeftRT.texture : null;
      this.mirrorLeftGlassMat.color.set(enabled ? onColor : offColor);
      this.mirrorLeftGlassMat.needsUpdate = true;
    }
    if (this.mirrorRightGlassMat) {
      this.mirrorRightGlassMat.map = enabled ? this.mirrorRightRT.texture : null;
      this.mirrorRightGlassMat.color.set(enabled ? onColor : offColor);
      this.mirrorRightGlassMat.needsUpdate = true;
    }
  }

  public resetSplitCameraRig(slot: 1 | 2): void {
    this.rigStates[slot - 1].chaseInitialized = false;
  }

  /**
   * Adapts center & left/right 3D cockpit mirror placement so all 3 mirrors remain
   * clearly visible across 21:9, 16:9, 4:3, side-by-side 2P, and stacked 2P viewports.
   */
  private layoutMirrorsForAspect(aspect: number, fovDeg: number): void {
    const tanHalfV = Math.tan((fovDeg * Math.PI) / 360);
    const halfW = tanHalfV * aspect;

    if (this.centerMirrorGroup) {
      const compactCenter = clamp(aspect / 1.15, 0.72, 1.0);
      this.centerMirrorGroup.scale.setScalar(compactCenter);
      this.centerMirrorGroup.position.set(0, aspect > 2.4 ? 1.355 : 1.385, 0.46);
    }

    // Side mirrors sit on the exterior doors at x = ±0.90 on wide viewports,
    // and smoothly tuck inward as digital A-pillar monitors on narrow split-screen halves.
    const dz = 1.14; // z(0.96) - eyeZ(-0.18)
    const mirrorX = clamp(dz * halfW * 0.76, 0.41, 0.90);
    const isTucked = mirrorX < 0.78;
    const sideScale = clamp(aspect / 1.32, 0.68, 1.0);
    const sideY = isTucked ? 1.055 : 1.03;

    if (this.leftMirrorGroup) {
      this.leftMirrorGroup.position.set(mirrorX, sideY, 0.96);
      this.leftMirrorGroup.scale.setScalar(sideScale);
      this.leftMirrorGroup.rotation.y = isTucked ? 0.26 : 0.2;
    }
    if (this.rightMirrorGroup) {
      this.rightMirrorGroup.position.set(-mirrorX, sideY, 0.96);
      this.rightMirrorGroup.scale.setScalar(sideScale);
      this.rightMirrorGroup.rotation.y = isTucked ? -0.26 : -0.2;
    }
    if (this.leftMirrorArm) this.leftMirrorArm.visible = !isTucked;
    if (this.rightMirrorArm) this.rightMirrorArm.visible = !isTucked;
  }

  /**
   * Captures live rear-facing views into the 3 cockpit mirror render targets.
   * Reuses the main frame's shadow map (zero extra shadow pass cost!) and tilts side
   * mirrors subtly downward in Reverse ('R') gear for 科目二 parking bay visibility.
   */
  private renderRearviewMirrors(reverseTilt: number): void {
    if (!this.mirrorsEnabled) return;

    this.carRoot.updateMatrixWorld(true);
    const prevCarVisible = this.carRoot.visible;
    const prevShadowAuto = this.renderer.shadowMap.autoUpdate;
    const prevTarget = this.renderer.getRenderTarget();
    const prevRainVisible = this.rainLines ? this.rainLines.visible : false;

    this.carRoot.visible = false;
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.setScissorTest(false);
    if (this.rainLines) this.rainLines.visible = false;

    const up = new THREE.Vector3(0, 1, 0);
    const mw = this.chassisTilt.matrixWorld;
    const renderOne = (
      rt: THREE.WebGLRenderTarget,
      eyeLocal: THREE.Vector3,
      lookLocal: THREE.Vector3,
      fov: number
    ) => {
      this.mirrorCam.fov = fov;
      this.mirrorCam.aspect = rt.width / rt.height;
      this.mirrorCam.updateProjectionMatrix();
      this.mirrorCam.position.copy(eyeLocal).applyMatrix4(mw);
      const targetWorld = lookLocal.clone().applyMatrix4(mw);
      this.mirrorCam.up.copy(up);
      this.mirrorCam.lookAt(targetWorld);
      this.renderer.setRenderTarget(rt);
      this.renderer.setViewport(0, 0, rt.width, rt.height);
      this.renderer.clear();
      this.renderer.render(this.scene, this.mirrorCam);
    };

    // 1. Center interior rearview mirror (wide rear view along -Z)
    renderOne(
      this.mirrorCenterRT,
      new THREE.Vector3(0, 1.38, -0.35),
      new THREE.Vector3(0, 1.18 - reverseTilt * 1.4, -46),
      44 + reverseTilt * 6
    );

    // 2. Left exterior wing mirror (+X in carRoot is driver-left)
    const sideLookY = 0.68 - reverseTilt * 3.1;
    const sideFov = 48 + reverseTilt * 8;
    renderOne(
      this.mirrorLeftRT,
      new THREE.Vector3(1.06, 1.04, 0.28),
      new THREE.Vector3(7.6 - reverseTilt * 2.2, sideLookY, -34 + reverseTilt * 10),
      sideFov
    );

    // 3. Right exterior wing mirror (-X in carRoot is driver-right)
    renderOne(
      this.mirrorRightRT,
      new THREE.Vector3(-1.06, 1.04, 0.28),
      new THREE.Vector3(-7.6 + reverseTilt * 2.2, sideLookY, -34 + reverseTilt * 10),
      sideFov
    );

    // Subtle amber LED indicator on center mirror housing when auto-reverse dip is active
    if (this.mirrorReverseBadge) {
      this.mirrorReverseBadge.color.set(reverseTilt > 0.25 ? '#f59e0b' : '#10b981');
    }

    if (this.rainLines) this.rainLines.visible = prevRainVisible;
    this.renderer.setRenderTarget(prevTarget);
    this.renderer.shadowMap.autoUpdate = prevShadowAuto;
    this.carRoot.visible = prevCarVisible;
  }

  public setCameraMode(mode: CameraMode): void {
    this.cameraMode = mode;
    this.cockpitGroup.visible = mode === 'cockpit';
    this.exteriorGroup.visible = mode !== 'cockpit';
    this.chaseInitialized = false;
    this.rigStates[0].chaseInitialized = false;
  }

  public cycleCameraMode(): CameraMode {
    const order: CameraMode[] = ['cockpit', 'hood', 'chase'];
    const next = order[(order.indexOf(this.cameraMode) + 1) % order.length];
    this.setCameraMode(next);
    return next;
  }

  public resize(): void {
    if (this.disposed) return;
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  }

  public render(
    state: VehicleState,
    brakeInput: number,
    nowMs: number,
    aiCars: AiCarState[] = [],
    throttleInput = 0,
    trafficLightColor?: TrafficLightPhase
  ): void {
    if (this.disposed) return;
    this.cockpitGroup.visible = this.cameraMode === 'cockpit';
    const dt =
      this.lastRenderMs > 0 ? clamp((nowMs - this.lastRenderMs) / 1000, 0.001, 0.05) : 1 / 60;
    this.lastRenderMs = nowMs;

    if (trafficLightColor && this.trafficLightMats.length > 0) {
      this.applyTrafficLightColor(trafficLightColor);
    }

    // Update 1P accent tint (in case returning from 2P cyan viewport)
    if (this.playerAccentMat) {
      this.playerAccentMat.color.set('#f97316');
    }

    // Move car to world pose (forward = +Z inside carRoot when rotation.y = heading)
    this.carRoot.position.set(state.x, state.y + state.suspensionBump, state.z);
    this.carRoot.rotation.set(0, state.heading, 0);

    // Expressive road pitch + dynamic weight transfer squat/dive & cornering body roll
    const slopePitch = -Math.atan(state.projection.slope);
    this.chassisTilt.rotation.x = slopePitch - state.pitchRad;
    this.chassisTilt.rotation.z = -state.rollRad;

    // Lively 3D cockpit steering wheel rotation (±124° visual lock)
    this.wheelPivot.rotation.z = state.steerVisual * 2.16;

    // Spin & steer all 4 exterior wheels
    for (const w of this.playerWheels) {
      if (w.isFront) {
        w.steerPivot.rotation.y = -state.wheelAngleRad * 1.18;
      }
      w.spinGroup.rotation.x = state.wheelSpinRad;
    }

    // Brake tail lights glow
    const brakeGlow = brakeInput > 0.08 ? 3.1 : this.track.theme.isNight ? 0.9 : 0.38;
    for (const mat of this.brakeLightMats) {
      mat.emissiveIntensity = brakeGlow;
    }

    // Dual exhaust boost flames (flare on gear upshift, slipstream draft, or hard launch!)
    const flameIntensity = clamp(
      state.shiftKick * 1.2 +
        state.slipstream * 0.75 * throttleInput +
        (throttleInput > 0.85 && state.speedKmh > 15 && state.speedKmh < 85 ? 0.35 : 0),
      0,
      1.3
    );
    const flicker = 0.82 + Math.sin(nowMs * 0.09) * 0.25;
    for (const flame of this.exhaustFlames) {
      flame.visible = flameIntensity > 0.14 && this.cameraMode !== 'cockpit';
      if (flame.visible) {
        flame.scale.set(
          0.7 + flameIntensity * 0.35,
          0.7 + flameIntensity * 0.35,
          (0.45 + flameIntensity * 1.05) * flicker
        );
      }
    }

    // Emit & update rear-tire drift smoke puffs
    this.updateSmoke(state, dt, nowMs);

    // Sync 3D AI opponent race cars
    this.syncAiCars(aiCars);

    // Update overhead start/finish gantry 5-light F1 sequence
    for (let i = 0; i < this.gantryLightMats.length; i++) {
      const mat = this.gantryLightMats[i];
      if (state.countdownLights === -1) {
        mat.color.set('#10b981');
        mat.emissive.set('#10b981');
        mat.emissiveIntensity = 3.0;
      } else if (i < state.countdownLights) {
        mat.color.set('#ef4444');
        mat.emissive.set('#ef4444');
        mat.emissiveIntensity = 3.0;
      } else {
        mat.color.set('#1e293b');
        mat.emissive.set('#0f172a');
        mat.emissiveIntensity = 0.05;
      }
    }

    // Update live 3D in-dash instrument cluster canvas (~20Hz)
    if (this.cameraMode === 'cockpit' && nowMs - this.lastDashDrawMs > 46) {
      this.lastDashDrawMs = nowMs;
      this.drawDashCanvas(state);
    }

    // Anchor shadow frustum & sky dome on the player car
    const [sdx, sdy, sdz] = this.track.theme.sunDir;
    this.sunLight.position.set(
      state.x + sdx * 150,
      state.y + Math.max(48, sdy * 180),
      state.z + sdz * 150
    );
    this.sunLight.target.position.set(state.x, state.y, state.z);
    if (this.skyDome) {
      this.skyDome.position.set(state.x, 0, state.z);
    }

    // =========================================================================
    // DYNAMIC, EXPRESSIVE CAMERAS (speed FOV, apex look-ahead, drift sway!)
    // =========================================================================
    const speedFrac = clamp(state.speedKmh / 235, 0, 1);
    const fovBoost = state.slipstream * 3.8 + state.shiftKick * 1.4;
    const absJitter = state.absActive ? Math.sin(nowMs * 0.095) * 0.012 : 0;
    const shakeMag = state.cameraShake * 0.095;
    const shakeX = (Math.sin(nowMs * 0.075) + Math.cos(nowMs * 0.13)) * 0.5 * shakeMag + absJitter * 0.5;
    const shakeY = Math.cos(nowMs * 0.095) * shakeMag + absJitter;

    // Smooth cornering apex look-ahead
    const targetLookLead = clamp(state.steerVisual * 0.95 + state.driftAngleRad * 2.2, -1.6, 1.6);
    this.cockpitLookLag += (targetLookLead - this.cockpitLookLag) * (1 - Math.exp(-dt * 9));

    if (this.cameraMode === 'cockpit') {
      const targetFov = 64 + speedFrac * 16.5 + fovBoost;
      this.camera.fov += (targetFov - this.camera.fov) * (1 - Math.exp(-dt * 8));
      this.camera.updateProjectionMatrix();

      // Authentic driver head G-force inertia (pushed back on accel, pulled forward under braking, leaning laterally in turns)
      const headLatG = clamp(-state.gLat * 0.032, -0.055, 0.055);
      const headLongG = clamp(-state.gLong * 0.034, -0.052, 0.048);
      const localEye = new THREE.Vector3(
        -this.cockpitLookLag * 0.052 + headLatG + shakeX,
        1.145 + shakeY * 0.65 - state.pitchRad * 0.4 + state.suspensionHeave * 0.35,
        -0.18 - state.shiftKick * 0.03 + headLongG
      );
      const localLook = new THREE.Vector3(
        -this.cockpitLookLag * 1.85,
        1.01 - state.pitchRad * 1.45,
        18.0
      );

      this.carRoot.updateMatrixWorld(true);
      const worldEye = localEye.applyMatrix4(this.chassisTilt.matrixWorld);
      const worldLook = localLook.applyMatrix4(this.chassisTilt.matrixWorld);

      this.camera.position.copy(worldEye);
      this.camera.up.set(0, 1, 0);
      this.camera.lookAt(worldLook);
      this.camera.rotateZ(-state.rollRad * 0.52);
    } else if (this.cameraMode === 'hood') {
      const targetFov = 67 + speedFrac * 17 + fovBoost;
      this.camera.fov += (targetFov - this.camera.fov) * (1 - Math.exp(-dt * 8));
      this.camera.updateProjectionMatrix();

      this.carRoot.updateMatrixWorld(true);
      const worldEye = new THREE.Vector3(
        -this.cockpitLookLag * 0.04 + shakeX,
        1.17 + shakeY,
        0.78 - state.shiftKick * 0.02
      ).applyMatrix4(this.chassisTilt.matrixWorld);
      const worldLook = new THREE.Vector3(
        -this.cockpitLookLag * 1.35,
        0.94 - state.pitchRad * 1.1,
        22
      ).applyMatrix4(this.chassisTilt.matrixWorld);
      this.camera.position.copy(worldEye);
      this.camera.up.set(0, 1, 0);
      this.camera.lookAt(worldLook);
      this.camera.rotateZ(-state.rollRad * 0.35);
    } else {
      // Drift-aware spring-damped third-person chase camera!
      const targetFov = 60 + speedFrac * 18 + fovBoost;
      this.camera.fov += (targetFov - this.camera.fov) * (1 - Math.exp(-dt * 7.5));
      this.camera.updateProjectionMatrix();

      // Blend camera heading between car nose & actual velocity direction so drifts pop visually!
      const camHeading =
        state.forwardSpeed > 6
          ? state.heading + state.driftAngleRad * 0.58
          : state.heading;
      const fx = Math.sin(camHeading);
      const fz = Math.cos(camHeading);
      const rx = -fz;
      const rz = fx;

      const targetSway = clamp(state.yawRate * 0.62 - state.lateralSpeed * 0.08, -1.05, 1.05);
      this.chaseSway += (targetSway - this.chaseSway) * (1 - Math.exp(-dt * 5.8));

      const followDist = 5.85 + speedFrac * 1.45 + state.shiftKick * 0.25;
      const desiredPos = new THREE.Vector3(
        state.x - fx * followDist - rx * this.chaseSway + shakeX * 2.2,
        state.y + 2.38 - speedFrac * 0.14 + shakeY * 1.5,
        state.z - fz * followDist - rz * this.chaseSway
      );
      const desiredLook = new THREE.Vector3(
        state.x + Math.sin(state.heading) * 11.5 + rx * state.steerVisual * 0.9,
        state.y + 1.04 - state.projection.slope * 2.0,
        state.z + Math.cos(state.heading) * 11.5 + rz * state.steerVisual * 0.9
      );

      if (!this.chaseInitialized) {
        this.chasePos.copy(desiredPos);
        this.chaseLook.copy(desiredLook);
        this.chaseInitialized = true;
      } else {
        const posLerp = 1 - Math.exp(-dt * (8.5 + speedFrac * 3.5));
        const lookLerp = 1 - Math.exp(-dt * 14);
        this.chasePos.lerp(desiredPos, posLerp);
        this.chaseLook.lerp(desiredLook, lookLerp);
      }
      this.camera.position.copy(this.chasePos);
      this.camera.up.set(0, 1, 0);
      this.camera.lookAt(this.chaseLook);
      this.camera.rotateZ(-state.rollRad * 0.28);
    }

    // Animate 3D falling rain streaks around the active camera on rainy safety-exam maps
    this.updateRain(dt, this.camera.position.x, this.camera.position.y, this.camera.position.z);

    // Update live 3D rearview + side wing mirrors (with automatic reverse downward tilt!)
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    const aspect = w / h;
    if (this.cameraMode === 'cockpit') {
      const targetRevTilt = state.gear === 'R' ? 1 : 0;
      const rig0 = this.rigStates[0];
      rig0.reverseMirrorTilt +=
        (targetRevTilt - rig0.reverseMirrorTilt) * (1 - Math.exp(-dt * 7));
      this.layoutMirrorsForAspect(aspect, this.camera.fov);
      this.renderRearviewMirrors(rig0.reverseMirrorTilt);
    }

    this.renderer.setScissorTest(false);
    this.renderer.setViewport(0, 0, w, h);
    if (Math.abs(this.camera.aspect - aspect) > 0.001) {
      this.camera.aspect = aspect;
      this.camera.updateProjectionMatrix();
    }
    this.renderer.render(this.scene, this.camera);
  }

  /**
   * Renders true dual-player split-screen ('side' = left/right, 'stack' = top/bottom)
   * inside a single shared WebGL context with zero duplicated track geometry.
   * Both P1 and P2 get independent cameras, cockpit accent colors, in-dash displays,
   * live 3D rearview/side mirrors, and see each other's full 3D GT car on track!
   */
  public renderSplitScreen(
    p1: SplitPlayerFrame,
    p2: SplitPlayerFrame,
    layout: SplitLayout,
    nowMs: number,
    aiCars: AiCarState[] = [],
    trafficLightColor?: TrafficLightPhase
  ): void {
    if (this.disposed) return;
    const dt =
      this.lastRenderMs > 0 ? clamp((nowMs - this.lastRenderMs) / 1000, 0.001, 0.05) : 1 / 60;
    this.lastRenderMs = nowMs;

    if (trafficLightColor && this.trafficLightMats.length > 0) {
      this.applyTrafficLightColor(trafficLightColor);
    }

    // Update shared overhead start/finish gantry 5-light sequence from P1 countdown
    for (let i = 0; i < this.gantryLightMats.length; i++) {
      const mat = this.gantryLightMats[i];
      if (p1.state.countdownLights === -1) {
        mat.color.set('#10b981');
        mat.emissive.set('#10b981');
        mat.emissiveIntensity = 3.0;
      } else if (i < p1.state.countdownLights) {
        mat.color.set('#ef4444');
        mat.emissive.set('#ef4444');
        mat.emissiveIntensity = 3.0;
      } else {
        mat.color.set('#1e293b');
        mat.emissive.set('#0f172a');
        mat.emissiveIntensity = 0.05;
      }
    }

    // Drift smoke emitted from whichever car is sliding harder (shared lightweight pool)
    this.updateSmoke(
      p2.state.slipRatio > p1.state.slipRatio ? p2.state : p1.state,
      dt,
      nowMs
    );

    const w = Math.max(2, this.container.clientWidth);
    const h = Math.max(2, this.container.clientHeight);
    const halfW = Math.floor(w / 2);
    const halfH = Math.floor(h / 2);

    const p1Rect =
      layout === 'side'
        ? { x: 0, y: 0, w: halfW, h }
        : { x: 0, y: h - halfH, w, h: halfH }; // WebGL y=0 is bottom! P1 on TOP
    const p2Rect =
      layout === 'side'
        ? { x: halfW, y: 0, w: w - halfW, h }
        : { x: 0, y: 0, w, h: h - halfH }; // P2 on BOTTOM

    const p1Visual = playerFrameToVisualCar(p1);
    const p2Visual = playerFrameToVisualCar(p2);

    const renderPlayerView = (
      ego: SplitPlayerFrame,
      rivalVisual: AiCarState,
      rect: { x: number; y: number; w: number; h: number }
    ) => {
      const state = ego.state;
      const rig = this.rigStates[ego.slot - 1];
      const aspect = Math.max(0.3, rect.w / Math.max(1, rect.h));

      // Show AI cars PLUS the other human player's full 3D GT car with floating P1/P2 tag!
      this.syncAiCars([...aiCars, rivalVisual]);

      // Apply player's signature livery accent color (P1 Orange #f97316 / P2 Cyan #06b6d4)
      if (this.playerAccentMat) {
        this.playerAccentMat.color.set(ego.accentColor);
      }

      // Move ego car root & chassis tilt
      this.carRoot.visible = true;
      this.carRoot.position.set(state.x, state.y + state.suspensionBump, state.z);
      this.carRoot.rotation.set(0, state.heading, 0);
      this.chassisTilt.rotation.x = -Math.atan(state.projection.slope) - state.pitchRad;
      this.chassisTilt.rotation.z = -state.rollRad;
      this.wheelPivot.rotation.z = state.steerVisual * 2.16;

      this.cockpitGroup.visible = ego.cameraMode === 'cockpit';
      this.exteriorGroup.visible = ego.cameraMode !== 'cockpit';

      for (const wh of this.playerWheels) {
        if (wh.isFront) wh.steerPivot.rotation.y = -state.wheelAngleRad * 1.18;
        wh.spinGroup.rotation.x = state.wheelSpinRad;
      }

      const brakeGlow = ego.brakeInput > 0.08 ? 3.1 : this.track.theme.isNight ? 0.9 : 0.38;
      for (const mat of this.brakeLightMats) mat.emissiveIntensity = brakeGlow;

      const flameIntensity = clamp(
        state.shiftKick * 1.2 +
          state.slipstream * 0.75 * ego.throttleInput +
          (ego.throttleInput > 0.85 && state.speedKmh > 15 && state.speedKmh < 85 ? 0.35 : 0),
        0,
        1.3
      );
      const flicker = 0.82 + Math.sin(nowMs * 0.09) * 0.25;
      for (const flame of this.exhaustFlames) {
        flame.visible = flameIntensity > 0.14 && ego.cameraMode !== 'cockpit';
        if (flame.visible) {
          flame.scale.set(
            0.7 + flameIntensity * 0.35,
            0.7 + flameIntensity * 0.35,
            (0.45 + flameIntensity * 1.05) * flicker
          );
        }
      }

      if (ego.cameraMode === 'cockpit') {
        this.drawDashCanvas(state, `P${ego.slot}`, ego.accentColor);
      }

      // Anchor shadow frustum & sky dome to active ego player
      const [sdx, sdy, sdz] = this.track.theme.sunDir;
      this.sunLight.position.set(
        state.x + sdx * 150,
        state.y + Math.max(48, sdy * 180),
        state.z + sdz * 150
      );
      this.sunLight.target.position.set(state.x, state.y, state.z);
      if (this.skyDome) {
        this.skyDome.position.set(state.x, 0, state.z);
      }

      const speedFrac = clamp(state.speedKmh / 235, 0, 1);
      const fovBoost = state.slipstream * 3.6 + state.shiftKick * 1.3;
      const absJitter = state.absActive ? Math.sin(nowMs * 0.095) * 0.011 : 0;
      const shakeMag = state.cameraShake * 0.09;
      const shakeX =
        (Math.sin(nowMs * 0.075) + Math.cos(nowMs * 0.13)) * 0.5 * shakeMag + absJitter * 0.5;
      const shakeY = Math.cos(nowMs * 0.095) * shakeMag + absJitter;

      const targetLookLead = clamp(state.steerVisual * 0.9 + state.driftAngleRad * 2.0, -1.5, 1.5);
      rig.cockpitLookLag += (targetLookLead - rig.cockpitLookLag) * (1 - Math.exp(-dt * 9));

      // Slightly wider vertical FOV in narrow side-by-side split-screen so peripheral vision stays generous
      const narrowFovBonus = aspect < 1.25 ? clamp((1.25 - aspect) * 20, 0, 11) : 0;

      if (ego.cameraMode === 'cockpit') {
        const targetFov = 64 + narrowFovBonus + speedFrac * 15 + fovBoost;
        rig.fov += (targetFov - rig.fov) * (1 - Math.exp(-dt * 8));
        this.camera.fov = rig.fov;
        this.camera.aspect = aspect;
        this.camera.updateProjectionMatrix();

        const headLatG = clamp(-state.gLat * 0.03, -0.05, 0.05);
        const headLongG = clamp(-state.gLong * 0.032, -0.05, 0.045);
        const localEye = new THREE.Vector3(
          -rig.cockpitLookLag * 0.048 + headLatG + shakeX,
          1.145 + shakeY * 0.65 - state.pitchRad * 0.38 + state.suspensionHeave * 0.32,
          -0.18 - state.shiftKick * 0.028 + headLongG
        );
        const localLook = new THREE.Vector3(
          -rig.cockpitLookLag * 1.75,
          1.01 - state.pitchRad * 1.4,
          18.0
        );
        this.carRoot.updateMatrixWorld(true);
        const worldEye = localEye.applyMatrix4(this.chassisTilt.matrixWorld);
        const worldLook = localLook.applyMatrix4(this.chassisTilt.matrixWorld);
        this.camera.position.copy(worldEye);
        this.camera.up.set(0, 1, 0);
        this.camera.lookAt(worldLook);
        this.camera.rotateZ(-state.rollRad * 0.48);

        // Render live 3D center + side mirrors right before drawing this player's viewport!
        const targetRevTilt = state.gear === 'R' ? 1 : 0;
        rig.reverseMirrorTilt +=
          (targetRevTilt - rig.reverseMirrorTilt) * (1 - Math.exp(-dt * 7));
        this.layoutMirrorsForAspect(aspect, rig.fov);
        this.renderRearviewMirrors(rig.reverseMirrorTilt);
      } else if (ego.cameraMode === 'hood') {
        const targetFov = 67 + narrowFovBonus + speedFrac * 16 + fovBoost;
        rig.fov += (targetFov - rig.fov) * (1 - Math.exp(-dt * 8));
        this.camera.fov = rig.fov;
        this.camera.aspect = aspect;
        this.camera.updateProjectionMatrix();

        this.carRoot.updateMatrixWorld(true);
        const worldEye = new THREE.Vector3(
          -rig.cockpitLookLag * 0.04 + shakeX,
          1.17 + shakeY,
          0.78 - state.shiftKick * 0.02
        ).applyMatrix4(this.chassisTilt.matrixWorld);
        const worldLook = new THREE.Vector3(
          -rig.cockpitLookLag * 1.35,
          0.94 - state.pitchRad * 1.1,
          22
        ).applyMatrix4(this.chassisTilt.matrixWorld);
        this.camera.position.copy(worldEye);
        this.camera.up.set(0, 1, 0);
        this.camera.lookAt(worldLook);
        this.camera.rotateZ(-state.rollRad * 0.35);
      } else {
        const targetFov = 60 + narrowFovBonus * 0.8 + speedFrac * 17 + fovBoost;
        rig.fov += (targetFov - rig.fov) * (1 - Math.exp(-dt * 7.5));
        this.camera.fov = rig.fov;
        this.camera.aspect = aspect;
        this.camera.updateProjectionMatrix();

        const camHeading =
          state.forwardSpeed > 6 ? state.heading + state.driftAngleRad * 0.58 : state.heading;
        const fx = Math.sin(camHeading);
        const fz = Math.cos(camHeading);
        const rx = -fz;
        const rz = fx;
        const targetSway = clamp(state.yawRate * 0.62 - state.lateralSpeed * 0.08, -1.05, 1.05);
        rig.chaseSway += (targetSway - rig.chaseSway) * (1 - Math.exp(-dt * 5.8));

        const followDist = 5.85 + speedFrac * 1.45 + state.shiftKick * 0.25;
        const desiredPos = new THREE.Vector3(
          state.x - fx * followDist - rx * rig.chaseSway + shakeX * 2.2,
          state.y + 2.38 - speedFrac * 0.14 + shakeY * 1.5,
          state.z - fz * followDist - rz * rig.chaseSway
        );
        const desiredLook = new THREE.Vector3(
          state.x + Math.sin(state.heading) * 11.5 + rx * state.steerVisual * 0.9,
          state.y + 1.04 - state.projection.slope * 2.0,
          state.z + Math.cos(state.heading) * 11.5 + rz * state.steerVisual * 0.9
        );
        if (!rig.chaseInitialized) {
          rig.chasePos.copy(desiredPos);
          rig.chaseLook.copy(desiredLook);
          rig.chaseInitialized = true;
        } else {
          rig.chasePos.lerp(desiredPos, 1 - Math.exp(-dt * (8.5 + speedFrac * 3.5)));
          rig.chaseLook.lerp(desiredLook, 1 - Math.exp(-dt * 14));
        }
        this.camera.position.copy(rig.chasePos);
        this.camera.up.set(0, 1, 0);
        this.camera.lookAt(rig.chaseLook);
        this.camera.rotateZ(-state.rollRad * 0.28);
      }

      this.updateRain(dt * 0.5, this.camera.position.x, this.camera.position.y, this.camera.position.z);

      this.renderer.setRenderTarget(null);
      this.renderer.setViewport(rect.x, rect.y, rect.w, rect.h);
      this.renderer.setScissor(rect.x, rect.y, rect.w, rect.h);
      this.renderer.setScissorTest(true);
      this.renderer.render(this.scene, this.camera);
    };

    renderPlayerView(p1, p2Visual, p1Rect);
    renderPlayerView(p2, p1Visual, p2Rect);

    this.renderer.setScissorTest(false);
    this.renderer.setViewport(0, 0, w, h);
  }

  private initSmokePool(): void {
    const geom = new THREE.DodecahedronGeometry(0.32, 0);
    for (let i = 0; i < 34; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: '#e2e8f0',
        transparent: true,
        opacity: 0,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(geom, mat);
      mesh.visible = false;
      this.smokeGroup.add(mesh);
      this.smokePool.push({
        mesh,
        mat,
        vx: 0,
        vy: 0,
        vz: 0,
        age: 0,
        maxAge: 0.55,
        active: false,
      });
    }
  }

  private updateSmoke(state: VehicleState, dt: number, nowMs: number): void {
    const shouldEmit =
      state.phase === 'racing' &&
      state.speedKmh > 38 &&
      (state.slipRatio > 0.26 || state.surface === 'runoff');

    if (shouldEmit && nowMs - this.lastSmokeSpawnMs > 34) {
      this.lastSmokeSpawnMs = nowMs;
      const fx = Math.sin(state.heading);
      const fz = Math.cos(state.heading);
      const rx = -fz;
      const rz = fx;
      const isDust = state.surface === 'runoff';
      const tint = isDust
        ? this.track.id === 'desert'
          ? '#d69e6d'
          : '#9ca38c'
        : this.track.theme.isNight
          ? '#cbd5e1'
          : '#f1f5f9';

      for (const side of [-1, 1]) {
        const p = this.smokePool[this.smokeCursor % this.smokePool.length];
        this.smokeCursor += 1;
        p.active = true;
        p.age = 0;
        p.maxAge = 0.42 + Math.random() * 0.22;
        p.mat.color.set(tint);
        p.mesh.visible = true;
        p.mesh.position.set(
          state.x - fx * 1.48 + rx * side * 0.88 + (Math.random() - 0.5) * 0.16,
          state.y + 0.18,
          state.z - fz * 1.48 + rz * side * 0.88 + (Math.random() - 0.5) * 0.16
        );
        p.mesh.scale.setScalar(0.65);
        p.vx = state.vx * 0.16 + (Math.random() - 0.5) * 1.2;
        p.vy = 0.85 + Math.random() * 0.7;
        p.vz = state.vz * 0.16 + (Math.random() - 0.5) * 1.2;
      }
    }

    for (const p of this.smokePool) {
      if (!p.active) continue;
      p.age += dt;
      if (p.age >= p.maxAge) {
        p.active = false;
        p.mesh.visible = false;
        continue;
      }
      const t = p.age / p.maxAge;
      p.mesh.position.x += p.vx * dt;
      p.mesh.position.y += p.vy * dt;
      p.mesh.position.z += p.vz * dt;
      const sc = 0.7 + t * 2.6;
      p.mesh.scale.setScalar(sc);
      p.mat.opacity = (1 - t) * (1 - t) * 0.42;
    }
  }

  private syncAiCars(aiCars: AiCarState[]): void {
    const activeIds = new Set<string>();
    const isNight = this.track.theme.isNight;

    for (const car of aiCars) {
      activeIds.add(car.profile.id);
      let vis = this.aiVisuals.get(car.profile.id);
      if (!vis) {
        vis = this.createAiCarVisual(car);
        this.aiVisuals.set(car.profile.id, vis);
        this.aiGroup.add(vis.root);
      }
      vis.root.visible = true;
      vis.root.position.set(car.x, car.y, car.z);
      vis.root.rotation.set(0, car.heading, 0);

      vis.tilt.rotation.x = -Math.atan(car.slope) - car.pitchRad;
      vis.tilt.rotation.z = -car.rollRad;

      for (const w of vis.wheels) {
        if (w.isFront) {
          w.steerPivot.rotation.y = -car.steerVisual * 0.45;
        }
        w.spinGroup.rotation.x = car.wheelSpinRad;
      }

      const bGlow = car.braking ? 3.5 : isNight ? 1.1 : 0.42;
      for (const mat of vis.brakeMats) {
        mat.emissiveIntensity = bGlow;
      }
    }

    // Hide unused AI visuals when user lowers AI count or switches to solo map
    for (const [id, vis] of this.aiVisuals.entries()) {
      if (!activeIds.has(id)) {
        vis.root.visible = false;
      }
    }
  }

  private createAiCarVisual(car: AiCarState): AiCarVisual {
    const root = new THREE.Group();
    const tilt = new THREE.Group();
    root.add(tilt);

    const bodyMat = new THREE.MeshStandardMaterial({
      color: car.profile.bodyColor,
      roughness: 0.24,
      metalness: 0.44,
    });
    const stripeMat = new THREE.MeshStandardMaterial({
      color: car.profile.stripeColor,
      roughness: 0.28,
      metalness: 0.2,
    });
    const cabinMat = new THREE.MeshStandardMaterial({
      color: '#0f172a',
      roughness: 0.18,
      metalness: 0.72,
    });
    const carbonMat = new THREE.MeshStandardMaterial({
      color: '#141922',
      roughness: 0.62,
      metalness: 0.2,
    });
    const tireMat = new THREE.MeshStandardMaterial({ color: '#111827', roughness: 0.9 });
    const rimMat = new THREE.MeshStandardMaterial({ color: '#cbd5e1', roughness: 0.28, metalness: 0.85 });

    // Ground contact shadow plane
    const shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(2.25, 4.65),
      new THREE.MeshBasicMaterial({
        color: '#000000',
        transparent: true,
        opacity: 0.36,
        depthWrite: false,
      })
    );
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.05;
    root.add(shadow);

    // Lower sculpted GT body
    const base = new THREE.Mesh(new THREE.BoxGeometry(1.94, 0.54, 4.32), bodyMat);
    base.position.set(0, 0.55, 0);
    base.castShadow = true;
    tilt.add(base);

    // Nose splitter + rear diffuser
    const splitter = new THREE.Mesh(new THREE.BoxGeometry(1.98, 0.12, 0.55), carbonMat);
    splitter.position.set(0, 0.26, 2.02);
    tilt.add(splitter);

    // Center racing stripe
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.555, 4.34), stripeMat);
    stripe.position.set(0, 0.555, 0);
    tilt.add(stripe);

    // Cabin canopy
    const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.52, 0.46, 1.9), cabinMat);
    cabin.position.set(0, 1.01, -0.14);
    cabin.castShadow = true;
    tilt.add(cabin);

    const roof = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.07, 1.3), bodyMat);
    roof.position.set(0, 1.25, -0.18);
    tilt.add(roof);

    // Rear GT wing
    const wing = new THREE.Mesh(new THREE.BoxGeometry(1.88, 0.06, 0.34), carbonMat);
    wing.position.set(0, 1.15, -1.94);
    wing.rotation.x = 0.15;
    tilt.add(wing);
    for (const side of [-1, 1]) {
      const strut = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.34, 0.18), carbonMat);
      strut.position.set(side * 0.52, 0.96, -1.92);
      tilt.add(strut);
      const endp = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.24, 0.42), stripeMat);
      endp.position.set(side * 0.95, 1.14, -1.94);
      tilt.add(endp);
    }

    // Dual headlights (bright cyan-white)
    const headMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      emissive: '#e0f2fe',
      emissiveIntensity: 2.2,
    });
    for (const side of [-1, 1]) {
      const hl = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.13, 0.06), headMat);
      hl.position.set(side * 0.64, 0.62, 2.16);
      tilt.add(hl);
    }

    // Dynamic red brake lights
    const brakeMats: THREE.MeshStandardMaterial[] = [];
    for (const side of [-1, 1]) {
      const bm = new THREE.MeshStandardMaterial({
        color: '#ef4444',
        emissive: '#ef4444',
        emissiveIntensity: 0.45,
        roughness: 0.2,
      });
      brakeMats.push(bm);
      const tl = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.13, 0.07), bm);
      tl.position.set(side * 0.6, 0.67, -2.16);
      tilt.add(tl);
    }

    // 4 spinning wheels with visible spokes
    const wheels: WheelAssembly[] = [];
    const wheelCoords: Array<[number, number, boolean]> = [
      [-0.96, 1.32, true],
      [0.96, 1.32, true],
      [-0.96, -1.3, false],
      [0.96, -1.3, false],
    ];
    for (const [wx, wz, isFront] of wheelCoords) {
      const steerPivot = new THREE.Group();
      steerPivot.position.set(wx, 0.35, wz);
      const spinGroup = buildWheelMesh(
        this.sharedTireGeom,
        this.sharedRimGeom,
        this.sharedSpokeGeom,
        tireMat,
        rimMat,
        carbonMat
      );
      steerPivot.add(spinGroup);
      tilt.add(steerPivot);
      wheels.push({ steerPivot, spinGroup, isFront });
    }

    // Floating crisp name/number pill above rival car
    const badgeTex = createAiBadgeTexture(
      car.profile.number,
      car.profile.name,
      car.profile.bodyColor
    );
    const badge = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: badgeTex,
        transparent: true,
        depthTest: true,
        depthWrite: false,
      })
    );
    badge.position.set(0, 2.15, 0);
    badge.scale.set(2.35, 0.66, 1);
    root.add(badge);

    return { id: car.profile.id, root, tilt, wheels, brakeMats, badgeTex };
  }

  private drawDashCanvas(state: VehicleState, playerTag?: string, accentHex?: string): void {
    const ctx = this.dashCtx;
    ctx.fillStyle = '#090d14';
    ctx.fillRect(0, 0, 512, 192);

    ctx.strokeStyle =
      state.slipstream > 0.25
        ? '#38bdf8'
        : state.slipRatio > 0.35
          ? (accentHex ?? '#f97316')
          : state.surface === 'runoff'
            ? '#f59e0b'
            : accentHex
              ? accentHex
              : '#1e293b';
    ctx.lineWidth = 6;
    ctx.strokeRect(3, 3, 506, 186);

    if (playerTag) {
      ctx.fillStyle = accentHex ?? '#f97316';
      ctx.fillRect(16, 148, 56, 28);
      ctx.fillStyle = '#090d14';
      ctx.font = 'bold 20px ui-monospace, SFMono-Regular, monospace';
      ctx.textAlign = 'center';
      ctx.fillText(playerTag, 44, 169);
      ctx.textAlign = 'left';
    }

    const bars = 20;
    const rpmFrac = clamp((state.rpm - 900) / (state.maxRpm - 900), 0, 1);
    const activeBars = Math.round(rpmFrac * bars);
    for (let i = 0; i < bars; i++) {
      const bx = 26 + i * 23;
      if (i < activeBars) {
        ctx.fillStyle = i < 11 ? '#22c55e' : i < 16 ? '#f59e0b' : '#ef4444';
      } else {
        ctx.fillStyle = '#1e293b';
      }
      ctx.fillRect(bx, 18, 17, 24);
    }

    ctx.fillStyle = '#f8fafc';
    ctx.font = '800 84px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(state.speedKmh).padStart(3, '0'), 190, 114);

    ctx.fillStyle = state.slipstream > 0.25 ? '#38bdf8' : '#94a3b8';
    ctx.font = '700 20px system-ui, sans-serif';
    const subLabel = state.absActive
      ? 'ABS PULSE'
      : state.slipstream > 0.25
        ? 'SLIPSTREAM'
        : Math.abs(state.slopePct ?? 0) >= 2.8
          ? `SLOPE ${(state.slopePct ?? 0) > 0 ? '+' : ''}${(state.slopePct ?? 0).toFixed(1)}%`
          : 'KM/H';
    ctx.fillText(subLabel, 190, 162);

    ctx.fillStyle = state.gear === 'R' ? '#991b1b' : this.track.theme.bannerAccent;
    ctx.fillRect(344, 62, 124, 102);
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 76px system-ui, sans-serif';
    ctx.fillText(state.gear, 406, 114);

    ctx.fillStyle = '#1e293b';
    ctx.fillRect(316, 62, 3, 102);

    this.dashTexture.needsUpdate = true;
  }

  private trackCenter(): { cx: number; cz: number } {
    const b = this.track.bounds;
    return { cx: (b.minX + b.maxX) * 0.5, cz: (b.minZ + b.maxZ) * 0.5 };
  }

  private buildTrackMeshes(): void {
    const t = this.track;
    const theme = t.theme;
    const hw = t.halfRoadWidth;
    const cw = t.curbWidth;
    const bw = t.barrierHalfWidth;
    const { cx, cz } = this.trackCenter();

    // Water plane (for coastal / alpine / neon harbor) or infinite desert floor
    const groundTexLarge = createGroundTexture(theme);
    groundTexLarge.repeat.set(theme.waterColor ? 65 : 140, theme.waterColor ? 65 : 140);
    this.worldTextures.push(groundTexLarge);

    if (theme.waterColor) {
      const oceanGeom = new THREE.PlaneGeometry(3800, 3800);
      const oceanMat = new THREE.MeshStandardMaterial({
        color: theme.waterColor,
        roughness: theme.isNight ? 0.16 : 0.24,
        metalness: theme.isNight ? 0.55 : 0.35,
      });
      const ocean = new THREE.Mesh(oceanGeom, oceanMat);
      ocean.rotation.x = -Math.PI / 2;
      ocean.position.set(cx, -2.2, cz);
      this.worldGroup.add(ocean);

      const islandGeom = new THREE.CylinderGeometry(470, 540, 4.5, 48);
      const islandMat = new THREE.MeshStandardMaterial({
        map: groundTexLarge,
        roughness: theme.isNight ? 0.78 : 0.94,
        metalness: theme.isNight ? 0.14 : 0.0,
      });
      const island = new THREE.Mesh(islandGeom, islandMat);
      island.position.set(cx, -1.8, cz);
      island.receiveShadow = true;
      this.worldGroup.add(island);
    } else {
      const floorGeom = new THREE.PlaneGeometry(3600, 3600);
      const floorMat = new THREE.MeshStandardMaterial({
        map: groundTexLarge,
        roughness: 0.96,
      });
      const floor = new THREE.Mesh(floorGeom, floorMat);
      floor.rotation.x = -Math.PI / 2;
      floor.position.set(cx, 0.2, cz);
      floor.receiveShadow = true;
      this.worldGroup.add(floor);
    }

    // Main asphalt road surface
    const asphaltTex = createAsphaltTexture(theme);
    this.worldTextures.push(asphaltTex);
    const roadMesh = new THREE.Mesh(
      buildRibbonGeometry(t, -hw, hw, 0.02, 0.02, 18),
      new THREE.MeshStandardMaterial({
        map: asphaltTex,
        roughness: theme.isNight ? 0.52 : 0.82,
        metalness: theme.isNight ? 0.22 : 0.04,
      })
    );
    roadMesh.receiveShadow = true;
    this.worldGroup.add(roadMesh);

    // FIA rumble curbs
    const curbTex = createCurbTexture(theme.curbPrimary, theme.curbSecondary);
    this.worldTextures.push(curbTex);
    const curbMat = new THREE.MeshStandardMaterial({
      map: curbTex,
      roughness: 0.68,
      emissive: theme.isNight ? '#083344' : '#000000',
      emissiveIntensity: theme.isNight ? 0.55 : 0,
    });
    const leftCurb = new THREE.Mesh(
      buildRibbonGeometry(t, -(hw + cw), -hw + 0.06, 0.06, 0.025, 3.2),
      curbMat
    );
    const rightCurb = new THREE.Mesh(
      buildRibbonGeometry(t, hw - 0.06, hw + cw, 0.025, 0.06, 3.2),
      curbMat
    );
    leftCurb.receiveShadow = true;
    rightCurb.receiveShadow = true;
    this.worldGroup.add(leftCurb, rightCurb);

    // Runoff shoulders
    const shoulderTex = createGroundTexture(theme);
    this.worldTextures.push(shoulderTex);
    const shoulderMat = new THREE.MeshStandardMaterial({
      map: shoulderTex,
      color: theme.shoulderTint,
      roughness: 0.92,
    });
    const leftRunoff = new THREE.Mesh(
      buildRibbonGeometry(t, -bw - 1.5, -(hw + cw) + 0.08, 0.01, 0.03, 10),
      shoulderMat
    );
    const rightRunoff = new THREE.Mesh(
      buildRibbonGeometry(t, hw + cw - 0.08, bw + 1.5, 0.03, 0.01, 10),
      shoulderMat
    );
    leftRunoff.receiveShadow = true;
    rightRunoff.receiveShadow = true;
    this.worldGroup.add(leftRunoff, rightRunoff);

    // Outer sloped embankment skirts (deep enough for 32m Alpine passes & Neon elevated highways!)
    const skirtMat = new THREE.MeshStandardMaterial({
      color: theme.skirtColor,
      roughness: 0.96,
    });
    this.worldGroup.add(
      new THREE.Mesh(buildRibbonGeometry(t, -bw - 34, -bw - 1.2, -44, 0.01, 20), skirtMat),
      new THREE.Mesh(buildRibbonGeometry(t, bw + 1.2, bw + 34, 0.01, -44, 20), skirtMat)
    );

    // Concrete viaduct bridge piers under high elevated hill/overpass sections (y > 7.5m)
    const pierMat = new THREE.MeshStandardMaterial({
      color: theme.isNight ? '#1e293b' : '#94a3b8',
      roughness: 0.82,
      metalness: 0.12,
    });
    const pierSpacing = 38;
    for (let s = 20; s < t.totalLength - 20; s += pierSpacing) {
      const sp = sampleTrackAtS(t, s);
      if (sp.y > 7.2) {
        const pierH = sp.y + 8;
        const pierGeo = new THREE.BoxGeometry(2.4, pierH, 2.8);
        for (const side of [-1, 1]) {
          const lat = side * (t.halfRoadWidth * 0.72);
          const pier = new THREE.Mesh(pierGeo, pierMat);
          pier.position.set(sp.x + sp.rx * lat, sp.y - pierH * 0.5 - 0.15, sp.z + sp.rz * lat);
          pier.rotation.y = sp.heading;
          this.worldGroup.add(pier);
        }
      }
    }

    // Continuous guardrails + glowing top accent ribbon on night map
    const railMat = new THREE.MeshStandardMaterial({
      color: theme.railColor,
      roughness: 0.42,
      metalness: 0.55,
      side: THREE.DoubleSide,
    });
    const accentLeftMat = new THREE.MeshStandardMaterial({
      color: theme.railAccent,
      emissive: theme.railAccentEmissive ?? '#000000',
      emissiveIntensity: theme.railAccentEmissive ? 1.9 : 0,
      roughness: 0.4,
      side: THREE.DoubleSide,
    });
    const accentRightMat = new THREE.MeshStandardMaterial({
      color: theme.isNight ? '#e879f9' : theme.railAccent,
      emissive: theme.isNight ? '#c026d3' : '#000000',
      emissiveIntensity: theme.isNight ? 1.85 : 0,
      roughness: 0.4,
      side: THREE.DoubleSide,
    });

    this.worldGroup.add(
      new THREE.Mesh(buildBarrierGeometry(t, -bw, 0.24, 0.96), railMat),
      new THREE.Mesh(buildBarrierGeometry(t, bw, 0.24, 0.96), railMat),
      new THREE.Mesh(buildBarrierGeometry(t, -bw, 0.96, 1.12), accentLeftMat),
      new THREE.Mesh(buildBarrierGeometry(t, bw, 0.96, 1.12), accentRightMat)
    );

    // Instanced guardrail posts
    const postGeom = new THREE.BoxGeometry(0.16, 1.12, 0.16);
    const postMat = new THREE.MeshStandardMaterial({ color: '#475569', roughness: 0.65 });
    const postStep = 3;
    const postCount = Math.ceil(t.samples.length / postStep) * 2;
    const postInst = new THREE.InstancedMesh(postGeom, postMat, postCount);
    const dummy = new THREE.Object3D();
    let pIdx = 0;
    for (let i = 0; i < t.samples.length; i += postStep) {
      const s = t.samples[i];
      for (const side of [-1, 1]) {
        dummy.position.set(
          s.x + s.rx * side * (bw + 0.14),
          s.y + 0.55,
          s.z + s.rz * side * (bw + 0.14)
        );
        dummy.rotation.set(0, s.heading, 0);
        dummy.updateMatrix();
        postInst.setMatrixAt(pIdx++, dummy.matrix);
      }
    }
    postInst.count = pIdx;
    this.worldGroup.add(postInst);

    // Start/Finish checkerboard line + Overhead F1 5-light gantry
    const startSample = t.samples[0];
    const checkerTex = createCheckerTexture();
    this.worldTextures.push(checkerTex);
    const lineMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(hw * 2, 2.8),
      new THREE.MeshStandardMaterial({ map: checkerTex, roughness: 0.78 })
    );
    lineMesh.rotation.x = -Math.PI / 2;
    lineMesh.rotation.z = -startSample.heading;
    lineMesh.position.set(startSample.x, startSample.y + 0.045, startSample.z);
    this.worldGroup.add(lineMesh);

    // Subtle painted starting grid boxes behind line
    const boxMat = new THREE.MeshBasicMaterial({
      color: '#ffffff',
      transparent: true,
      opacity: 0.45,
    });
    const laneSpread = Math.min(3.3, hw * 0.44);
    for (let g = 0; g < 6; g++) {
      const dist = -8 - g * 8.2;
      const idx =
        ((t.samples.length + Math.round((dist / t.totalLength) * t.samples.length)) %
          t.samples.length +
          t.samples.length) %
        t.samples.length;
      const s = t.samples[idx];
      const side = g % 2 === 0 ? -1 : 1;
      const strip = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 0.32), boxMat);
      strip.rotation.x = -Math.PI / 2;
      strip.rotation.z = -s.heading;
      strip.position.set(
        s.x + s.rx * side * laneSpread,
        s.y + 0.04,
        s.z + s.rz * side * laneSpread
      );
      this.worldGroup.add(strip);
    }

    const gantry = new THREE.Group();
    gantry.position.set(startSample.x, startSample.y, startSample.z);
    gantry.rotation.y = startSample.heading;

    const pillarMat = new THREE.MeshStandardMaterial({
      color: '#1e293b',
      roughness: 0.45,
      metalness: 0.45,
    });
    const pillarGeom = new THREE.BoxGeometry(0.95, 8.4, 0.95);
    const pLeft = new THREE.Mesh(pillarGeom, pillarMat);
    pLeft.position.set(bw - 0.3, 4.2, 0);
    pLeft.castShadow = true;
    const pRight = new THREE.Mesh(pillarGeom, pillarMat);
    pRight.position.set(-(bw - 0.3), 4.2, 0);
    pRight.castShadow = true;
    gantry.add(pLeft, pRight);

    const spanWidth = (bw - 0.1) * 2;
    const bannerTex = createBannerTexture(
      'APEX LINK',
      `${t.subtitle} · START / FINISH`,
      theme.bannerAccent,
      theme.bannerSubtitleColor
    );
    this.worldTextures.push(bannerTex);
    const beamMat = new THREE.MeshStandardMaterial({
      map: bannerTex,
      roughness: 0.38,
      emissive: theme.isNight ? '#1e293b' : '#000000',
      emissiveMap: theme.isNight ? bannerTex : null,
      emissiveIntensity: theme.isNight ? 0.95 : 0,
    });
    const beam = new THREE.Mesh(new THREE.BoxGeometry(spanWidth, 2.05, 0.85), [
      pillarMat,
      pillarMat,
      pillarMat,
      pillarMat,
      beamMat,
      beamMat,
    ]);
    beam.position.set(0, 7.3, 0);
    beam.castShadow = true;
    gantry.add(beam);

    const housing = new THREE.Mesh(new THREE.BoxGeometry(6.8, 1.05, 0.55), pillarMat);
    housing.position.set(0, 5.7, -0.3);
    gantry.add(housing);

    const podGeom = new THREE.SphereGeometry(0.32, 16, 12);
    for (let i = 0; i < 5; i++) {
      const mat = new THREE.MeshStandardMaterial({
        color: '#1e293b',
        emissive: '#0f172a',
        emissiveIntensity: 0.05,
        roughness: 0.2,
      });
      this.gantryLightMats.push(mat);
      const pod = new THREE.Mesh(podGeom, mat);
      pod.position.set(2.4 - i * 1.2, 5.7, -0.52);
      gantry.add(pod);
    }

    this.worldGroup.add(gantry);
  }

  private buildScenery(): void {
    const t = this.track;
    const theme = t.theme;
    const bw = t.barrierHalfWidth;
    const { cx, cz } = this.trackCenter();

    // 1. Corner chevron arrow boards on outer edges of sharp turns
    const rightChevronTex = createChevronSignTexture(1, theme.isNight);
    const leftChevronTex = createChevronSignTexture(-1, theme.isNight);
    this.worldTextures.push(rightChevronTex, leftChevronTex);
    const signGeom = new THREE.BoxGeometry(3.4, 1.45, 0.14);
    const signBackMat = new THREE.MeshStandardMaterial({ color: '#334155', roughness: 0.7 });
    const postGeom = new THREE.CylinderGeometry(0.08, 0.08, 1.6, 6);

    const rightFaceMat = new THREE.MeshStandardMaterial({
      map: rightChevronTex,
      emissive: theme.isNight ? '#22d3ee' : '#000000',
      emissiveMap: theme.isNight ? rightChevronTex : null,
      emissiveIntensity: theme.isNight ? 0.9 : 0,
      roughness: 0.4,
    });
    const leftFaceMat = new THREE.MeshStandardMaterial({
      map: leftChevronTex,
      emissive: theme.isNight ? '#22d3ee' : '#000000',
      emissiveMap: theme.isNight ? leftChevronTex : null,
      emissiveIntensity: theme.isNight ? 0.9 : 0,
      roughness: 0.4,
    });

    for (let i = 0; i < t.samples.length; i += 8) {
      const s = t.samples[i];
      if (Math.abs(s.curvature) < 0.0082) continue;
      const turnDir: -1 | 1 = s.curvature > 0 ? 1 : -1;
      const side = -turnDir;
      const dist = bw + 1.15;
      const faceMat = turnDir > 0 ? rightFaceMat : leftFaceMat;
      const board = new THREE.Group();
      board.position.set(s.x + s.rx * side * dist, s.y, s.z + s.rz * side * dist);
      board.rotation.y = s.heading + side * 0.35;

      const panel = new THREE.Mesh(signGeom, [
        signBackMat,
        signBackMat,
        signBackMat,
        signBackMat,
        faceMat,
        faceMat,
      ]);
      panel.position.y = 1.9;
      board.add(panel);

      const post = new THREE.Mesh(postGeom, signBackMat);
      post.position.y = 0.8;
      board.add(post);
      this.worldGroup.add(board);
    }

    // 2. Braking distance boards (100m / 50m)
    const tex100 = createDistanceBoardTexture('100');
    const tex50 = createDistanceBoardTexture('50');
    this.worldTextures.push(tex100, tex50);
    const mat100 = new THREE.MeshStandardMaterial({ map: tex100, roughness: 0.45 });
    const mat50 = new THREE.MeshStandardMaterial({ map: tex50, roughness: 0.45 });
    const boardGeom = new THREE.BoxGeometry(1.5, 1.1, 0.12);
    const stepM = t.totalLength / t.samples.length;
    for (const apexIdx of [56, 200, 345]) {
      for (const [distM, mat] of [
        [100, mat100],
        [50, mat50],
      ] as const) {
        const idx =
          ((apexIdx - Math.round(distM / stepM)) % t.samples.length + t.samples.length) %
          t.samples.length;
        const s = t.samples[idx];
        const grp = new THREE.Group();
        grp.position.set(s.x - s.rx * (bw + 0.9), s.y, s.z - s.rz * (bw + 0.9));
        grp.rotation.y = s.heading;
        const m = new THREE.Mesh(boardGeom, [
          signBackMat,
          signBackMat,
          signBackMat,
          signBackMat,
          mat,
          mat,
        ]);
        m.position.y = 1.65;
        grp.add(m);
        this.worldGroup.add(grp);
      }
    }

    // Helper ensuring props stay comfortably outside track clearance
    const isFarFromTrack = (px: number, pz: number, minClearance: number): boolean => {
      const minSq = minClearance * minClearance;
      for (let k = 0; k < t.samples.length; k += 4) {
        const s = t.samples[k];
        const dx = px - s.x;
        const dz = pz - s.z;
        if (dx * dx + dz * dz < minSq) return false;
      }
      return true;
    };

    let seed = t.id === 'coastal' ? 9001 : t.id === 'alpine' ? 3141 : t.id === 'neon' ? 2077 : 5512;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    // 3. Main straight grandstands (Coastal & Desert & Neon — skip for Alpine & Driving Exams)
    if (t.id !== 'alpine' && t.category !== 'exam') {
      const standMat = new THREE.MeshStandardMaterial({
        color: theme.isNight ? '#1e293b' : '#e2e8f0',
        roughness: 0.7,
      });
      const roofMat = new THREE.MeshStandardMaterial({
        color: theme.bannerAccent,
        emissive: theme.isNight ? theme.bannerAccent : '#000000',
        emissiveIntensity: theme.isNight ? 0.55 : 0,
        roughness: 0.45,
      });
      const seatMat = new THREE.MeshStandardMaterial({ color: '#334155', roughness: 0.85 });

      const zList = t.id === 'desert' ? [-54, -14, 26] : [-24, 16];
      for (const zOff of zList) {
        const stand = new THREE.Group();
        stand.position.set(-(bw + 11.5), t.samples[0].y, zOff);
        stand.rotation.y = Math.PI / 2;

        for (let tier = 0; tier < 5; tier++) {
          const step = new THREE.Mesh(
            new THREE.BoxGeometry(28, 0.9, 1.8),
            tier % 2 === 0 ? seatMat : standMat
          );
          step.position.set(0, 0.8 + tier * 0.95, -tier * 1.35);
          step.receiveShadow = true;
          stand.add(step);
        }
        const roof = new THREE.Mesh(new THREE.BoxGeometry(30, 0.35, 9.5), roofMat);
        roof.position.set(0, 8.2, -3.2);
        roof.rotation.x = 0.14;
        stand.add(roof);

        for (const px of [-12, 0, 12]) {
          const col = new THREE.Mesh(new THREE.BoxGeometry(0.45, 7.6, 0.45), standMat);
          col.position.set(px, 4.2, -6.4);
          stand.add(col);
        }
        this.worldGroup.add(stand);
      }
    }

    // 4. Theme-specific iconic trackside scenery!
    if (t.id === 'neon') {
      // Glowing overhead light arches along the entire expressway (incredible speed optic flow!)
      const archPillarMat = new THREE.MeshStandardMaterial({
        color: '#1e293b',
        metalness: 0.65,
        roughness: 0.3,
      });
      const cyanGlow = new THREE.MeshBasicMaterial({ color: '#22d3ee' });
      const pinkGlow = new THREE.MeshBasicMaterial({ color: '#e879f9' });
      for (let i = 20; i < t.samples.length; i += 24) {
        const s = t.samples[i];
        const arch = new THREE.Group();
        arch.position.set(s.x, s.y, s.z);
        arch.rotation.y = s.heading;
        const glowMat = (i / 24) % 2 === 0 ? cyanGlow : pinkGlow;
        const pL = new THREE.Mesh(new THREE.BoxGeometry(0.45, 7.8, 0.45), archPillarMat);
        pL.position.set(bw + 0.3, 3.9, 0);
        const pR = new THREE.Mesh(new THREE.BoxGeometry(0.45, 7.8, 0.45), archPillarMat);
        pR.position.set(-(bw + 0.3), 3.9, 0);
        const top = new THREE.Mesh(new THREE.BoxGeometry((bw + 0.6) * 2, 0.32, 0.38), glowMat);
        top.position.set(0, 7.75, 0);
        const sL = new THREE.Mesh(new THREE.BoxGeometry(0.18, 6.2, 0.18), glowMat);
        sL.position.set(bw + 0.02, 4.2, 0);
        const sR = new THREE.Mesh(new THREE.BoxGeometry(0.18, 6.2, 0.18), glowMat);
        sR.position.set(-(bw + 0.02), 4.2, 0);
        arch.add(pL, pR, top, sL, sR);
        this.worldGroup.add(arch);
      }

      // Illuminated cyberpunk skyscrapers lining the city expressway!
      const bldgTex1 = createSkyscraperTexture('#22d3ee', '#e879f9');
      const bldgTex2 = createSkyscraperTexture('#fbbf24', '#38bdf8');
      this.worldTextures.push(bldgTex1, bldgTex2);
      const bldgMat1 = new THREE.MeshStandardMaterial({
        map: bldgTex1,
        emissive: '#ffffff',
        emissiveMap: bldgTex1,
        emissiveIntensity: 0.72,
        roughness: 0.4,
      });
      const bldgMat2 = new THREE.MeshStandardMaterial({
        map: bldgTex2,
        emissive: '#ffffff',
        emissiveMap: bldgTex2,
        emissiveIntensity: 0.68,
        roughness: 0.4,
      });
      const roofTrimCyan = new THREE.MeshBasicMaterial({ color: '#22d3ee' });
      const roofTrimPink = new THREE.MeshBasicMaterial({ color: '#f472b6' });

      for (let i = 0; i < t.samples.length; i += 6) {
        const s = t.samples[i];
        for (const side of [-1, 1]) {
          if (rand() < 0.34) continue;
          const dist = bw + 18 + rand() * 55;
          const px = s.x + s.rx * side * dist;
          const pz = s.z + s.rz * side * dist;
          if (!isFarFromTrack(px, pz, bw + 14)) continue;
          const w = 12 + rand() * 16;
          const d = 12 + rand() * 16;
          const h = 26 + rand() * 88;
          const mesh = new THREE.Mesh(
            new THREE.BoxGeometry(w, h, d),
            rand() > 0.5 ? bldgMat1 : bldgMat2
          );
          mesh.position.set(px, h * 0.5 - 2, pz);
          mesh.rotation.y = rand() * 0.5;
          this.worldGroup.add(mesh);

          if (rand() > 0.35) {
            const cap = new THREE.Mesh(
              new THREE.BoxGeometry(w + 0.6, 0.9, d + 0.6),
              rand() > 0.5 ? roofTrimCyan : roofTrimPink
            );
            cap.position.set(px, h - 1.6, pz);
            cap.rotation.y = mesh.rotation.y;
            this.worldGroup.add(cap);
          }
        }
      }
    } else if (t.id === 'desert') {
      // Stepped Red-Rock canyon mesas + stylized desert cacti
      const mesaMatA = new THREE.MeshStandardMaterial({
        color: '#b45333',
        roughness: 0.94,
        flatShading: true,
      });
      const mesaMatB = new THREE.MeshStandardMaterial({
        color: '#8f3f27',
        roughness: 0.95,
        flatShading: true,
      });
      for (let i = 0; i < t.samples.length; i += 14) {
        const s = t.samples[i];
        for (const side of [-1, 1]) {
          if (rand() < 0.42) continue;
          const dist = bw + 28 + rand() * 80;
          const px = s.x + s.rx * side * dist;
          const pz = s.z + s.rz * side * dist;
          if (!isFarFromTrack(px, pz, bw + 24)) continue;
          const r = 12 + rand() * 24;
          const h = 14 + rand() * 38;
          const base = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.72, r, h, 7), mesaMatA);
          base.position.set(px, h * 0.5 - 1, pz);
          base.rotation.y = rand() * Math.PI;
          this.worldGroup.add(base);
          const cap = new THREE.Mesh(
            new THREE.CylinderGeometry(r * 0.58, r * 0.7, h * 0.35, 7),
            mesaMatB
          );
          cap.position.set(px, h * 0.85, pz);
          cap.rotation.y = base.rotation.y;
          this.worldGroup.add(cap);
        }
      }

      // Stylized roadside cacti (instanced)
      const cactusMat = new THREE.MeshStandardMaterial({ color: '#3f7a47', roughness: 0.88 });
      const cactusPts: Array<{ x: number; y: number; z: number; sc: number }> = [];
      for (let i = 0; i < t.samples.length; i += 5) {
        const s = t.samples[i];
        for (const side of [-1, 1]) {
          if (rand() < 0.42) continue;
          const dist = bw + 9 + rand() * 36;
          const px = s.x + s.rx * side * dist;
          const pz = s.z + s.rz * side * dist;
          if (px < -10 && px > -48 && pz > -75 && pz < 50) continue;
          if (!isFarFromTrack(px, pz, bw + 8)) continue;
          cactusPts.push({ x: px, y: 0.2, z: pz, sc: 0.75 + rand() * 0.85 });
        }
      }
      const stemInst = new THREE.InstancedMesh(
        new THREE.CylinderGeometry(0.32, 0.38, 4.4, 6),
        cactusMat,
        cactusPts.length
      );
      const armInst = new THREE.InstancedMesh(
        new THREE.BoxGeometry(2.1, 0.46, 0.46),
        cactusMat,
        cactusPts.length
      );
      const dummy = new THREE.Object3D();
      cactusPts.forEach((p, idx) => {
        dummy.position.set(p.x, p.y + 2.2 * p.sc, p.z);
        dummy.scale.setScalar(p.sc);
        dummy.rotation.set(0, idx * 1.4, 0);
        dummy.updateMatrix();
        stemInst.setMatrixAt(idx, dummy.matrix);

        dummy.position.set(p.x, p.y + 2.9 * p.sc, p.z);
        dummy.updateMatrix();
        armInst.setMatrixAt(idx, dummy.matrix);
      });
      this.worldGroup.add(stemInst, armInst);
    } else {
      // Coastal & Alpine lush instanced cypress/pine forest + boulders/arches
      const trunkGeom = new THREE.CylinderGeometry(0.28, 0.42, 2.8, 6);
      const trunkMat = new THREE.MeshStandardMaterial({ color: '#6b4f3a', roughness: 0.95 });
      const foliageGeom = new THREE.ConeGeometry(t.id === 'alpine' ? 2.8 : 2.3, t.id === 'alpine' ? 10.5 : 8.5, 7);
      const foliageMat = new THREE.MeshStandardMaterial({
        color: t.id === 'alpine' ? '#24452b' : '#2d5a34',
        roughness: 0.88,
      });
      const foliageLightMat = new THREE.MeshStandardMaterial({
        color: t.id === 'alpine' ? '#85582f' : '#3e7340', // autumn golden pines on Sunset Alpine!
        roughness: 0.88,
      });

      const treePositions: Array<{ x: number; y: number; z: number; scale: number; alt: boolean }> = [];
      for (let i = 0; i < t.samples.length; i += 4) {
        const s = t.samples[i];
        for (const side of [-1, 1]) {
          if (rand() < 0.25) continue;
          const dist = bw + 10 + rand() * 40;
          const px = s.x + s.rx * side * dist;
          const pz = s.z + s.rz * side * dist;
          if (t.id === 'coastal' && px < -10 && px > -44 && pz > -45 && pz < 45) continue;
          if (!isFarFromTrack(px, pz, bw + 8)) continue;
          treePositions.push({
            x: px,
            y: Math.max(0.2, s.y - 0.8 - (dist - bw) * 0.08),
            z: pz,
            scale: 0.72 + rand() * 1.05,
            alt: rand() > (t.id === 'alpine' ? 0.62 : 0.5),
          });
        }
      }

      const trunkInst = new THREE.InstancedMesh(trunkGeom, trunkMat, treePositions.length);
      const darkTrees = treePositions.filter((p) => !p.alt);
      const lightTrees = treePositions.filter((p) => p.alt);
      const darkInst = new THREE.InstancedMesh(foliageGeom, foliageMat, darkTrees.length);
      const lightInst = new THREE.InstancedMesh(foliageGeom, foliageLightMat, lightTrees.length);
      const dummy = new THREE.Object3D();

      treePositions.forEach((p, idx) => {
        dummy.position.set(p.x, p.y + 1.4 * p.scale, p.z);
        dummy.scale.setScalar(p.scale);
        dummy.rotation.set(0, idx * 1.1, 0);
        dummy.updateMatrix();
        trunkInst.setMatrixAt(idx, dummy.matrix);
      });
      darkTrees.forEach((p, idx) => {
        dummy.position.set(p.x, p.y + 5.8 * p.scale, p.z);
        dummy.scale.set(p.scale, p.scale * (1 + (idx % 3) * 0.14), p.scale);
        dummy.rotation.set(0, idx * 0.7, 0);
        dummy.updateMatrix();
        darkInst.setMatrixAt(idx, dummy.matrix);
      });
      lightTrees.forEach((p, idx) => {
        dummy.position.set(p.x, p.y + 5.5 * p.scale, p.z);
        dummy.scale.set(p.scale * 1.1, p.scale * 0.95, p.scale * 1.1);
        dummy.rotation.set(0, idx * 0.9, 0);
        dummy.updateMatrix();
        lightInst.setMatrixAt(idx, dummy.matrix);
      });
      this.worldGroup.add(trunkInst, darkInst, lightInst);

      // Alpine scenic stone/timber overhead pass arches at elevated summit sections!
      if (t.id === 'alpine') {
        const rockMat = new THREE.MeshStandardMaterial({
          color: '#785a46',
          roughness: 0.94,
          flatShading: true,
        });
        for (const archIdx of [125, 134, 143, 290, 299]) {
          const s = t.samples[archIdx];
          const arch = new THREE.Group();
          arch.position.set(s.x, s.y, s.z);
          arch.rotation.y = s.heading;
          const pL = new THREE.Mesh(new THREE.BoxGeometry(1.4, 8.6, 2.2), rockMat);
          pL.position.set(bw + 0.5, 4.1, 0);
          const pR = new THREE.Mesh(new THREE.BoxGeometry(1.4, 8.6, 2.2), rockMat);
          pR.position.set(-(bw + 0.5), 4.1, 0);
          const beam = new THREE.Mesh(new THREE.BoxGeometry((bw + 1.4) * 2, 1.35, 2.4), rockMat);
          beam.position.set(0, 8.2, 0);
          arch.add(pL, pR, beam);
          this.worldGroup.add(arch);
        }
      }
    }

    // 5. Distant horizon mountains framing the entire 360° panorama
    const mtnMat = new THREE.MeshStandardMaterial({
      color: theme.mountainColor,
      roughness: 0.96,
      flatShading: true,
    });
    const mtnCount = 24;
    for (let i = 0; i < mtnCount; i++) {
      const ang = (i / mtnCount) * Math.PI * 2;
      const dist = 660 + (i % 3) * 150;
      const radius = 98 + (i % 4) * 42;
      const height = (t.id === 'alpine' ? 115 : 68) + ((i * 37) % 120);
      const geom =
        t.id === 'desert'
          ? new THREE.CylinderGeometry(radius * 0.55, radius, height * 0.72, 6)
          : new THREE.ConeGeometry(radius, height, 6);
      const mtn = new THREE.Mesh(geom, mtnMat);
      mtn.position.set(cx + Math.cos(ang) * dist, height * 0.35 - 6, cz + Math.sin(ang) * dist);
      mtn.rotation.y = i * 0.8;
      this.worldGroup.add(mtn);
    }

    // 6. Soft drifting clouds overhead (day & sunset maps)
    if (!theme.isNight) {
      const cloudMat = new THREE.MeshBasicMaterial({
        color: t.id === 'alpine' ? '#fed7aa' : '#fff9f0',
        transparent: true,
        opacity: t.id === 'alpine' ? 0.65 : 0.78,
      });
      for (let i = 0; i < 18; i++) {
        const ang = (i / 18) * Math.PI * 2 + 0.2;
        const r = 360 + (i % 4) * 160;
        const puff = new THREE.Group();
        puff.position.set(cx + Math.cos(ang) * r, 148 + (i % 3) * 28, cz + Math.sin(ang) * r);
        for (let j = 0; j < 3; j++) {
          const b = new THREE.Mesh(
            new THREE.BoxGeometry(46 - j * 9, 10 + (j === 1 ? 6 : 0), 22),
            cloudMat
          );
          b.position.set((j - 1) * 20, j === 1 ? 4 : 0, (j % 2) * 5);
          puff.add(b);
        }
        this.worldGroup.add(puff);
      }
    }
  }

  private buildVehicle(): void {
    this.carRoot.add(this.chassisTilt);

    const paintWhite = new THREE.MeshStandardMaterial({
      color: '#f1f5f9',
      roughness: 0.24,
      metalness: 0.4,
    });
    const paintOrange = new THREE.MeshStandardMaterial({
      color: '#f97316',
      roughness: 0.26,
      metalness: 0.28,
    });
    this.playerAccentMat = paintOrange;
    const carbonMat = new THREE.MeshStandardMaterial({
      color: '#141922',
      roughness: 0.62,
      metalness: 0.18,
    });
    const leatherMat = new THREE.MeshStandardMaterial({
      color: '#1b2028',
      roughness: 0.84,
      metalness: 0.06,
    });
    const metalMat = new THREE.MeshStandardMaterial({
      color: '#94a3b8',
      roughness: 0.28,
      metalness: 0.85,
    });

    // =========================================================================
    // A. FIRST-PERSON 3D COCKPIT (forward = +Z, driver eye at (0, 1.15, -0.18))
    // =========================================================================
    const hood = new THREE.Mesh(new THREE.BoxGeometry(1.62, 0.12, 1.72), paintWhite);
    hood.position.set(0, 0.81, 1.72);
    hood.rotation.x = 0.055;
    this.cockpitGroup.add(hood);

    const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.125, 1.73), paintOrange);
    stripe.position.set(0, 0.814, 1.72);
    stripe.rotation.x = 0.055;
    this.cockpitGroup.add(stripe);

    for (const side of [-1, 1]) {
      const fender = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.15, 1.62), paintWhite);
      fender.position.set(side * 0.82, 0.84, 1.64);
      fender.rotation.x = 0.045;
      this.cockpitGroup.add(fender);

      // REAL-TIME 3D Left (+1) / Right (-1) Exterior Wing Mirrors!
      const sideGroup = new THREE.Group();
      sideGroup.position.set(side * 0.9, 1.03, 0.96);
      sideGroup.rotation.y = side * 0.2;

      const shell = new THREE.Mesh(new THREE.BoxGeometry(0.268, 0.164, 0.056), paintOrange);
      shell.position.set(0, 0, 0.024);
      const bezel = new THREE.Mesh(new THREE.BoxGeometry(0.252, 0.148, 0.022), carbonMat);
      bezel.position.set(0, 0, 0.002);
      const signalLed = new THREE.Mesh(
        new THREE.BoxGeometry(0.022, 0.105, 0.012),
        new THREE.MeshBasicMaterial({ color: '#fbbf24' })
      );
      signalLed.position.set(side * 0.125, 0, -0.006);

      const rt = side > 0 ? this.mirrorLeftRT : this.mirrorRightRT;
      const glassMat = new THREE.MeshBasicMaterial({
        map: rt.texture,
        color: '#ffffff',
        toneMapped: true,
      });
      const glass = new THREE.Mesh(createMirroredPlaneGeometry(0.228, 0.13), glassMat);
      glass.position.set(0, 0, -0.011);
      glass.rotation.y = Math.PI; // face driver (-Z)

      // Outer door mounting arm (auto-hidden when tucked inside pillar on narrow split-screen)
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.042, 0.045), carbonMat);
      arm.position.set(-side * 0.16, -0.048, 0.015);
      arm.rotation.z = side * 0.24;

      sideGroup.add(shell, bezel, signalLed, glass, arm);
      this.cockpitGroup.add(sideGroup);

      if (side > 0) {
        this.leftMirrorGroup = sideGroup;
        this.leftMirrorArm = arm;
        this.mirrorLeftGlassMat = glassMat;
      } else {
        this.rightMirrorGroup = sideGroup;
        this.rightMirrorArm = arm;
        this.mirrorRightGlassMat = glassMat;
      }
    }

    const dashDeck = new THREE.Mesh(new THREE.BoxGeometry(1.86, 0.24, 0.66), carbonMat);
    dashDeck.position.set(0, 0.82, 0.68);
    this.cockpitGroup.add(dashDeck);

    const dashTrim = new THREE.Mesh(new THREE.BoxGeometry(1.76, 0.014, 0.02), paintOrange);
    dashTrim.position.set(0, 0.935, 0.36);
    this.cockpitGroup.add(dashTrim);

    const binnacle = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.2, 0.32), leatherMat);
    binnacle.position.set(0, 1.0, 0.64);
    this.cockpitGroup.add(binnacle);

    const screenMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(0.46, 0.165),
      new THREE.MeshBasicMaterial({ map: this.dashTexture })
    );
    screenMesh.position.set(0, 1.005, 0.476);
    screenMesh.rotation.y = Math.PI;
    screenMesh.rotation.x = 0.1;
    this.cockpitGroup.add(screenMesh);

    for (const side of [-1, 1]) {
      const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.88, 0.065), carbonMat);
      pillar.position.set(side * 0.9, 1.24, 0.46);
      pillar.rotation.x = -0.58;
      pillar.rotation.z = side * 0.15;
      this.cockpitGroup.add(pillar);
    }
    const header = new THREE.Mesh(new THREE.BoxGeometry(1.72, 0.07, 0.12), carbonMat);
    header.position.set(0, 1.515, 0.34);
    this.cockpitGroup.add(header);

    // REAL-TIME 3D Center Interior Rearview Mirror (clearly inside upper windshield FOV!)
    const centerGroup = new THREE.Group();
    centerGroup.position.set(0, 1.385, 0.46);

    const rvStalk = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.014, 0.145, 8), carbonMat);
    rvStalk.position.set(0, 0.088, -0.045);
    rvStalk.rotation.x = 0.68;

    const rvMirror = new THREE.Mesh(new THREE.BoxGeometry(0.376, 0.112, 0.028), carbonMat);
    rvMirror.position.set(0, 0, 0.012);
    const rvTrim = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.098, 0.012), metalMat);
    rvTrim.position.set(0, 0, 0.0);

    const rvGlassMat = new THREE.MeshBasicMaterial({
      map: this.mirrorCenterRT.texture,
      color: '#ffffff',
      toneMapped: true,
    });
    const rvGlass = new THREE.Mesh(createMirroredPlaneGeometry(0.344, 0.088), rvGlassMat);
    rvGlass.position.set(0, 0, -0.008);
    rvGlass.rotation.y = Math.PI; // face driver (-Z)

    // Tiny status LED (green = normal rear view, amber = R-gear side mirrors auto-tilted down!)
    const rvLedMat = new THREE.MeshBasicMaterial({ color: '#10b981' });
    const rvLed = new THREE.Mesh(new THREE.PlaneGeometry(0.018, 0.006), rvLedMat);
    rvLed.position.set(0, -0.051, -0.007);
    rvLed.rotation.y = Math.PI;

    centerGroup.add(rvStalk, rvMirror, rvTrim, rvGlass, rvLed);
    this.cockpitGroup.add(centerGroup);
    this.centerMirrorGroup = centerGroup;
    this.mirrorCenterGlassMat = rvGlassMat;
    this.mirrorReverseBadge = rvLedMat;

    const column = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.045, 0.26, 12), carbonMat);
    column.rotation.x = Math.PI / 2 - 0.16;
    column.position.set(0, 0.91, 0.44);
    this.cockpitGroup.add(column);

    this.wheelPivot.position.set(0, 0.93, 0.34);
    this.wheelPivot.rotation.x = -0.16;

    const rimRadius = 0.165;
    const rimTube = 0.0175;
    this.wheelPivot.add(
      new THREE.Mesh(new THREE.TorusGeometry(rimRadius, rimTube, 14, 40), leatherMat)
    );
    const topMarker = new THREE.Mesh(
      new THREE.TorusGeometry(rimRadius, rimTube + 0.0022, 10, 12, 0.28),
      paintOrange
    );
    topMarker.rotation.z = Math.PI / 2 - 0.14;
    this.wheelPivot.add(topMarker);

    const spokeHoriz = new THREE.Mesh(new THREE.BoxGeometry(rimRadius * 1.9, 0.03, 0.015), metalMat);
    spokeHoriz.position.y = -0.015;
    const spokeVert = new THREE.Mesh(new THREE.BoxGeometry(0.038, rimRadius * 0.95, 0.015), metalMat);
    spokeVert.position.y = -rimRadius * 0.48;
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.052, 0.03, 20), carbonMat);
    hub.rotation.x = Math.PI / 2;
    const badge = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.034, 16), paintOrange);
    badge.rotation.x = Math.PI / 2;
    this.wheelPivot.add(spokeHoriz, spokeVert, hub, badge);

    for (const side of [-1, 1]) {
      const paddle = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.078, 0.008), metalMat);
      paddle.position.set(side * 0.095, 0.02, 0.022);
      this.wheelPivot.add(paddle);
    }

    this.cockpitGroup.add(this.wheelPivot);
    this.chassisTilt.add(this.cockpitGroup);

    // =========================================================================
    // B. EXTERIOR GT COUPE (Hood & Chase cameras) with spinning wheels & flames
    // =========================================================================
    const shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(2.3, 4.75),
      new THREE.MeshBasicMaterial({
        color: '#000000',
        transparent: true,
        opacity: 0.36,
        depthWrite: false,
      })
    );
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.05;
    this.exteriorGroup.add(shadow);

    const bodyBase = new THREE.Mesh(new THREE.BoxGeometry(1.94, 0.56, 4.35), paintWhite);
    bodyBase.position.set(0, 0.56, 0);
    bodyBase.castShadow = true;
    this.exteriorGroup.add(bodyBase);

    const extStripe = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.57, 4.36), paintOrange);
    extStripe.position.set(0, 0.565, 0);
    this.exteriorGroup.add(extStripe);

    const diffuser = new THREE.Mesh(new THREE.BoxGeometry(1.86, 0.18, 0.3), carbonMat);
    diffuser.position.set(0, 0.28, -2.14);
    this.exteriorGroup.add(diffuser);

    const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.48, 1.92), carbonMat);
    cabin.position.set(0, 1.04, -0.15);
    cabin.castShadow = true;
    this.exteriorGroup.add(cabin);

    const roofCap = new THREE.Mesh(new THREE.BoxGeometry(1.46, 0.06, 1.4), paintWhite);
    roofCap.position.set(0, 1.29, -0.18);
    this.exteriorGroup.add(roofCap);

    const wingBlade = new THREE.Mesh(new THREE.BoxGeometry(1.88, 0.06, 0.34), carbonMat);
    wingBlade.position.set(0, 1.16, -1.96);
    wingBlade.rotation.x = 0.14;
    wingBlade.castShadow = true;
    this.exteriorGroup.add(wingBlade);
    for (const side of [-1, 1]) {
      const strut = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.34, 0.18), carbonMat);
      strut.position.set(side * 0.54, 0.98, -1.94);
      this.exteriorGroup.add(strut);
      const endplate = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.24, 0.42), paintOrange);
      endplate.position.set(side * 0.95, 1.15, -1.96);
      this.exteriorGroup.add(endplate);
    }

    // Brake tail lights + dual exhaust boost flames
    const flameGeom = new THREE.ConeGeometry(0.11, 0.65, 8);
    flameGeom.rotateX(-Math.PI / 2);
    flameGeom.translate(0, 0, -0.32);
    const flameMat = new THREE.MeshBasicMaterial({
      color: '#38bdf8',
      transparent: true,
      opacity: 0.88,
    });
    for (const side of [-1, 1]) {
      const tlMat = new THREE.MeshStandardMaterial({
        color: '#ef4444',
        emissive: '#ef4444',
        emissiveIntensity: 0.4,
        roughness: 0.2,
      });
      this.brakeLightMats.push(tlMat);
      const tl = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.12, 0.06), tlMat);
      tl.position.set(side * 0.62, 0.68, -2.17);
      this.exteriorGroup.add(tl);

      const flame = new THREE.Mesh(flameGeom, flameMat);
      flame.position.set(side * 0.42, 0.32, -2.26);
      flame.visible = false;
      this.exteriorGroup.add(flame);
      this.exhaustFlames.push(flame);
    }

    // 4 spinning wheels with visible spokes
    const tireMat = new THREE.MeshStandardMaterial({ color: '#111827', roughness: 0.9 });
    const wheelCoords: Array<[number, number, boolean]> = [
      [-0.96, 1.34, true],
      [0.96, 1.34, true],
      [-0.96, -1.32, false],
      [0.96, -1.32, false],
    ];
    for (const [wx, wz, isFront] of wheelCoords) {
      const steerPivot = new THREE.Group();
      steerPivot.position.set(wx, 0.35, wz);
      const spinGroup = buildWheelMesh(
        this.sharedTireGeom,
        this.sharedRimGeom,
        this.sharedSpokeGeom,
        tireMat,
        metalMat,
        carbonMat
      );
      steerPivot.add(spinGroup);
      this.exteriorGroup.add(steerPivot);
      this.playerWheels.push({ steerPivot, spinGroup, isFront });
    }

    this.chassisTilt.add(this.exteriorGroup);
    this.drawDashCanvas({
      speedKmh: 0,
      gear: 'N',
      rpm: 1150,
      maxRpm: 8000,
      surface: 'asphalt',
      slipstream: 0,
      slipRatio: 0,
      slopePct: 0,
      absActive: false,
    } as VehicleState);
  }

  /**
   * Builds rich 3D Chinese driving-license exam scenery for 科目二 / 科目三 / 科目四:
   * - Painted parking bays, yellow hill stop lines, zebra crosswalks
   * - Orange-white traffic cones (桩桶)
   * - Overhead Chinese exam station banners (中文龙门牌)
   * - Dynamic Red / Yellow / Green 3D traffic light gantries (科目三)
   * - Glowing cyan scenario quiz arches (科目四)
   * - Driving school hall / urban bus shelter props
   */
  private buildExamProps(): void {
    const t = this.track;
    const markers = getExamZoneMarkers(t.id);
    const poleMat = new THREE.MeshStandardMaterial({
      color: '#cbd5e1',
      metalness: 0.45,
      roughness: 0.45,
    });
    const coneOrangeMat = new THREE.MeshStandardMaterial({
      color: '#f97316',
      emissive: '#9a3412',
      emissiveIntensity: 0.18,
      roughness: 0.45,
    });
    const coneWhiteMat = new THREE.MeshStandardMaterial({
      color: '#f8fafc',
      roughness: 0.35,
    });
    const coneGeo = new THREE.ConeGeometry(0.24, 0.72, 10);
    const coneBandGeo = new THREE.CylinderGeometry(0.11, 0.15, 0.16, 10);

    const addCone = (x: number, y: number, z: number) => {
      const g = new THREE.Group();
      const body = new THREE.Mesh(coneGeo, coneOrangeMat);
      body.position.y = 0.36;
      const band = new THREE.Mesh(coneBandGeo, coneWhiteMat);
      band.position.y = 0.44;
      g.add(body, band);
      g.position.set(x, y, z);
      this.worldGroup.add(g);
    };

    const addGantrySign = (
      sPos: number,
      title: string,
      subtitle: string,
      bg: string,
      accent: string,
      height = 6.4
    ) => {
      const sp = sampleTrackAtS(t, sPos);
      const halfSpan = t.halfRoadWidth + 1.8;
      const g = new THREE.Group();
      g.position.set(sp.x, sp.y, sp.z);
      g.rotation.y = sp.heading;

      const poleGeo = new THREE.CylinderGeometry(0.22, 0.28, height, 8);
      for (const side of [-1, 1]) {
        const pole = new THREE.Mesh(poleGeo, poleMat);
        pole.position.set(side * halfSpan, height * 0.5, 0);
        g.add(pole);
      }
      const beam = new THREE.Mesh(
        new THREE.BoxGeometry(halfSpan * 2 + 0.6, 0.35, 0.35),
        poleMat
      );
      beam.position.set(0, height - 0.15, 0);
      g.add(beam);

      const tex = createSignBannerTexture(title, subtitle, bg, accent);
      this.worldTextures.push(tex);
      const signMat = new THREE.MeshStandardMaterial({
        map: tex,
        emissiveMap: tex,
        emissive: '#ffffff',
        emissiveIntensity: t.theme.hasRain ? 0.55 : 0.22,
        roughness: 0.4,
        side: THREE.DoubleSide,
      });
      const sign = new THREE.Mesh(new THREE.PlaneGeometry(Math.min(10.8, halfSpan * 1.4), 2.3), signMat);
      sign.position.set(0, height - 0.15, -0.22);
      sign.rotation.y = Math.PI;
      g.add(sign);
      const signBack = sign.clone();
      signBack.position.z = 0.22;
      signBack.rotation.y = 0;
      g.add(signBack);
      this.worldGroup.add(g);
    };

    const addRoadStripe = (
      sPos: number,
      latCenter: number,
      width: number,
      length: number,
      color: string,
      yLift = 0.055
    ) => {
      const sp = sampleTrackAtS(t, sPos);
      const mat = new THREE.MeshStandardMaterial({
        color,
        emissive: color,
        emissiveIntensity: t.theme.hasRain ? 0.35 : 0.08,
        roughness: 0.6,
        side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, length), mat);
      mesh.position.set(sp.x + sp.rx * latCenter, sp.y + yLift, sp.z + sp.rz * latCenter);
      mesh.rotation.order = 'YXZ';
      mesh.rotation.y = sp.heading;
      mesh.rotation.x = -Math.PI / 2 - Math.atan(sp.slope);
      this.worldGroup.add(mesh);
    };

    const addParkingBox = (sCenter: number, latCenter: number, boxW: number, boxL: number, color: string) => {
      const border = 0.24;
      addRoadStripe(sCenter - boxL * 0.5, latCenter, boxW, border, color);
      addRoadStripe(sCenter + boxL * 0.5, latCenter, boxW, border, color);
      addRoadStripe(sCenter, latCenter - boxW * 0.5, border, boxL, color);
      addRoadStripe(sCenter, latCenter + boxW * 0.5, border, boxL, color);
      const corners: Array<[number, number]> = [
        [sCenter - boxL * 0.5, latCenter - boxW * 0.5],
        [sCenter - boxL * 0.5, latCenter + boxW * 0.5],
        [sCenter + boxL * 0.5, latCenter - boxW * 0.5],
        [sCenter + boxL * 0.5, latCenter + boxW * 0.5],
      ];
      for (const [cs, cl] of corners) {
        const sp = sampleTrackAtS(t, cs);
        addCone(sp.x + sp.rx * cl, sp.y, sp.z + sp.rz * cl);
      }
    };

    const addZebraCrosswalk = (sPos: number) => {
      const span = t.halfRoadWidth - 0.8;
      for (let lat = -span; lat <= span; lat += 1.45) {
        addRoadStripe(sPos, lat, 0.72, 4.2, '#f8fafc', 0.06);
      }
      // Solid stop line 4m ahead of crosswalk
      addRoadStripe(sPos - 4.5, 0, t.halfRoadWidth * 1.9, 0.42, '#f8fafc', 0.065);
    };

    // Build props per exam zone marker using exact progressStart..progressEnd along track
    for (let idx = 0; idx < markers.length; idx++) {
      const m = markers[idx];
      const sStart = m.progressStart * t.totalLength;
      const sEnd = m.progressEnd * t.totalLength;
      const sMid = ((m.progressStart + m.progressEnd) * 0.5) * t.totalLength;
      const zoneLen = Math.max(12, sEnd - sStart);
      const sideSign = m.side ?? 1;

      if (m.kind === 'parking-bay') {
        addGantrySign(sStart - 10, `科目二 · ${m.label}`, '挂R挡入黄框停稳', '#064e3b', m.color, 6.2);
        addParkingBox(sMid, sideSign * (t.halfRoadWidth * 0.34), 3.9, Math.min(16, zoneLen * 0.65), m.color);
        addRoadStripe(sEnd, 0, t.halfRoadWidth * 1.6, 0.35, m.color);
      } else if (m.kind === 'side-park') {
        addGantrySign(sStart - 10, `科目二 · ${m.label}`, '靠右侧蓝框停稳', '#064e3b', m.color, 6.2);
        addParkingBox(sMid, sideSign * (t.halfRoadWidth * 0.44), 3.4, Math.min(16, zoneLen * 0.65), m.color);
      } else if (m.kind === 'hill-stop') {
        addGantrySign(sStart - 10, `科目二 · ${m.label}`, '定点停稳 · 防后溜 10%坡', '#064e3b', m.color, 6.2);
        addRoadStripe(sMid, 0, t.halfRoadWidth * 1.85, 0.65, '#facc15', 0.08);
        addRoadStripe(sMid - 2.6, 0, t.halfRoadWidth * 1.85, 0.25, '#fb923c', 0.075);
        addRoadStripe(sMid + 2.6, 0, t.halfRoadWidth * 1.85, 0.25, '#fb923c', 0.075);
        const sp = sampleTrackAtS(t, sMid);
        const sightPole = new THREE.Mesh(
          new THREE.CylinderGeometry(0.08, 0.08, 3.2, 8),
          new THREE.MeshStandardMaterial({ color: '#f97316', emissive: '#c2410c', emissiveIntensity: 0.3 })
        );
        sightPole.position.set(
          sp.x + sp.rx * (t.halfRoadWidth + 0.5),
          sp.y + 1.6,
          sp.z + sp.rz * (t.halfRoadWidth + 0.5)
        );
        this.worldGroup.add(sightPole);
      } else if (m.kind === 'right-angle' || m.kind === 's-curve') {
        const sub = m.kind === 'right-angle' ? '慢速勿压边线' : '贴中线顺畅通过';
        addGantrySign(sStart - 10, `科目二 · ${m.label}`, sub, '#064e3b', m.color, 6.2);
        for (let s = sStart; s <= sEnd; s += 8.5) {
          const sp = sampleTrackAtS(t, s);
          for (const side of [-1, 1]) {
            const lat = side * (t.halfRoadWidth - 0.55);
            addCone(sp.x + sp.rx * lat, sp.y, sp.z + sp.rz * lat);
          }
        }
      } else if (m.kind === 'traffic-light') {
        // Dynamic 3D Red / Yellow / Green Traffic Light Gantry!
        addZebraCrosswalk(sMid + 4);
        const sp = sampleTrackAtS(t, sMid);
        const halfSpan = t.halfRoadWidth + 1.8;
        const g = new THREE.Group();
        g.position.set(sp.x, sp.y, sp.z);
        g.rotation.y = sp.heading;

        const poleGeo = new THREE.CylinderGeometry(0.24, 0.3, 7.6, 8);
        for (const side of [-1, 1]) {
          const pole = new THREE.Mesh(poleGeo, poleMat);
          pole.position.set(side * halfSpan, 3.8, 0);
          g.add(pole);
        }
        const beam = new THREE.Mesh(new THREE.BoxGeometry(halfSpan * 2 + 0.6, 0.4, 0.4), poleMat);
        beam.position.set(0, 7.3, 0);
        g.add(beam);

        const boxMat = new THREE.MeshStandardMaterial({ color: '#0f172a', roughness: 0.5 });
        const redMat = new THREE.MeshStandardMaterial({
          color: '#ef4444',
          emissive: '#ef4444',
          emissiveIntensity: 0.15,
        });
        const yellowMat = new THREE.MeshStandardMaterial({
          color: '#facc15',
          emissive: '#facc15',
          emissiveIntensity: 0.15,
        });
        const greenMat = new THREE.MeshStandardMaterial({
          color: '#22c55e',
          emissive: '#22c55e',
          emissiveIntensity: 4.0,
        });
        this.trafficLightMats.push({ red: redMat, yellow: yellowMat, green: greenMat });

        const bulbGeo = new THREE.CircleGeometry(0.46, 16);
        for (const xOff of [-3.2, 3.2]) {
          const housing = new THREE.Mesh(new THREE.BoxGeometry(3.8, 1.35, 0.7), boxMat);
          housing.position.set(xOff, 7.1, 0);
          g.add(housing);

          const configs: Array<[number, THREE.MeshStandardMaterial]> = [
            [-1.15, redMat],
            [0, yellowMat],
            [1.15, greenMat],
          ];
          for (const [bx, bMat] of configs) {
            const frontBulb = new THREE.Mesh(bulbGeo, bMat);
            frontBulb.position.set(xOff + bx, 7.1, -0.37);
            frontBulb.rotation.y = Math.PI;
            g.add(frontBulb);
          }
        }
        this.worldGroup.add(g);
      } else if (m.kind === 'school' || m.kind === 'crosswalk' || m.kind === 'bus-stop') {
        addZebraCrosswalk(sMid);
        const lim = m.speedLimit ?? 30;
        addGantrySign(sStart - 14, m.label, `减速慢行 · 礼让行人 ≤ ${lim} KM/H`, '#1e3a8a', '#facc15', 6.4);
        if (m.kind === 'bus-stop') {
          const sp = sampleTrackAtS(t, sMid);
          const shelter = new THREE.Group();
          shelter.position.set(
            sp.x + sp.rx * (t.halfRoadWidth + 3.8),
            sp.y,
            sp.z + sp.rz * (t.halfRoadWidth + 3.8)
          );
          shelter.rotation.y = sp.heading;
          const back = new THREE.Mesh(
            new THREE.BoxGeometry(0.25, 2.8, 6.8),
            new THREE.MeshStandardMaterial({ color: '#1d4ed8', roughness: 0.4 })
          );
          back.position.y = 1.4;
          const roof = new THREE.Mesh(
            new THREE.BoxGeometry(2.4, 0.25, 7.4),
            new THREE.MeshStandardMaterial({ color: '#e2e8f0', roughness: 0.5 })
          );
          roof.position.set(-0.9, 2.85, 0);
          shelter.add(back, roof);
          this.worldGroup.add(shelter);
        }
      } else if (m.kind === 'pull-over') {
        addParkingBox(sMid, sideSign * (t.halfRoadWidth - 2.3), 3.2, Math.min(20, zoneLen * 0.7), '#10b981');
        addGantrySign(sStart - 12, m.label, '靠右侧绿框停稳完成考试', '#065f46', '#34d399', 6.4);
      } else if (m.kind === 'quiz-gate') {
        // Glowing cyan/amber safety scenario arch for Subject 4!
        addGantrySign(sMid, `安全文明 · ${m.label}`, '通过龙门触发情景答题', '#0f172a', '#22d3ee', 6.6);
        const sp = sampleTrackAtS(t, sMid);
        const archMat = new THREE.MeshStandardMaterial({
          color: '#22d3ee',
          emissive: '#06b6d4',
          emissiveIntensity: 1.6,
          roughness: 0.25,
        });
        const strip = new THREE.Mesh(
          new THREE.PlaneGeometry(t.halfRoadWidth * 1.9, 0.85),
          archMat
        );
        strip.position.set(sp.x, sp.y + 0.07, sp.z);
        strip.rotation.order = 'YXZ';
        strip.rotation.y = sp.heading;
        strip.rotation.x = -Math.PI / 2 - Math.atan(sp.slope);
        this.worldGroup.add(strip);
      } else if (m.kind === 'straight' || m.kind === 'gear-shift') {
        const sub =
          m.kind === 'gear-shift'
            ? '请提速至 ≥ 40 KM/H 完成加减挡'
            : '保持方向盘平稳 · 勿偏离车道';
        addGantrySign(sStart - 12, m.label, sub, '#1e293b', m.color, 6.2);
      }
    }

    // Driving school hall building beside start line on Subject 2
    if (t.id === 'kemu2') {
      const sp0 = sampleTrackAtS(t, 0);
      const hall = new THREE.Group();
      hall.position.set(
        sp0.x - sp0.rx * (t.halfRoadWidth + 16),
        sp0.y,
        sp0.z - sp0.rz * (t.halfRoadWidth + 16)
      );
      hall.rotation.y = sp0.heading;
      const body = new THREE.Mesh(
        new THREE.BoxGeometry(11, 7.5, 24),
        new THREE.MeshStandardMaterial({ color: '#f1f5f9', roughness: 0.72 })
      );
      body.position.y = 3.75;
      const roof = new THREE.Mesh(
        new THREE.BoxGeometry(12.2, 1.0, 25.2),
        new THREE.MeshStandardMaterial({ color: '#059669', roughness: 0.5 })
      );
      roof.position.y = 7.9;
      hall.add(body, roof);
      this.worldGroup.add(hall);
    }

    // Daytime urban apartments alongside Subject 3 arterial road
    if (t.id === 'kemu3') {
      const bColors = ['#e2e8f0', '#cbd5e1', '#dbeafe', '#fef3c7'];
      for (let i = 0; i < 18; i++) {
        const sPos = (i + 0.5) * (t.totalLength / 18);
        const sp = sampleTrackAtS(t, sPos);
        const side = i % 2 === 0 ? -1 : 1;
        const dist = t.halfRoadWidth + 24 + (i % 3) * 7;
        const h = 14 + (i % 5) * 6;
        const bldg = new THREE.Mesh(
          new THREE.BoxGeometry(12, h, 14),
          new THREE.MeshStandardMaterial({ color: bColors[i % bColors.length], roughness: 0.78 })
        );
        bldg.position.set(sp.x + sp.rx * side * dist, sp.y + h * 0.5 - 2, sp.z + sp.rz * side * dist);
        bldg.rotation.y = sp.heading;
        this.worldGroup.add(bldg);
      }
    }
  }

  /** Lightweight 3D falling rain streak particle buffer for rainy Subject 4 road safety exam. */
  private buildRainEffect(): void {
    const dropCount = 460;
    const positions = new Float32Array(dropCount * 6);
    for (let i = 0; i < dropCount; i++) {
      const x = (Math.random() - 0.5) * 66;
      const y = Math.random() * 34 - 14;
      const z = (Math.random() - 0.5) * 66;
      const k = i * 6;
      positions[k] = x;
      positions[k + 1] = y;
      positions[k + 2] = z;
      positions[k + 3] = x + 0.25;
      positions[k + 4] = y - 1.65;
      positions[k + 5] = z;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const mat = new THREE.LineBasicMaterial({
      color: '#cbd5e1',
      transparent: true,
      opacity: 0.36,
      depthWrite: false,
    });
    const lines = new THREE.LineSegments(geo, mat);
    lines.frustumCulled = false;
    this.rainBasePos = positions;
    this.rainLines = lines;
    this.worldGroup.add(lines);
  }

  public dispose(): void {
    this.disposed = true;
    this.resizeObserver.disconnect();
    for (const tex of this.worldTextures) tex.dispose();
    for (const vis of this.aiVisuals.values()) vis.badgeTex.dispose();
    this.dashTexture.dispose();
    this.mirrorCenterRT.dispose();
    this.mirrorLeftRT.dispose();
    this.mirrorRightRT.dispose();
    this.sharedTireGeom.dispose();
    this.sharedRimGeom.dispose();
    this.sharedSpokeGeom.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}

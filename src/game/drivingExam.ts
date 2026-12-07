import type { TelemetryEvent, TelemetryQuizPrompt } from '@shared/protocol';
import type { TrackDefinition, TrackId } from './track';
import type { VehicleState } from './vehiclePhysics';

export type TrafficLightPhase = 'green' | 'yellow' | 'red';

export interface ExamZoneMarker {
  id: string;
  label: string;
  shortLabel: string;
  kind:
    | 'parking-bay'
    | 'side-park'
    | 'hill-stop'
    | 'right-angle'
    | 's-curve'
    | 'traffic-light'
    | 'crosswalk'
    | 'school'
    | 'bus-stop'
    | 'straight'
    | 'gear-shift'
    | 'pull-over'
    | 'quiz-gate';
  progressStart: number; // 0..1 along track
  progressEnd: number;
  side?: -1 | 0 | 1; // painted box side offset
  color: string;
  speedLimit?: number;
}

export interface ExamDeduction {
  id: number;
  reason: string;
  points: number;
  timeSec: number;
}

export interface ExamQuizItem {
  id: string;
  progress: number;
  scenario: string;
  question: string;
  options: string[];
  correctIndex: number;
  explanation: string;
}

export interface ExamQuizResult {
  id: string;
  scenario: string;
  question: string;
  chosenIndex: number;
  correctIndex: number;
  isCorrect: boolean;
  explanation: string;
}

export interface ExamSnapshot {
  active: boolean;
  trackId: TrackId;
  title: string;
  score: number;
  passingScore: number;
  passed: boolean;
  completed: boolean;
  stations: Array<{ id: string; label: string; status: 'pending' | 'active' | 'done' | 'skipped' }>;
  activeStationLabel: string;
  instruction: string;
  holdProgress: number; // 0..1 stop-hold timer bar (parking / hill stop / pull-over)
  trafficLight: TrafficLightPhase;
  trafficLightRemaining: number;
  deductions: ExamDeduction[];
  activeQuiz: ExamQuizItem | null;
  activeQuizIndex: number;
  totalQuizzes: number;
  lastQuizFeedback: ExamQuizResult | null;
  quizResults: ExamQuizResult[];
  isHillRollback: boolean;
}

export const KEMU4_QUIZZES: ExamQuizItem[] = [
  {
    id: 'q1-rain-brake',
    progress: 0.11,
    scenario: '情景 1 · 雨雾湿滑路面跟车',
    question: '雨天路面湿滑，附着力显著降低，配备 ABS 的车辆遇到前方突发紧急情况需要制动时，应如何操作？',
    options: [
      'A. 用力踩到底并保持踏板压力，同时稳握方向盘',
      'B. 反复快速轻点刹车，避免踩死',
      'C. 立即猛打方向盘向对向车道闪避',
      'D. 直接拉紧驻车制动器（手刹）紧急停靠',
    ],
    correctIndex: 0,
    explanation: 'ABS 旨在防止车轮抱死并保留转向能力，紧急情况应一脚用力踩死制动踏板不松开，同时稳控方向。',
  },
  {
    id: 'q2-downhill',
    progress: 0.27,
    scenario: '情景 2 · 山区长下坡制动',
    question: '即将进入连续长下坡路段，为防止行车制动器过热发生“热衰退”失灵，最安全合理的控速方式是？',
    options: [
      'A. 挂空挡（N 挡）滑行并持续踩刹车',
      'B. 提前减入低速挡，充分利用发动机制动配合间歇制动',
      'C. 熄火滑行以降低车速',
      'D. 挂最高挡位靠风阻自然减速',
    ],
    correctIndex: 1,
    explanation: '长下坡严禁空挡或熄火滑行！应提前切换低速挡借助发动机制动牵阻车速，减少刹车片过热风险。',
  },
  {
    id: 'q3-blind-curve',
    progress: 0.45,
    scenario: '情景 3 · 山区急弯会车',
    question: '驾驶机动车行经视线受阻的山区急弯路段，前方可能随时出现对向来车，正确的安全做法是？',
    options: [
      'A. 借用对向车道切弯心快速通过',
      'B. 减速、鸣喇叭示意并严格靠右侧车道行驶',
      'C. 开启远光灯强行催促对向车让行',
      'D. 加速超车尽快离开弯道',
    ],
    correctIndex: 1,
    explanation: '山区弯道视线盲区大，应遵循“减速、鸣号、靠右行”原则，严禁弯道超车或占道切弯。',
  },
  {
    id: 'q4-tunnel-lights',
    progress: 0.61,
    scenario: '情景 4 · 雾天与隧道灯光',
    question: '雨雾低能见度或进入照明不良的隧道与对向车辆会车时，应当如何规范使用车灯？',
    options: [
      'A. 始终开启远光灯照亮更远路面',
      'B. 仅开启示廓灯，关闭前照灯',
      'C. 开启近光灯、雾灯/示廓灯，严禁使用远光灯炫目',
      'D. 开启左转向灯提醒对方',
    ],
    correctIndex: 2,
    explanation: '雾天远光灯会产生强烈漫反射反而更看不清，且会车远光灯致盲对向驾驶员，应使用近光灯配合雾灯。',
  },
  {
    id: 'q5-crosswalk',
    progress: 0.77,
    scenario: '情景 5 · 路口黄灯与礼让行人',
    question: '车辆临近人行横道时发现有行人正在通过，且信号灯转为黄灯（车身尚未越过停止线），应如何处理？',
    options: [
      'A. 加速抢在红灯前绕过行人',
      'B. 连续鸣笛驱赶行人后通过',
      'C. 提前平稳减速，在停止线前停车等待并礼让行人',
      'D. 紧贴行人身后快速挤过',
    ],
    correctIndex: 2,
    explanation: '黄灯亮时未越过停止线的车辆应停车等待；遇行人正在通过人行横道必须停车礼让。',
  },
  {
    id: 'q6-hydroplane',
    progress: 0.9,
    scenario: '情景 6 · 积水路面“水滑”侧滑',
    question: '雨天高速驶过积水路段，轮胎与地面间形成水膜导致车辆发生“水滑”轻微侧滑时，应立即？',
    options: [
      'A. 急踩刹车让车瞬间停下',
      'B. 紧握方向盘保持直线，缓抬油门自然降速',
      'C. 向侧滑相反方向猛打满舵',
      'D. 猛踩油门冲出积水区',
    ],
    correctIndex: 1,
    explanation: '发生“水滑”时急刹或猛打方向极易失控甩尾，应双手紧握方向盘、松抬加速踏板，利用阻力平稳降速恢复抓地。',
  },
];

export function getExamZoneMarkers(trackId: TrackId): ExamZoneMarker[] {
  if (trackId === 'kemu2') {
    return [
      {
        id: 'reverse-park',
        label: '① 倒车入库',
        shortLabel: '倒车入库',
        kind: 'parking-bay',
        progressStart: 0.04,
        progressEnd: 0.11,
        side: 1,
        color: '#facc15',
        speedLimit: 22,
      },
      {
        id: 'side-park',
        label: '② 侧方停车',
        shortLabel: '侧方停车',
        kind: 'side-park',
        progressStart: 0.14,
        progressEnd: 0.21,
        side: 1,
        color: '#38bdf8',
        speedLimit: 22,
      },
      {
        id: 'hill-stop',
        label: '③ 坡道定点停车与起步',
        shortLabel: '坡道定点',
        kind: 'hill-stop',
        progressStart: 0.34,
        progressEnd: 0.41,
        side: 0,
        color: '#f97316',
        speedLimit: 32,
      },
      {
        id: 'right-angle',
        label: '④ 直角转弯',
        shortLabel: '直角转弯',
        kind: 'right-angle',
        progressStart: 0.52,
        progressEnd: 0.62,
        side: 0,
        color: '#a855f7',
        speedLimit: 30,
      },
      {
        id: 's-curve',
        label: '⑤ 曲线行驶 (S弯)',
        shortLabel: '曲线行驶',
        kind: 's-curve',
        progressStart: 0.66,
        progressEnd: 0.84,
        side: 0,
        color: '#10b981',
        speedLimit: 34,
      },
    ];
  }

  if (trackId === 'kemu3') {
    return [
      {
        id: 'light-1',
        label: '① 路口红绿灯',
        shortLabel: '红绿灯路口',
        kind: 'traffic-light',
        progressStart: 0.08,
        progressEnd: 0.12,
        side: 0,
        color: '#ef4444',
      },
      {
        id: 'crosswalk-1',
        label: '② 人行横道 / 学校减速',
        shortLabel: '礼让减速≤30',
        kind: 'school',
        progressStart: 0.17,
        progressEnd: 0.23,
        side: 0,
        color: '#f59e0b',
        speedLimit: 30,
      },
      {
        id: 'straight-1',
        label: '③ 直线行驶',
        shortLabel: '直线行驶',
        kind: 'straight',
        progressStart: 0.3,
        progressEnd: 0.41,
        side: 0,
        color: '#38bdf8',
      },
      {
        id: 'gear-shift',
        label: '④ 加减挡提速 (≥40km/h)',
        shortLabel: '加减挡区',
        kind: 'gear-shift',
        progressStart: 0.42,
        progressEnd: 0.52,
        side: 0,
        color: '#10b981',
      },
      {
        id: 'bus-stop',
        label: '⑤ 公交站减速',
        shortLabel: '公交站≤30',
        kind: 'bus-stop',
        progressStart: 0.56,
        progressEnd: 0.62,
        side: 1,
        color: '#f59e0b',
        speedLimit: 30,
      },
      {
        id: 'light-2',
        label: '⑥ 东环红绿灯',
        shortLabel: '红绿灯路口',
        kind: 'traffic-light',
        progressStart: 0.65,
        progressEnd: 0.69,
        side: 0,
        color: '#ef4444',
      },
      {
        id: 'pull-over',
        label: '⑦ 靠边停车',
        shortLabel: '靠边停车',
        kind: 'pull-over',
        progressStart: 0.84,
        progressEnd: 0.93,
        side: 1,
        color: '#22c55e',
        speedLimit: 25,
      },
    ];
  }

  if (trackId === 'kemu4') {
    return KEMU4_QUIZZES.map((q, idx) => ({
      id: q.id,
      label: q.scenario,
      shortLabel: `情景 ${idx + 1}`,
      kind: 'quiz-gate',
      progressStart: Math.max(0.02, q.progress - 0.015),
      progressEnd: Math.min(0.98, q.progress + 0.015),
      side: 0,
      color: '#2dd4bf',
    }));
  }

  return [];
}

/** Optional Web Speech API Chinese examiner voice announcement (gracefully no-ops if unavailable) */
function speakExaminer(text: string, muted: boolean): void {
  if (muted || typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  try {
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = 'zh-CN';
    utter.rate = 1.12;
    utter.volume = 0.85;
    window.speechSynthesis.speak(utter);
  } catch {
    // ignore unsupported environments
  }
}

export interface ExamTickEvent {
  event: TelemetryEvent;
  intensity: number;
  toast?: { text: string; tone: 'emerald' | 'amber' | 'sky' };
}

export class DrivingExamManager {
  private track: TrackDefinition;
  private zones: ExamZoneMarker[] = [];
  private stationStatus = new Map<string, 'pending' | 'active' | 'done' | 'skipped'>();
  private score = 100;
  private deductions: ExamDeduction[] = [];
  private deductionSeq = 0;
  private elapsedSec = 0;
  private holdTimer = 0;
  private reverseSeenInBay = false;
  private hillStoppedOk = false;
  private hillStartS = 0;
  private straightDriftSum = 0;
  private straightSamples = 0;
  private gearPeakSpeed = 0;
  private isHillRollback = false;
  private completed = false;
  private muted = false;

  // Penalty cooldown map so one mistake doesn't spam -10 every 16ms frame!
  private cooldowns = new Map<string, number>();
  private announcedZones = new Set<string>();
  private passedLights = new Set<string>();

  // Subject 4 quiz state
  private activeQuiz: ExamQuizItem | null = null;
  private triggeredQuizzes = new Set<string>();
  private quizResults: ExamQuizResult[] = [];
  private lastQuizFeedback: ExamQuizResult | null = null;
  private feedbackTimer = 0;

  // Dynamic traffic light cycle: 11s green -> 2.5s yellow -> 7.5s red (21s total)
  private lightClock = 0;

  constructor(track: TrackDefinition) {
    this.track = track;
    this.reset(track);
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (muted && typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore
      }
    }
  }

  public get isExamTrack(): boolean {
    return this.track.category === 'exam';
  }

  public get isQuizPaused(): boolean {
    return this.activeQuiz !== null;
  }

  public getTrafficLightState(): { phase: TrafficLightPhase; remaining: number } {
    const cycle = 21.0;
    const t = this.lightClock % cycle;
    if (t < 11.0) return { phase: 'green', remaining: Math.ceil(11.0 - t) };
    if (t < 13.5) return { phase: 'yellow', remaining: Math.ceil(13.5 - t) };
    return { phase: 'red', remaining: Math.ceil(cycle - t) };
  }

  public reset(track: TrackDefinition = this.track): void {
    this.track = track;
    this.zones = getExamZoneMarkers(track.id);
    this.stationStatus.clear();
    for (const z of this.zones) {
      this.stationStatus.set(z.id, 'pending');
    }
    this.score = 100;
    this.deductions = [];
    this.elapsedSec = 0;
    this.holdTimer = 0;
    this.reverseSeenInBay = false;
    this.hillStoppedOk = false;
    this.hillStartS = 0;
    this.straightDriftSum = 0;
    this.straightSamples = 0;
    this.gearPeakSpeed = 0;
    this.isHillRollback = false;
    this.completed = false;
    this.cooldowns.clear();
    this.announcedZones.clear();
    this.passedLights.clear();
    this.activeQuiz = null;
    this.triggeredQuizzes.clear();
    this.quizResults = [];
    this.lastQuizFeedback = null;
    this.feedbackTimer = 0;
    this.lightClock = 3.5; // Start comfortably on green/mid-cycle
  }

  public skipCurrentStation(): void {
    if (!this.isExamTrack) return;
    if (this.activeQuiz) {
      this.submitQuizAnswer(-1);
      return;
    }
    const next = this.zones.find((z) => {
      const st = this.stationStatus.get(z.id);
      return st === 'active' || st === 'pending';
    });
    if (next) {
      this.stationStatus.set(next.id, 'skipped');
      this.holdTimer = 0;
    }
  }

  public submitQuizAnswer(optionIndex: number): ExamTickEvent | null {
    const q = this.activeQuiz;
    if (!q) return null;
    const isCorrect = optionIndex === q.correctIndex;
    const res: ExamQuizResult = {
      id: q.id,
      scenario: q.scenario,
      question: q.question,
      chosenIndex: optionIndex,
      correctIndex: q.correctIndex,
      isCorrect,
      explanation: q.explanation,
    };
    this.quizResults.push(res);
    this.lastQuizFeedback = res;
    this.feedbackTimer = 4.2;
    this.stationStatus.set(q.id, 'done');
    this.activeQuiz = null;

    if (isCorrect) {
      speakExaminer('回答正确，继续安全行驶', this.muted);
      return {
        event: 'pass',
        intensity: 0.75,
        toast: { text: `${q.scenario}：回答正确！`, tone: 'emerald' },
      };
    }
    this.addDeduction(`${q.scenario} 答题错误`, 10);
    speakExaminer('回答错误，扣10分，请注意安全解析', this.muted);
    return {
      event: 'penalty',
      intensity: 0.85,
      toast: { text: `${q.scenario}：答错扣 10 分`, tone: 'amber' },
    };
  }

  public notifyCollision(): ExamTickEvent | null {
    if (!this.isExamTrack || this.completed) return null;
    if (!this.canTrigger('collision', 2.4)) return null;
    const pts = this.track.id === 'kemu2' ? 10 : 20;
    this.addDeduction(this.track.id === 'kemu2' ? '碰擦边线/桩杆护栏' : '发生碰撞事故风险', pts);
    return {
      event: 'penalty',
      intensity: 0.9,
      toast: { text: `扣 ${pts} 分：${this.track.id === 'kemu2' ? '碰擦护栏/桩杆' : '未保持安全车距发生刮擦'}`, tone: 'amber' },
    };
  }

  public step(
    dt: number,
    state: VehicleState,
    steerInput: number,
    brakeInput: number
  ): ExamTickEvent[] {
    const out: ExamTickEvent[] = [];
    if (!this.isExamTrack) return out;

    this.lightClock += dt;
    if (this.feedbackTimer > 0) {
      this.feedbackTimer = Math.max(0, this.feedbackTimer - dt);
      if (this.feedbackTimer === 0) this.lastQuizFeedback = null;
    }

    if (state.phase !== 'racing' || this.activeQuiz || this.completed) {
      return out;
    }

    this.elapsedSec += dt;
    const p = state.projection.progress;
    const lat = state.projection.lateralOffset;
    const spd = state.speedKmh;
    const roadHw = this.track.halfRoadWidth;

    // 1. Line touching / off-road edge penalty (curb/runoff)
    if (state.surface === 'runoff' && spd > 5 && this.canTrigger('offroad', 2.6)) {
      const pts = this.track.id === 'kemu2' ? 10 : 10;
      this.addDeduction('车身越线驶出车道', pts);
      out.push({
        event: 'penalty',
        intensity: 0.7,
        toast: { text: `扣 ${pts} 分：压线驶出考场边缘`, tone: 'amber' },
      });
    }

    // 2. Real hill rollback detection (any uphill > 4.5% where car slides backward in D mode!)
    if (
      state.projection.slope > 0.045 &&
      state.gearMode === 'D' &&
      state.forwardSpeed < -0.55
    ) {
      this.isHillRollback = true;
      if (this.canTrigger('rollback', 1.8)) {
        const pts = this.track.id === 'kemu2' ? 10 : 5;
        this.addDeduction('坡道起步后溜超距', pts);
        speakExaminer('注意坡道后溜，及时给油起步', this.muted);
        out.push({
          event: 'rollback',
          intensity: 0.9,
          toast: { text: `警告：坡道后溜！扣 ${pts} 分（请给油起步）`, tone: 'amber' },
        });
      }
    } else {
      this.isHillRollback = false;
    }

    // 3. Track-specific exam rules
    if (this.track.id === 'kemu2') {
      this.stepKemu2(dt, state, p, lat, spd, roadHw, out);
    } else if (this.track.id === 'kemu3') {
      this.stepKemu3(dt, state, p, lat, spd, roadHw, steerInput, out);
    } else if (this.track.id === 'kemu4') {
      this.stepKemu4(state, p, spd, brakeInput, out);
    }

    return out;
  }

  private stepKemu2(
    dt: number,
    state: VehicleState,
    p: number,
    lat: number,
    spd: number,
    roadHw: number,
    out: ExamTickEvent[]
  ): void {
    // Only check active zones once car has crossed start line (totalDist > 0)
    if (state.totalDist < 0) return;

    for (const z of this.zones) {
      const st = this.stationStatus.get(z.id);
      if (st === 'done' || st === 'skipped') continue;

      const inZone = p >= z.progressStart && p <= z.progressEnd;
      if (inZone && !this.announcedZones.has(z.id)) {
        this.announcedZones.add(z.id);
        this.stationStatus.set(z.id, 'active');
        this.holdTimer = 0;
        this.reverseSeenInBay = false;
        this.hillStoppedOk = false;
        speakExaminer(`前方进入${z.shortLabel}`, this.muted);
      }

      if (z.id === 'reverse-park' && inZone) {
        if (state.gear === 'R' || state.forwardSpeed < -0.2) this.reverseSeenInBay = true;
        // Pull into right yellow bay (lat > 1.2) and stop smoothly for 1.0s
        if (lat > 1.0 && spd <= 3) {
          this.holdTimer += dt;
          if (this.holdTimer >= 1.0) {
            this.markPassed(
              z,
              this.reverseSeenInBay ? '倒车入库完美入位！' : '入库停稳通过（可挂 R 挡练习倒车）',
              out
            );
          }
        } else {
          this.holdTimer = Math.max(0, this.holdTimer - dt * 0.6);
        }
      } else if (z.id === 'side-park' && inZone) {
        if (lat > 1.6 && spd <= 3) {
          this.holdTimer += dt;
          if (this.holdTimer >= 1.0) {
            this.markPassed(z, '侧方停车入位通过！', out);
          }
        } else {
          this.holdTimer = Math.max(0, this.holdTimer - dt * 0.6);
        }
      } else if (z.id === 'hill-stop') {
        if (inZone && !this.hillStoppedOk) {
          if (spd <= 2.5) {
            this.holdTimer += dt;
            if (this.holdTimer >= 1.1) {
              this.hillStoppedOk = true;
              this.hillStartS = state.totalDist;
              speakExaminer('定点停车成功，请平稳给油起步，防后溜', this.muted);
              out.push({
                event: 'pass',
                intensity: 0.6,
                toast: { text: '坡道定点停稳！请平稳踩油门起步（防后溜）', tone: 'sky' },
              });
            }
          } else {
            this.holdTimer = Math.max(0, this.holdTimer - dt * 0.5);
          }
        } else if (this.hillStoppedOk && state.totalDist > this.hillStartS + 14) {
          this.markPassed(z, '坡道定点停车与起步通过！', out);
        } else if (p > z.progressEnd + 0.04 && !this.hillStoppedOk && st === 'active') {
          this.addDeduction('坡道未按规定定点停车', 10);
          this.stationStatus.set(z.id, 'skipped');
          out.push({
            event: 'penalty',
            intensity: 0.75,
            toast: { text: '扣 10 分：坡道未定点停车', tone: 'amber' },
          });
        }
      } else if (z.id === 'right-angle') {
        if (inZone && spd > 36 && this.canTrigger('ra-spd', 2.5)) {
          this.addDeduction('直角转弯车速过快', 5);
          out.push({
            event: 'penalty',
            intensity: 0.6,
            toast: { text: '扣 5 分：直角转弯请控速 ≤ 30 km/h', tone: 'amber' },
          });
        }
        if (p > z.progressEnd && st === 'active') {
          this.markPassed(z, '直角转弯平稳通过！', out);
        }
      } else if (z.id === 's-curve') {
        if (inZone && Math.abs(lat) > roadHw - 0.6 && this.canTrigger('sc-line', 2.2)) {
          this.addDeduction('曲线行驶车轮压边线', 10);
          out.push({
            event: 'penalty',
            intensity: 0.75,
            toast: { text: '扣 10 分：S 弯压边线', tone: 'amber' },
          });
        }
        if (p > z.progressEnd && st === 'active') {
          this.markPassed(z, '曲线行驶（S 弯）顺利通过！', out);
        }
      }

      // If driver drives past parking bay without stopping
      if (
        (z.id === 'reverse-park' || z.id === 'side-park') &&
        st === 'active' &&
        p > z.progressEnd + 0.025
      ) {
        this.addDeduction(`跳过${z.shortLabel}未停稳`, 10);
        this.stationStatus.set(z.id, 'skipped');
        out.push({
          event: 'penalty',
          intensity: 0.7,
          toast: { text: `扣 10 分：未在${z.shortLabel}框内停稳`, tone: 'amber' },
        });
      }
    }
  }

  private stepKemu3(
    dt: number,
    state: VehicleState,
    p: number,
    lat: number,
    spd: number,
    roadHw: number,
    steerInput: number,
    out: ExamTickEvent[]
  ): void {
    if (state.totalDist < 0) return;

    // Arterial road speed limit: 60 km/h
    if (spd > 66 && this.canTrigger('k3-limit', 3.0)) {
      this.addDeduction('城市道路超速行驶 (>60 km/h)', 10);
      speakExaminer('超速行驶，请减速', this.muted);
      out.push({
        event: 'penalty',
        intensity: 0.75,
        toast: { text: '扣 10 分：超过主干道限速 60 km/h', tone: 'amber' },
      });
    }

    const light = this.getTrafficLightState();

    for (const z of this.zones) {
      const st = this.stationStatus.get(z.id);
      if (st === 'done' || st === 'skipped') continue;

      const approaching = p >= z.progressStart - 0.03 && p < z.progressStart;
      const inZone = p >= z.progressStart && p <= z.progressEnd;

      if ((approaching || inZone) && !this.announcedZones.has(z.id)) {
        this.announcedZones.add(z.id);
        this.stationStatus.set(z.id, 'active');
        this.holdTimer = 0;
        if (z.kind === 'traffic-light') {
          speakExaminer('前方红绿灯路口，注意观察信号灯', this.muted);
        } else if (z.kind === 'school') {
          speakExaminer('前方通过人行横道和学校区域，请减速至30以下', this.muted);
        } else if (z.kind === 'bus-stop') {
          speakExaminer('前方公交车站，请减速慢行', this.muted);
        } else if (z.kind === 'straight') {
          this.straightDriftSum = 0;
          this.straightSamples = 0;
          speakExaminer('请保持直线行驶，稳住方向盘', this.muted);
        } else if (z.kind === 'gear-shift') {
          this.gearPeakSpeed = spd;
          speakExaminer('请完成加减挡操作，提速至40以上', this.muted);
        } else if (z.kind === 'pull-over') {
          speakExaminer('请靠右侧边线平稳停车，结束考试', this.muted);
        }
      }

      if (z.kind === 'traffic-light') {
        const stopLineP = z.progressStart + 0.012;
        if (p >= stopLineP && p <= z.progressEnd && !this.passedLights.has(z.id)) {
          this.passedLights.add(z.id);
          if (light.phase === 'red' && spd > 6) {
            this.addDeduction(`${z.shortLabel}闯红灯`, 20);
            speakExaminer('闯红灯违章，扣20分', this.muted);
            this.stationStatus.set(z.id, 'skipped');
            out.push({
              event: 'penalty',
              intensity: 1.0,
              toast: { text: '扣 20 分：闯红灯违章！（练习模式可继续）', tone: 'amber' },
            });
          } else {
            this.markPassed(z, `${z.shortLabel}依规绿灯通过`, out);
          }
        }
      } else if (z.kind === 'school' || z.kind === 'bus-stop') {
        if (inZone && spd > 34 && this.canTrigger(`spd-${z.id}`, 2.5)) {
          this.addDeduction(`通过${z.shortLabel}未减速至 30 以下`, 10);
          out.push({
            event: 'penalty',
            intensity: 0.75,
            toast: { text: `扣 10 分：${z.shortLabel}请控速 ≤ 30 km/h`, tone: 'amber' },
          });
        }
        if (p > z.progressEnd && st === 'active') {
          this.markPassed(z, `${z.shortLabel}安全通过`, out);
        }
      } else if (z.kind === 'straight') {
        if (inZone) {
          this.straightDriftSum += Math.abs(steerInput);
          this.straightSamples += 1;
        } else if (p > z.progressEnd && st === 'active') {
          const avgSteer =
            this.straightSamples > 0 ? this.straightDriftSum / this.straightSamples : 0;
          if (avgSteer > 0.24) {
            this.addDeduction('直线行驶方向跑偏幅度过大', 10);
            this.stationStatus.set(z.id, 'skipped');
            out.push({
              event: 'penalty',
              intensity: 0.7,
              toast: { text: '扣 10 分：直线行驶方向不稳', tone: 'amber' },
            });
          } else {
            this.markPassed(z, '直线行驶稳定通过！', out);
          }
        }
      } else if (z.kind === 'gear-shift') {
        if (inZone) {
          this.gearPeakSpeed = Math.max(this.gearPeakSpeed, spd);
        } else if (p > z.progressEnd && st === 'active') {
          if (this.gearPeakSpeed >= 40) {
            this.markPassed(z, `加减挡达标 (峰值 ${this.gearPeakSpeed} km/h)`, out);
          } else {
            this.addDeduction('加减挡路段未提速至 40 km/h', 10);
            this.stationStatus.set(z.id, 'skipped');
            out.push({
              event: 'penalty',
              intensity: 0.65,
              toast: { text: '扣 10 分：加减挡未达 40 km/h', tone: 'amber' },
            });
          }
        }
      } else if (z.kind === 'pull-over' && inZone) {
        if (lat > roadHw * 0.35 && spd <= 2.5) {
          this.holdTimer += dt;
          if (this.holdTimer >= 1.1) {
            this.markPassed(z, '靠边停车平稳完成！', out);
            this.completed = true;
            state.phase = 'finished';
            out.push({ event: 'finish', intensity: 1.0 });
          }
        } else {
          this.holdTimer = Math.max(0, this.holdTimer - dt * 0.5);
        }
      }
    }
  }

  private stepKemu4(
    state: VehicleState,
    p: number,
    spd: number,
    brakeInput: number,
    out: ExamTickEvent[]
  ): void {
    if (state.totalDist < 0) return;

    // Wet road speed limit: 55 km/h
    if (spd > 62 && this.canTrigger('k4-spd', 3.2)) {
      this.addDeduction('雨雾湿滑路面超速 (>55 km/h)', 10);
      out.push({
        event: 'penalty',
        intensity: 0.75,
        toast: { text: '扣 10 分：雨雾路面请控速 ≤ 55 km/h', tone: 'amber' },
      });
    }

    // Warn on reckless sudden skidding on wet tarmac
    if (brakeInput > 0.85 && state.slipRatio > 0.55 && spd > 42 && this.canTrigger('k4-skid', 3.5)) {
      this.addDeduction('湿滑路面急刹引发大幅侧滑', 5);
      out.push({
        event: 'penalty',
        intensity: 0.65,
        toast: { text: '扣 5 分：雨天忌急刹猛打方向', tone: 'amber' },
      });
    }

    // Trigger 6 authentic scenario quizzes when crossing glowing 3D arches
    for (const q of KEMU4_QUIZZES) {
      if (this.triggeredQuizzes.has(q.id)) continue;
      if (p >= q.progress - 0.012 && p <= q.progress + 0.025) {
        this.triggeredQuizzes.add(q.id);
        this.stationStatus.set(q.id, 'active');
        this.activeQuiz = q;
        // Gently bring car down to safe pace during quiz pause
        state.vx *= 0.25;
        state.vz *= 0.25;
        state.forwardSpeed *= 0.25;
        speakExaminer(`${q.scenario}，请作答`, this.muted);
        out.push({
          event: 'countdown',
          intensity: 0.6,
          toast: { text: `触发 ${q.scenario}，请在电脑或手机端作答`, tone: 'sky' },
        });
        break;
      }
    }
  }

  private markPassed(z: ExamZoneMarker, msg: string, out: ExamTickEvent[]): void {
    this.stationStatus.set(z.id, 'done');
    this.holdTimer = 0;
    speakExaminer(`${z.shortLabel}通过`, this.muted);
    out.push({
      event: 'pass',
      intensity: 0.8,
      toast: { text: `✓ ${msg}`, tone: 'emerald' },
    });
  }

  private addDeduction(reason: string, points: number): void {
    this.score = Math.max(0, this.score - points);
    this.deductions.unshift({
      id: ++this.deductionSeq,
      reason,
      points,
      timeSec: Math.round(this.elapsedSec),
    });
    if (this.deductions.length > 14) this.deductions.pop();
  }

  private canTrigger(key: string, cooldownSec: number): boolean {
    const last = this.cooldowns.get(key) ?? -999;
    if (this.elapsedSec - last < cooldownSec) return false;
    this.cooldowns.set(key, this.elapsedSec);
    return true;
  }

  public getTelemetryQuiz(): TelemetryQuizPrompt | null {
    if (!this.activeQuiz) return null;
    const idx = KEMU4_QUIZZES.findIndex((q) => q.id === this.activeQuiz!.id);
    return {
      id: this.activeQuiz.id,
      index: idx + 1,
      total: KEMU4_QUIZZES.length,
      title: `${this.activeQuiz.scenario}：${this.activeQuiz.question}`,
      options: this.activeQuiz.options,
    };
  }

  public getSnapshot(state: VehicleState): ExamSnapshot {
    const passingScore = this.track.passingScore ?? 90;
    const light = this.getTrafficLightState();
    const stations = this.zones.map((z) => ({
      id: z.id,
      label: z.shortLabel,
      status: this.stationStatus.get(z.id) ?? 'pending',
    }));

    const currentZone =
      this.zones.find((z) => this.stationStatus.get(z.id) === 'active') ??
      this.zones.find((z) => this.stationStatus.get(z.id) === 'pending') ??
      null;

    let instruction = '沿路线平稳行驶至终点完成考核';
    if (this.track.id === 'kemu2' && currentZone) {
      if (currentZone.id === 'reverse-park')
        instruction = '靠右驶入黄色车库框停稳 1 秒（可切 R 挡练习倒车）';
      else if (currentZone.id === 'side-park')
        instruction = '贴右驶入蓝色侧方车位框内停稳 1 秒';
      else if (currentZone.id === 'hill-stop')
        instruction = this.hillStoppedOk
          ? '已停稳！请果断踩油门坡道起步，谨防重力后溜'
          : '驶上 10% 陡坡桥，在橙色定点线内刹停 1 秒';
      else if (currentZone.id === 'right-angle')
        instruction = '控速 ≤ 30 km/h 平稳完成直角转弯，勿压边线';
      else if (currentZone.id === 's-curve')
        instruction = '控速居中通过 S 形曲线行驶，勿压黄边线';
    } else if (this.track.id === 'kemu3' && currentZone) {
      if (currentZone.kind === 'traffic-light')
        instruction =
          light.phase === 'red'
            ? `红灯剩余 ${light.remaining}s — 请在停止线前稳停等待！`
            : light.phase === 'yellow'
              ? '黄灯警示 — 减速准备停车！'
              : `绿灯剩余 ${light.remaining}s — 观察安全后通过`;
      else if (currentZone.kind === 'school' || currentZone.kind === 'bus-stop')
        instruction = `前方${currentZone.shortLabel}，提前轻踩刹车控速 ≤ 30 km/h`;
      else if (currentZone.kind === 'straight')
        instruction = '保持直线行驶，微调方向盘勿大幅左右摆动';
      else if (currentZone.kind === 'gear-shift')
        instruction = '平稳加油提速至 ≥ 40 km/h 完成加减挡考核';
      else if (currentZone.kind === 'pull-over')
        instruction = '向右靠拢贴近右侧边线，平稳刹停 1 秒结束考试';
    } else if (this.track.id === 'kemu4') {
      instruction = this.activeQuiz
        ? '请回答当前安全文明情景题（按 1-4 / 点击 / 手机遥控）'
        : `雨雾湿滑路段限速 55 km/h · 已答题 ${this.quizResults.length}/${KEMU4_QUIZZES.length}`;
    }

    const doneByFinish = state.phase === 'finished' || this.completed;

    return {
      active: this.isExamTrack,
      trackId: this.track.id,
      title: this.track.name,
      score: this.score,
      passingScore,
      passed: this.score >= passingScore,
      completed: doneByFinish,
      stations,
      activeStationLabel: currentZone ? currentZone.label : '返回终点完成考试',
      instruction,
      holdProgress: Math.min(1, this.holdTimer / 1.05),
      trafficLight: light.phase,
      trafficLightRemaining: light.remaining,
      deductions: this.deductions.slice(0, 8),
      activeQuiz: this.activeQuiz,
      activeQuizIndex: this.activeQuiz
        ? KEMU4_QUIZZES.findIndex((q) => q.id === this.activeQuiz!.id) + 1
        : 0,
      totalQuizzes: KEMU4_QUIZZES.length,
      lastQuizFeedback: this.lastQuizFeedback,
      quizResults: this.quizResults.slice(),
      isHillRollback: this.isHillRollback,
    };
  }
}

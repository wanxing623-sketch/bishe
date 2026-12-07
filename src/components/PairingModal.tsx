import React, { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import {
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Keyboard,
  Play,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Wifi,
  X,
  Zap,
} from 'lucide-react';
import type { ServerInfoResponse } from '@shared/protocol';
import type { TrackId } from '../game/track';
import type { LinkMetrics } from '../net/linkClient';
import { buildControllerUrl, getAppBaseUrl } from '../net/runtimeMode';
import { formatSensorLabel } from '../sensors/motionSensor';
import { getLatencyColorClass } from '../utils/format';
import { TrackSelector } from './TrackSelector';

interface PairingModalProps {
  metrics: LinkMetrics;
  serverInfo: ServerInfoResponse | null;
  liveSteer: number;
  liveThrottle: number;
  liveBrake: number;
  selectedTrackId: TrackId;
  aiCount: number;
  canClose: boolean;
  onClose: () => void;
  onStartRace: () => void;
  onStartKeyboard: () => void;
  onRegenerateRoom: () => void;
  onSelectTrack: (trackId: TrackId) => void;
  onChangeAiCount: (count: number) => void;
}

function isLocalOrLanHost(hostname: string): boolean {
  if (hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '::1') return true;
  if (hostname.endsWith('.local')) return true;
  return /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[0-1])\.)/.test(hostname);
}

export const PairingModal: React.FC<PairingModalProps> = ({
  metrics,
  serverInfo,
  liveSteer,
  liveThrottle,
  liveBrake,
  selectedTrackId,
  aiCount,
  canClose,
  onClose,
  onStartRace,
  onStartKeyboard,
  onRegenerateRoom,
  onSelectTrack,
  onChangeAiCount,
}) => {
  const [selectedOrigin, setSelectedOrigin] = useState<string>('');
  const [copied, setCopied] = useState(false);

  const browserHostname = window.location.hostname;
  const browserIsLocal =
    browserHostname === 'localhost' || browserHostname === '127.0.0.1' || browserHostname === '::1';
  const showLanInterfaces = isLocalOrLanHost(browserHostname);
  const browserOrigin = window.location.origin;

  const originChoices = useMemo(() => {
    const items: Array<{ label: string; sub: string; origin: string; recommended?: boolean }> = [];
    if (!browserIsLocal) {
      items.push({
        label: '当前访问地址',
        sub: window.location.host,
        origin: browserOrigin,
        recommended: true,
      });
    }
    if (showLanInterfaces && serverInfo?.interfaces) {
      for (const iface of serverInfo.interfaces) {
        if (items.some((x) => x.origin === iface.url)) continue;
        items.push({
          label:
            iface.kind === 'hotspot'
              ? `热点 ${iface.name}`
              : iface.kind === 'lan'
                ? `局域网 ${iface.name}`
                : iface.name,
          sub: iface.address,
          origin: iface.url,
          recommended: browserIsLocal && iface.recommended,
        });
      }
    }
    if (items.length === 0) {
      items.push({
        label: '本机地址',
        sub: window.location.host,
        origin: browserOrigin,
        recommended: true,
      });
    }
    return items;
  }, [browserIsLocal, browserOrigin, serverInfo, showLanInterfaces]);

  const activeOrigin = useMemo(() => {
    if (selectedOrigin && originChoices.some((c) => c.origin === selectedOrigin)) {
      return selectedOrigin;
    }
    const rec = originChoices.find((c) => c.recommended) || originChoices[0];
    return rec?.origin || browserOrigin;
  }, [selectedOrigin, originChoices, browserOrigin]);

  const pairingUrl = useMemo(() => {
    if (!metrics.room) return '';
    if (metrics.staticMode) {
      return buildControllerUrl(getAppBaseUrl(), metrics.room, false);
    }
    return buildControllerUrl(activeOrigin, metrics.room, false);
  }, [activeOrigin, metrics.room, metrics.staticMode]);

  const localSimUrl = useMemo(() => {
    const base = metrics.staticMode ? getAppBaseUrl() : browserOrigin;
    if (!metrics.room) {
      return metrics.staticMode ? `${base}?mode=controller&sim=1` : '/controller?sim=1';
    }
    return buildControllerUrl(base, metrics.room, true);
  }, [browserOrigin, metrics.room, metrics.staticMode]);

  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  useEffect(() => {
    let cancelled = false;
    if (!pairingUrl) {
      setQrDataUrl('');
      return;
    }
    QRCode.toDataURL(pairingUrl, {
      errorCorrectionLevel: 'M',
      margin: 1,
      width: 384,
      color: {
        dark: '#0f172a',
        light: '#ffffff',
      },
    })
      .then((url) => {
        if (!cancelled) setQrDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) {
          setQrDataUrl(metrics.staticMode ? '' : `/api/qr?url=${encodeURIComponent(pairingUrl)}`);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [pairingUrl, metrics.staticMode]);

  const pairingIsHttps = activeOrigin.startsWith('https://');
  const isPaired = metrics.status === 'paired';
  const sensorCalibrated = Boolean(metrics.peerMeta?.calibrated);
  const stepDone1 = Boolean(metrics.room);
  const stepDone2 = isPaired;
  const stepDone3 = isPaired && sensorCalibrated;

  const handleCopy = async () => {
    if (!pairingUrl) return;
    try {
      await navigator.clipboard.writeText(pairingUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Fallback prompt
      window.prompt('复制手机端连接地址：', pairingUrl);
    }
  };

  const handleOpenSimulator = () => {
    const popup = window.open(
      localSimUrl,
      'apex_controller_sim',
      'width=840,height=430,menubar=no,toolbar=no,location=no,status=no'
    );
    if (!popup) {
      window.open(localSimUrl, '_blank', 'noopener');
    }
  };

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center p-3 sm:p-4 bg-slate-950/55 backdrop-blur-sm overflow-y-auto">
      <div className="relative w-full max-w-4xl my-auto max-h-[94dvh] flex flex-col rounded-3xl bg-[#0e141e]/94 border border-white/14 shadow-[0_32px_90px_rgba(0,0,0,0.65)] overflow-hidden text-slate-100">
        {/* Top racing accent strip */}
        <div className="h-1 w-full shrink-0 bg-gradient-to-r from-orange-500 via-amber-400 to-emerald-400" />

        {/* Header */}
        <div className="flex items-center justify-between px-6 pt-5 pb-4 border-b border-white/8">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-orange-500/18 border border-orange-400/35 text-orange-400">
              <Wifi className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2.5">
                <h1 className="text-lg font-extrabold tracking-tight text-white">
                  APEX LINK <span className="text-orange-400">·</span> 双端体感赛车
                </h1>
                <span className="rounded-full bg-white/8 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-slate-300">
                  显示端主机
                </span>
              </div>
              <p className="text-xs text-slate-400 mt-0.5">
                手机扫码秒变 60Hz 陀螺仪方向盘 · 支持 WebSocket 与 WebRTC UDP 直连
              </p>
            </div>
          </div>

          {canClose && (
            <button
              onClick={onClose}
              className="rounded-xl p-2 text-slate-400 hover:bg-white/10 hover:text-white transition"
              title="返回画面 (Esc)"
              aria-label="关闭配对窗口"
            >
              <X className="h-5 w-5" />
            </button>
          )}
        </div>

        {/* Main scrollable body */}
        <div className="overflow-y-auto p-5 sm:p-6 space-y-5">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-5 sm:gap-6">
          {/* Left: QR Code & Room Code */}
          <div className="md:col-span-5 flex flex-col items-center">
            <div className="relative p-3.5 rounded-2xl bg-white shadow-xl ring-1 ring-white/25">
              {/* Viewfinder corners */}
              <span className="absolute -top-1 -left-1 w-5 h-5 border-t-[3px] border-l-[3px] border-orange-500 rounded-tl-lg" />
              <span className="absolute -top-1 -right-1 w-5 h-5 border-t-[3px] border-r-[3px] border-orange-500 rounded-tr-lg" />
              <span className="absolute -bottom-1 -left-1 w-5 h-5 border-b-[3px] border-l-[3px] border-orange-500 rounded-bl-lg" />
              <span className="absolute -bottom-1 -right-1 w-5 h-5 border-b-[3px] border-r-[3px] border-orange-500 rounded-br-lg" />

              {qrDataUrl ? (
                <img
                  src={qrDataUrl}
                  alt={`扫码配对房间 ${metrics.room}`}
                  className="w-48 h-48 block rounded-lg"
                />
              ) : (
                <div className="w-48 h-48 flex items-center justify-center text-slate-500 text-xs font-medium">
                  正在生成二维码…
                </div>
              )}

              {isPaired && (
                <div className="absolute inset-0 rounded-2xl bg-slate-950/72 backdrop-blur-[2px] flex flex-col items-center justify-center text-center p-4">
                  <CheckCircle2 className="h-12 w-12 text-emerald-400 mb-2" />
                  <div className="text-sm font-bold text-white">手机方向盘已配对</div>
                  <div className="text-xs text-emerald-300 mt-0.5">
                    {metrics.peerLabel || '移动方向盘'}
                  </div>
                  <div className="text-[11px] text-slate-300/80 mt-2">
                    新手机扫码可随时接管
                  </div>
                </div>
              )}
            </div>

            {/* Room code pill */}
            <div className="mt-4 w-full flex items-center justify-between rounded-2xl bg-slate-900/90 border border-white/10 px-4 py-2.5">
              <div>
                <div className="text-[10px] uppercase tracking-widest text-slate-400 font-semibold">
                  房间配对码
                </div>
                <div className="text-2xl font-black font-mono tracking-[0.28em] text-white leading-tight">
                  {metrics.room || '----'}
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  onClick={handleCopy}
                  disabled={!pairingUrl}
                  className="flex items-center gap-1 rounded-xl bg-white/8 hover:bg-white/15 px-2.5 py-2 text-xs font-medium text-slate-200 transition disabled:opacity-40"
                  title="复制手机端配对链接"
                >
                  {copied ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-400" />
                      <span className="text-emerald-300">已复制</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      <span>复制</span>
                    </>
                  )}
                </button>
                <button
                  onClick={onRegenerateRoom}
                  className="rounded-xl bg-white/8 hover:bg-white/15 p-2 text-slate-300 hover:text-white transition"
                  title="更换新房间码"
                  aria-label="更换新房间码"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            {/* Network interface switcher (helpful on multi-NIC laptops / WiFi hotspots) */}
            {originChoices.length > 1 && (
              <div className="mt-3 w-full">
                <div className="text-[10px] uppercase tracking-wider text-slate-400 mb-1.5 px-0.5">
                  切换扫码网卡（优先选择 WiFi / 热点）
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {originChoices.map((choice) => {
                    const active = choice.origin === activeOrigin;
                    return (
                      <button
                        key={choice.origin}
                        onClick={() => setSelectedOrigin(choice.origin)}
                        className={`rounded-lg px-2.5 py-1 text-[11px] font-medium border transition ${
                          active
                            ? 'bg-orange-500/20 border-orange-400/60 text-orange-200'
                            : 'bg-slate-900/70 border-white/8 text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        {choice.label} · <span className="font-mono">{choice.sub}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Direct URL text */}
            <div className="mt-2.5 w-full truncate rounded-lg bg-slate-950/70 px-2.5 py-1.5 text-[11px] font-mono text-slate-400 border border-white/6 text-center">
              {pairingUrl || '正在建立 WebSocket 信令连接…'}
            </div>
          </div>

          {/* Right: 10s Onboarding Steps, Live Status & Start CTA */}
          <div className="md:col-span-7 flex flex-col justify-between gap-4">
            <div className="space-y-3">
              {/* HTTPS status badge */}
              {pairingIsHttps ? (
                <div className="flex items-start gap-2.5 rounded-xl bg-emerald-500/10 border border-emerald-400/25 px-3.5 py-2 text-xs text-emerald-200">
                  <ShieldCheck className="h-4 w-4 text-emerald-400 shrink-0 mt-0.5" />
                  <span>
                    <strong className="font-semibold">
                      {metrics.staticMode
                        ? 'HTTPS + WebRTC P2P 在线模式'
                        : 'HTTPS 安全连接已就绪'}
                    </strong>{' '}
                    — iOS 13+ Safari 与 Android Chrome 可直接请求陀螺仪权限。
                    {metrics.staticMode
                      ? '推荐手机与电脑连入同一 WiFi / 热点以获得最低 P2P 延迟。'
                      : ''}
                  </span>
                </div>
              ) : (
                <div className="flex items-start gap-2.5 rounded-xl bg-amber-500/10 border border-amber-400/30 px-3.5 py-2 text-xs text-amber-200">
                  <ShieldAlert className="h-4 w-4 text-amber-400 shrink-0 mt-0.5" />
                  <div>
                    <strong className="font-semibold">当前为 HTTP 局域网模式</strong>：iOS/Android 浏览器会禁用非 HTTPS 页面的陀螺仪（自动降级为触控方向盘）。真机体感请运行{' '}
                    <code className="rounded bg-black/40 px-1.5 py-0.5 font-mono text-[11px] text-amber-100">
                      npm run start:https
                    </code>
                    。
                  </div>
                </div>
              )}

              {/* 3-Step 10-second pairing stepper */}
              <div className="grid grid-cols-3 gap-2.5">
                {[
                  {
                    num: '01',
                    title: '同网连接',
                    desc: '连入同一 WiFi 热点或扫码直连',
                    done: stepDone1,
                  },
                  {
                    num: '02',
                    title: '手机扫码',
                    desc: '打开方向盘并自动加入房间',
                    done: stepDone2,
                  },
                  {
                    num: '03',
                    title: '授权归零',
                    desc: '横屏握持点击「归零校准」',
                    done: stepDone3,
                  },
                ].map((s) => (
                  <div
                    key={s.num}
                    className={`rounded-2xl border p-3 transition ${
                      s.done
                        ? 'bg-emerald-500/10 border-emerald-400/35'
                        : 'bg-slate-900/65 border-white/8'
                    }`}
                  >
                    <div className="flex items-center justify-between mb-1">
                      <span
                        className={`text-[11px] font-mono font-bold ${
                          s.done ? 'text-emerald-400' : 'text-orange-400'
                        }`}
                      >
                        STEP {s.num}
                      </span>
                      {s.done && <Check className="h-3.5 w-3.5 text-emerald-400" />}
                    </div>
                    <div className="text-xs font-bold text-white">{s.title}</div>
                    <div className="text-[11px] text-slate-400 mt-0.5 leading-snug">{s.desc}</div>
                  </div>
                ))}
              </div>

              {/* Live connection & pre-race steering check card */}
              <div className="rounded-2xl bg-slate-900/80 border border-white/10 p-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2.5">
                    <span
                      className={`h-2.5 w-2.5 rounded-full ${
                        isPaired
                          ? 'bg-emerald-400 shadow-[0_0_10px_#34d399]'
                          : 'bg-amber-400 animate-pulse'
                      }`}
                    />
                    <span className="text-sm font-bold text-white">
                      {isPaired
                        ? `已连接：${metrics.peerLabel || '移动方向盘'}`
                        : metrics.staticMode
                          ? metrics.signalingReady
                            ? 'WebRTC P2P 就绪 · 等待手机扫码…'
                            : '正在连接 WebRTC 信令…'
                          : metrics.status === 'reconnecting'
                            ? '信令重连中…'
                            : '等待手机扫码连接…'}
                    </span>
                  </div>
                  {isPaired && (
                    <div className="flex items-center gap-2 text-xs font-mono">
                      <span className="inline-flex items-center gap-1 rounded-md bg-white/8 px-2 py-0.5 text-[11px] text-sky-300">
                        <Zap className="h-3 w-3" />
                        {metrics.transport === 'webrtc-udp'
                          ? 'WebRTC UDP'
                          : metrics.transport === 'local-sim'
                            ? '本机模拟'
                            : 'WebSocket'}
                      </span>
                      <span className={`font-bold ${getLatencyColorClass(metrics.rttMs)}`}>
                        {metrics.rttMs !== null ? `${metrics.rttMs} ms` : '-- ms'}
                      </span>
                    </div>
                  )}
                </div>

                {isPaired ? (
                  <div className="mt-3 space-y-2.5">
                    <div className="flex items-center justify-between text-[11px] text-slate-400">
                      <span>
                        传感器：
                        <strong className="text-slate-200 font-medium">
                          {formatSensorLabel(metrics.peerMeta?.sensorSource ?? 'none')}
                        </strong>
                      </span>
                      <span className="font-mono">
                        {metrics.packetsPerSec} Hz · {metrics.avgPacketBytes || 0} B/帧
                      </span>
                    </div>

                    {/* Live miniature steering verification bar */}
                    <div>
                      <div className="flex justify-between text-[10px] font-mono text-slate-400 mb-1">
                        <span>← 左转</span>
                        <span>实时转向检测 ({liveSteer >= 0 ? '+' : ''}{liveSteer.toFixed(2)})</span>
                        <span>右转 →</span>
                      </div>
                      <div className="relative h-2.5 rounded-full bg-slate-950 border border-white/10 overflow-hidden">
                        <div className="absolute left-1/2 top-0 bottom-0 w-px bg-white/30" />
                        <div
                          className="absolute top-0 bottom-0 bg-gradient-to-r from-orange-500 to-amber-400 rounded-full transition-[left,width] duration-75"
                          style={{
                            left: liveSteer >= 0 ? '50%' : `${50 + liveSteer * 50}%`,
                            width: `${Math.abs(liveSteer) * 50}%`,
                          }}
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2 text-[10px] font-mono">
                      <div className="flex items-center gap-2">
                        <span className="text-rose-400 w-8">刹车</span>
                        <div className="flex-1 h-1.5 rounded-full bg-slate-950 overflow-hidden">
                          <div
                            className="h-full bg-rose-500"
                            style={{ width: `${Math.round(liveBrake * 100)}%` }}
                          />
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-emerald-400 w-8">油门</span>
                        <div className="flex-1 h-1.5 rounded-full bg-slate-950 overflow-hidden">
                          <div
                            className="h-full bg-emerald-400"
                            style={{ width: `${Math.round(liveThrottle * 100)}%` }}
                          />
                        </div>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="mt-3 space-y-2">
                    {metrics.errorMessage && (
                      <div className="rounded-lg bg-amber-500/12 border border-amber-400/30 px-2.5 py-1.5 text-[11px] text-amber-200">
                        {metrics.errorMessage}
                      </div>
                    )}
                    <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2.5 text-xs text-slate-400">
                      <span>手边没有手机？可在本机弹出一个横屏模拟控制端，完整测试双端配对与协议回传。</span>
                      <button
                        onClick={handleOpenSimulator}
                        className="shrink-0 inline-flex items-center gap-1.5 rounded-xl bg-sky-500/18 hover:bg-sky-500/28 border border-sky-400/35 px-3 py-2 text-xs font-semibold text-sky-200 transition cursor-pointer"
                      >
                        <Smartphone className="h-3.5 w-3.5" />
                        <span>打开模拟手机端</span>
                        <ExternalLink className="h-3 w-3 opacity-75" />
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Bottom Action Buttons */}
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 pt-1">
              <button
                onClick={onStartRace}
                className={`flex-1 inline-flex items-center justify-center gap-2 rounded-2xl px-5 py-3.5 text-sm font-extrabold tracking-wide shadow-lg transition cursor-pointer ${
                  isPaired
                    ? 'bg-gradient-to-r from-orange-500 to-amber-500 text-slate-950 hover:brightness-110 shadow-orange-500/30'
                    : 'bg-orange-500 hover:bg-orange-400 text-slate-950 shadow-orange-500/20'
                }`}
              >
                <Play className="h-4 w-4 fill-current" />
                <span>
                  {aiCount > 0
                    ? `开始 ${aiCount + 1} 车竞速赛 (3-2-1)`
                    : isPaired
                      ? '开始 3 圈计时赛 (3-2-1)'
                      : '发车倒计时 (支持随时扫码接入)'}
                </span>
              </button>

              <button
                onClick={onStartKeyboard}
                className="inline-flex items-center justify-center gap-2 rounded-2xl bg-white/8 hover:bg-white/14 border border-white/12 px-4 py-3.5 text-xs font-semibold text-slate-200 transition cursor-pointer"
                title="WASD / 方向键驾驶，C 切换视角，R 复位"
              >
                <Keyboard className="h-4 w-4 text-slate-300" />
                <span>键盘直接试驾</span>
              </button>
            </div>
          </div>
        </div>

        {/* Bottom embedded 4-Track Map & AI Opponent Selector */}
        <div className="pt-4 border-t border-white/10">
          <TrackSelector
            selectedTrackId={selectedTrackId}
            aiCount={aiCount}
            compact
            onSelectTrack={onSelectTrack}
            onChangeAiCount={onChangeAiCount}
          />
        </div>
        </div>
      </div>
    </div>
  );
};

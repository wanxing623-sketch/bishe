import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import {
  Check,
  Columns2,
  Copy,
  ExternalLink,
  Flag,
  Keyboard,
  RefreshCw,
  Rows2,
  Smartphone,
  Users,
  Wifi,
  X,
} from 'lucide-react';
import type { SplitLayout } from '../game/raceScene';
import type { LinkMetrics } from '../net/linkClient';
import { getLatencyColorClass } from '../utils/format';

interface PlayerSlotCardData {
  slot: 1 | 2;
  title: string;
  screenHint: string;
  accent: 'orange' | 'cyan';
  metrics: LinkMetrics;
  controllerUrl: string;
  simUrl: string;
  liveSteer: number;
  liveThrottle: number;
  liveBrake: number;
  onRegenerateRoom: () => void;
}

interface DualPairingModalProps {
  trackName: string;
  splitLayout: SplitLayout;
  staticP2p: boolean;
  p1: Omit<PlayerSlotCardData, 'slot' | 'title' | 'screenHint' | 'accent'>;
  p2: Omit<PlayerSlotCardData, 'slot' | 'title' | 'screenHint' | 'accent'>;
  onChangeSplitLayout: (layout: SplitLayout) => void;
  onStartRace: () => void;
  onStartKeyboard: () => void;
  onClose: () => void;
}

const SlotQrCard: React.FC<PlayerSlotCardData> = ({
  slot,
  title,
  screenHint,
  accent,
  metrics,
  controllerUrl,
  simUrl,
  liveSteer,
  liveThrottle,
  liveBrake,
  onRegenerateRoom,
}) => {
  const [qrUrl, setQrUrl] = useState('');
  const [copied, setCopied] = useState(false);
  const isPaired = metrics.status === 'paired';
  const isOrange = accent === 'orange';

  useEffect(() => {
    let cancelled = false;
    if (!controllerUrl) {
      setQrUrl('');
      return;
    }
    QRCode.toDataURL(controllerUrl, {
      width: 300,
      margin: 1,
      color: { dark: '#0f172a', light: '#ffffff' },
    })
      .then((u) => {
        if (!cancelled) setQrUrl(u);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [controllerUrl]);

  const handleCopy = () => {
    if (!controllerUrl) return;
    navigator.clipboard?.writeText(controllerUrl).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    });
  };

  const handleOpenSim = () => {
    if (!simUrl) return;
    window.open(
      simUrl,
      `apex_sim_p${slot}`,
      `width=860,height=440,left=${slot === 1 ? 40 : 140},top=${slot === 1 ? 60 : 180}`
    );
  };

  return (
    <div
      className={`rounded-2xl border p-4 space-y-3 ${
        isOrange
          ? 'bg-orange-950/20 border-orange-400/40'
          : 'bg-cyan-950/20 border-cyan-400/40'
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span
            className={`inline-flex h-7 w-7 items-center justify-center rounded-xl text-xs font-black text-slate-950 ${
              isOrange ? 'bg-orange-400' : 'bg-cyan-400'
            }`}
          >
            P{slot}
          </span>
          <div>
            <div className="text-sm font-black text-white leading-tight">{title}</div>
            <div className="text-[10px] text-slate-400">{screenHint}</div>
          </div>
        </div>

        <span
          className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-bold border ${
            isPaired
              ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-300'
              : 'bg-slate-900/80 border-white/12 text-slate-300'
          }`}
        >
          <span
            className={`h-1.5 w-1.5 rounded-full ${
              isPaired ? 'bg-emerald-400 animate-pulse' : 'bg-amber-400'
            }`}
          />
          {isPaired ? '已配对' : '等待扫码'}
        </span>
      </div>

      <div className="flex items-center gap-3.5">
        <div className="shrink-0 rounded-2xl bg-white p-2 shadow-lg">
          {qrUrl ? (
            <img src={qrUrl} alt={`P${slot} 扫码二维码`} className="h-32 w-32 sm:h-36 sm:w-36 block rounded-lg" />
          ) : (
            <div className="h-32 w-32 sm:h-36 sm:w-36 flex items-center justify-center text-xs text-slate-500">
              生成房间中…
            </div>
          )}
        </div>

        <div className="min-w-0 flex-1 space-y-2">
          <div>
            <div className="text-[10px] text-slate-400">独立配对房间码</div>
            <div className="flex items-center gap-1.5 mt-0.5">
              <span
                className={`text-2xl sm:text-3xl font-black font-mono tracking-[0.2em] leading-none ${
                  isOrange ? 'text-orange-400' : 'text-cyan-400'
                }`}
              >
                {metrics.room || '----'}
              </span>
              <button
                type="button"
                onClick={onRegenerateRoom}
                title="更换房间码"
                className="rounded-lg p-1 text-slate-400 hover:bg-white/10 hover:text-white cursor-pointer"
              >
                <RefreshCw className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          <div className="text-[11px] text-slate-300 truncate">
            {isPaired ? (
              <span className="inline-flex items-center gap-1.5">
                <Smartphone className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                <span className="truncate">{metrics.peerLabel || `玩家 ${slot} 手机`}</span>
                {metrics.rttMs !== null && (
                  <span className={`font-mono text-[10px] ${getLatencyColorClass(metrics.rttMs)}`}>
                    {metrics.rttMs}ms
                  </span>
                )}
              </span>
            ) : (
              <span className="text-slate-400 text-[10px]">
                请第 {slot} 位玩家用手机扫码，或打开控制端输入此 4 位码
              </span>
            )}
          </div>

          {/* Live test signal bar */}
          <div className="space-y-1 pt-0.5">
            <div className="relative h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
              <span className="absolute left-1/2 top-0 bottom-0 w-px bg-white/30" />
              <span
                className={`absolute top-0 bottom-0 rounded-full ${
                  isOrange ? 'bg-orange-400' : 'bg-cyan-400'
                }`}
                style={{
                  left: liveSteer >= 0 ? '50%' : `${50 + liveSteer * 50}%`,
                  width: `${Math.abs(liveSteer) * 50}%`,
                }}
              />
            </div>
            <div className="flex items-center gap-2 text-[9px] font-mono text-slate-400">
              <span>GAS {Math.round(liveThrottle * 100)}%</span>
              <span>BRK {Math.round(liveBrake * 100)}%</span>
              <span className="ml-auto">
                {slot === 1 ? '键盘 WASD' : '键盘 ↑↓←→'}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap gap-1.5 pt-0.5">
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-1 rounded-lg bg-white/10 hover:bg-white/18 px-2 py-1 text-[10px] font-bold text-slate-200 cursor-pointer"
            >
              {copied ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
              {copied ? '已复制' : '复制链接'}
            </button>
            <button
              type="button"
              onClick={handleOpenSim}
              className="inline-flex items-center gap-1 rounded-lg bg-white/10 hover:bg-white/18 px-2 py-1 text-[10px] font-bold text-slate-200 cursor-pointer"
              title="在本机弹出模拟控制端窗口测试"
            >
              <ExternalLink className="h-3 w-3" />
              模拟 P{slot}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export const DualPairingModal: React.FC<DualPairingModalProps> = ({
  trackName,
  splitLayout,
  staticP2p,
  p1,
  p2,
  onChangeSplitLayout,
  onStartRace,
  onStartKeyboard,
  onClose,
}) => {
  const pairedCount =
    (p1.metrics.status === 'paired' ? 1 : 0) + (p2.metrics.status === 'paired' ? 1 : 0);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-slate-950/76 backdrop-blur-md overflow-y-auto">
      <div className="w-full max-w-4xl rounded-3xl bg-[#0c121c]/98 border border-white/16 shadow-2xl overflow-hidden text-slate-100 my-auto">
        <div className="h-1.5 bg-gradient-to-r from-orange-500 via-white/80 to-cyan-400" />

        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 border-b border-white/10">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-gradient-to-br from-orange-500 to-cyan-400 text-slate-950 shadow-lg">
              <Users className="h-5 w-5 stroke-[2.4]" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base sm:text-lg font-black text-white">
                  双人分屏竞赛 · 双手机独立扫码配对
                </h2>
                <span className="rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-bold text-emerald-300">
                  已连接 {pairedCount}/2 台手机
                </span>
              </div>
              <p className="text-[11px] text-slate-400 flex items-center gap-1.5">
                <Wifi className="h-3 w-3 text-emerald-400" />
                <span>
                  {staticP2p ? 'WebRTC P2P 双通道直连' : '局域网低延迟双通道'} · 两位玩家各自控制独立车辆与震动反馈
                </span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {/* Split layout toggle */}
            <div className="inline-flex items-center gap-0.5 rounded-xl bg-slate-900 border border-white/12 p-0.5">
              <button
                type="button"
                onClick={() => onChangeSplitLayout('side')}
                className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-bold cursor-pointer transition ${
                  splitLayout === 'side' ? 'bg-white text-slate-950' : 'text-slate-400 hover:text-white'
                }`}
              >
                <Columns2 className="h-3.5 w-3.5" />
                左右分屏
              </button>
              <button
                type="button"
                onClick={() => onChangeSplitLayout('stack')}
                className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-bold cursor-pointer transition ${
                  splitLayout === 'stack' ? 'bg-white text-slate-950' : 'text-slate-400 hover:text-white'
                }`}
              >
                <Rows2 className="h-3.5 w-3.5" />
                上下分屏
              </button>
            </div>

            <button
              type="button"
              onClick={onClose}
              className="rounded-xl p-2 text-slate-400 hover:bg-white/10 hover:text-white cursor-pointer"
              aria-label="关闭双人配对窗口"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        <div className="p-5 space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <SlotQrCard
              slot={1}
              title="玩家 1 · 烈焰橙 GT"
              screenHint={splitLayout === 'side' ? '控制左侧屏幕 · 视角 C · 复位 R' : '控制上方屏幕 · 视角 C · 复位 R'}
              accent="orange"
              {...p1}
            />
            <SlotQrCard
              slot={2}
              title="玩家 2 · 极光青 GT"
              screenHint={splitLayout === 'side' ? '控制右侧屏幕 · 视角 V · 复位 Backspace' : '控制下方屏幕 · 视角 V · 复位 Backspace'}
              accent="cyan"
              {...p2}
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2 border-t border-white/10">
            <div className="text-[11px] text-slate-400">
              💡 支持 <strong className="text-slate-200">两台手机同时体感</strong>，也支持{' '}
              <strong className="text-slate-200">1 手机 + 1 键盘</strong> 或{' '}
              <strong className="text-slate-200">同机双人键盘（WASD vs 方向键）</strong>
            </div>

            <div className="flex items-center gap-2 ml-auto">
              <button
                type="button"
                onClick={onStartKeyboard}
                className="inline-flex items-center gap-1.5 rounded-xl bg-white/10 hover:bg-white/18 border border-white/14 px-3.5 py-2.5 text-xs font-bold text-slate-100 cursor-pointer"
              >
                <Keyboard className="h-3.5 w-3.5" />
                自由试驾
              </button>
              <button
                type="button"
                onClick={onStartRace}
                className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-orange-500 via-amber-400 to-cyan-400 hover:brightness-105 px-5 py-2.5 text-xs font-black text-slate-950 shadow-lg cursor-pointer"
              >
                <Flag className="h-3.5 w-3.5" />
                <span>在「{trackName}」双人发车</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export function formatLapTime(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || !Number.isFinite(ms) || ms < 0) {
    return '--:--.---';
  }
  const totalMs = Math.round(ms);
  const minutes = Math.floor(totalMs / 60000);
  const seconds = Math.floor((totalMs % 60000) / 1000);
  const millis = totalMs % 1000;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}.${String(
    millis
  ).padStart(3, '0')}`;
}

export function detectDeviceLabel(): string {
  const ua = navigator.userAgent || '';
  if (/iPhone/i.test(ua)) return 'iPhone 方向盘';
  if (/iPad/i.test(ua)) return 'iPad 方向盘';
  if (/HarmonyOS/i.test(ua)) return 'HarmonyOS 方向盘';
  if (/Android/i.test(ua)) {
    const match = ua.match(/Android [^;]+;\s*([^)]+)\)/i);
    if (match?.[1]) {
      const model = match[1].replace(/Build\/.*$/i, '').trim().slice(0, 18);
      if (model) return `${model}`;
    }
    return 'Android 方向盘';
  }
  if (/Mac/i.test(ua)) return 'Mac 模拟方向盘';
  if (/Windows/i.test(ua)) return 'PC 模拟方向盘';
  return '移动方向盘';
}

export function getLatencyColorClass(rttMs: number | null): string {
  if (rttMs === null) return 'text-slate-400';
  if (rttMs <= 35) return 'text-emerald-400';
  if (rttMs <= 80) return 'text-amber-400';
  return 'text-rose-400';
}

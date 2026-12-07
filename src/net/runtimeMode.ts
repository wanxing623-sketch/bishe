/**
 * Detects whether the frontend is deployed as a pure static site (e.g. GitHub Pages)
 * without an embedded Node.js WebSocket backend.
 *
 * In static P2P mode:
 *  - Cross-device phone <-> PC pairing uses PeerJS WebRTC DataChannel (UDP-like).
 *  - Same-browser simulator popup (?sim=1) uses zero-latency BroadcastChannel.
 *  - Pairing URLs use `?mode=controller&room=XXXX` so static hosts always serve 200 OK.
 */
export function isStaticP2pMode(): boolean {
  if (typeof window === 'undefined') return false;
  const params = new URLSearchParams(window.location.search);
  const override = params.get('transport');
  if (override === 'ws') return false;
  if (override === 'p2p') return true;
  if (import.meta.env.VITE_STATIC_P2P === '1' || import.meta.env.VITE_STATIC_P2P === 'true') {
    return true;
  }
  return window.location.hostname.endsWith('.github.io');
}

/**
 * Returns the canonical base URL ending with `/` for the current deployment
 * (e.g. `https://wanxing623-sketch.github.io/bishe/` or `http://localhost:3000/`).
 */
export function getAppBaseUrl(): string {
  const base = import.meta.env.BASE_URL || '/';
  const normalized = base.startsWith('/') ? base : `/${base}`;
  const withTrailing = normalized.endsWith('/') ? normalized : `${normalized}/`;
  return `${window.location.origin}${withTrailing}`;
}

export function buildControllerUrl(
  originOrBase: string,
  room: string,
  sim = false,
  playerSlot?: 1 | 2
): string {
  const simSuffix = sim ? '&sim=1' : '';
  const slotSuffix = playerSlot ? `&player=${playerSlot}` : '';
  if (isStaticP2pMode()) {
    const cleanBase = originOrBase.endsWith('/') ? originOrBase : `${originOrBase}/`;
    return `${cleanBase}?mode=controller&room=${encodeURIComponent(room)}${slotSuffix}${simSuffix}`;
  }
  const cleanOrigin = originOrBase.replace(/\/+$/, '');
  return `${cleanOrigin}/controller?room=${encodeURIComponent(room)}${slotSuffix}${simSuffix}`;
}

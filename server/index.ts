import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import QRCode from 'qrcode';
import { WebSocketServer, type WebSocket } from 'ws';
import type { ServerInfoResponse } from '../shared/protocol.js';
import { ensureSelfSignedCert, getLanInterfaces } from './network.js';
import { RoomManager } from './roomManager.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// Works both from `server/index.ts` (tsx) and `dist/server/server/index.js` (compiled)
const ROOT_DIR = fs.existsSync(path.resolve(__dirname, '../package.json'))
  ? path.resolve(__dirname, '..')
  : path.resolve(__dirname, '../../..');

const args = new Set(process.argv.slice(2));
const isDev = args.has('--dev');
const useHttps = args.has('--https') || process.env.HTTPS === '1' || process.env.HTTPS === 'true';
const HOST = process.env.HOST || '0.0.0.0';
const PORT = Number(process.env.PORT) || 3000;
const PROTOCOL: 'http' | 'https' = useHttps ? 'https' : 'http';

async function bootstrap() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', true);

  const roomManager = new RoomManager();

  // Periodic garbage collection for abandoned rooms
  const gcTimer = setInterval(() => {
    roomManager.pruneIdleRooms();
  }, 30_000);
  gcTimer.unref();

  // API: health check
  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      protocol: PROTOCOL,
      activeRooms: roomManager.activeRoomCount,
      uptimeSec: Math.round(process.uptime()),
    });
  });

  // API: LAN network interfaces for QR pairing
  app.get('/api/server-info', (_req, res) => {
    const payload: ServerInfoResponse = {
      protocol: PROTOCOL,
      port: PORT,
      httpsEnabled: useHttps,
      interfaces: getLanInterfaces(PROTOCOL, PORT),
      activeRooms: roomManager.activeRoomCount,
      version: '0.1.0',
    };
    res.json(payload);
  });

  // API: Offline SVG QR code generation (zero third-party CDN calls)
  app.get('/api/qr', async (req, res) => {
    const rawUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
    if (!rawUrl || rawUrl.length > 512) {
      res.status(400).json({ error: 'Invalid url parameter' });
      return;
    }
    try {
      const parsed = new URL(rawUrl);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        res.status(400).json({ error: 'Only http/https URLs supported' });
        return;
      }
    } catch {
      res.status(400).json({ error: 'Malformed URL' });
      return;
    }

    try {
      const svg = await QRCode.toString(rawUrl, {
        type: 'svg',
        errorCorrectionLevel: 'M',
        margin: 1,
        color: {
          dark: '#0f172a',
          light: '#ffffff',
        },
      });
      res.setHeader('Content-Type', 'image/svg+xml; charset=utf-8');
      res.setHeader('Cache-Control', 'public, max-age=300');
      res.send(svg);
    } catch {
      res.status(500).json({ error: 'Failed to render QR code' });
    }
  });

  // API: Room quick lookup (for friendly manual room code validation)
  app.get('/api/rooms/:code', (req, res) => {
    const snap = roomManager.getRoomSnapshot(req.params.code);
    if (!snap) {
      res.status(404).json({ exists: false });
      return;
    }
    res.json({ exists: true, ...snap });
  });

  // Attach Vite middleware in dev mode, or serve built SPA bundle in prod mode
  if (isDev) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      root: ROOT_DIR,
      server: {
        middlewareMode: true,
        allowedHosts: true,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const clientDir = path.join(ROOT_DIR, 'dist/client');
    if (!fs.existsSync(clientDir)) {
      console.error('[APEX LINK] Missing dist/client. Run `npm run build` first.');
      process.exit(1);
    }
    app.use(
      '/assets',
      express.static(path.join(clientDir, 'assets'), {
        maxAge: '7d',
        immutable: true,
      })
    );
    app.use(
      express.static(clientDir, {
        maxAge: '1h',
        index: false,
      })
    );
    app.get('*', (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(path.join(clientDir, 'index.html'));
    });
  }

  // Create HTTP or self-signed HTTPS server
  let server: http.Server | https.Server;
  if (useHttps) {
    const lanIps = getLanInterfaces('https', PORT).map((i) => i.address);
    const certBundle = ensureSelfSignedCert(ROOT_DIR, lanIps);
    server = https.createServer({ key: certBundle.key, cert: certBundle.cert }, app);
    console.log(
      `[APEX LINK] TLS enabled (${certBundle.generated ? 'generated fresh' : 'cached'} self-signed cert in ${certBundle.certDir})`
    );
  } else {
    server = http.createServer(app);
  }

  // Raw WebSocket server with compression disabled for lowest frame latency
  const wss = new WebSocketServer({
    noServer: true,
    perMessageDeflate: false,
    maxPayload: 64 * 1024,
  });

  // Enable TCP_NODELAY on every socket to prevent Nagle's algorithm batching 60Hz packets
  server.on('connection', (sock) => {
    sock.setNoDelay(true);
  });

  server.on('upgrade', (req, socket, head) => {
    const reqUrl = req.url || '';
    if (reqUrl === '/ws' || reqUrl.startsWith('/ws?')) {
      if ('setNoDelay' in socket && typeof socket.setNoDelay === 'function') {
        socket.setNoDelay(true);
      }
      wss.handleUpgrade(req, socket, head, (ws) => {
        wss.emit('connection', ws, req);
      });
    } else if (!isDev) {
      socket.destroy();
    }
  });

  // Keepalive ping to detect half-open mobile WiFi drops quickly
  const aliveMap = new WeakMap<WebSocket, boolean>();
  wss.on('connection', (ws) => {
    aliveMap.set(ws, true);
    ws.on('pong', () => aliveMap.set(ws, true));

    ws.on('message', (data, isBinary) => {
      if (isBinary) return;
      const text = typeof data === 'string' ? data : data.toString('utf8');
      roomManager.handleMessage(ws, text);
    });

    ws.on('close', () => {
      roomManager.handleDisconnect(ws);
    });

    ws.on('error', () => {
      roomManager.handleDisconnect(ws);
    });
  });

  const heartbeat = setInterval(() => {
    for (const ws of wss.clients) {
      if (aliveMap.get(ws) === false) {
        roomManager.handleDisconnect(ws);
        ws.terminate();
        continue;
      }
      aliveMap.set(ws, false);
      try {
        ws.ping();
      } catch {
        ws.terminate();
      }
    }
  }, 10_000);
  heartbeat.unref();

  server.listen(PORT, HOST, () => {
    const interfaces = getLanInterfaces(PROTOCOL, PORT);
    console.log('');
    console.log('=======================================================');
    console.log(`  APEX LINK · 双端体感赛车 (${isDev ? 'DEV' : 'PROD'} / ${PROTOCOL.toUpperCase()})`);
    console.log('=======================================================');
    console.log(`  本机显示端 : ${PROTOCOL}://localhost:${PORT}`);
    for (const iface of interfaces) {
      const tag = iface.recommended ? ' [推荐扫码]' : '';
      console.log(`  局域网地址 : ${iface.url} (${iface.name} · ${iface.kind})${tag}`);
    }
    console.log(`  WebSocket  : ${useHttps ? 'wss' : 'ws'}://${HOST}:${PORT}/ws`);
    if (!useHttps) {
      console.log('  提示: 局域网真机 iOS/Android 读陀螺仪需 HTTPS，可用 `npm run start:https` 启动');
    }
    console.log('=======================================================');
    console.log('');
  });

  let shuttingDown = false;
  const shutdown = () => {
    if (shuttingDown) return;
    shuttingDown = true;
    clearInterval(gcTimer);
    clearInterval(heartbeat);
    for (const ws of wss.clients) {
      try {
        ws.close(1001, 'Server shutting down');
        ws.terminate();
      } catch {
        // ignore
      }
    }
    wss.close();
    const forceTimer = setTimeout(() => process.exit(0), 2500);
    forceTimer.unref();
    server.close(() => {
      clearTimeout(forceTimer);
      process.exit(0);
    });
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

bootstrap().catch((err) => {
  console.error('[APEX LINK] Fatal startup error:', err);
  process.exit(1);
});

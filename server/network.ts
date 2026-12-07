import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import selfsigned from 'selfsigned';
import type { ServerNetworkInterface } from '../shared/protocol.js';

function classifyInterface(
  name: string,
  address: string
): { kind: 'hotspot' | 'lan' | 'other'; score: number } {
  const lower = name.toLowerCase();

  // Deprioritize virtual adapters (docker, wsl, vmware, loopback, tailscale/cgnat)
  if (
    lower.includes('docker') ||
    lower.includes('veth') ||
    lower.includes('br-') ||
    lower.includes('virbr') ||
    lower.includes('vmnet') ||
    lower.includes('vbox') ||
    lower.includes('wsl') ||
    lower.includes('utun') ||
    lower.includes('tun')
  ) {
    return { kind: 'other', score: 10 };
  }

  // Common mobile hotspot ranges: iOS (172.20.10.x), Windows Mobile Hotspot (192.168.137.x), Android (192.168.43.x)
  if (
    address.startsWith('172.20.10.') ||
    address.startsWith('192.168.137.') ||
    address.startsWith('192.168.43.') ||
    lower.includes('ap') ||
    lower.includes('bridge')
  ) {
    return { kind: 'hotspot', score: 100 };
  }

  const isWifiName =
    lower.startsWith('en0') ||
    lower.includes('wlan') ||
    lower.includes('wi-fi') ||
    lower.includes('wifi') ||
    lower.startsWith('wl');

  if (address.startsWith('192.168.')) {
    return { kind: 'lan', score: isWifiName ? 90 : 80 };
  }
  if (address.startsWith('10.')) {
    return { kind: 'lan', score: isWifiName ? 78 : 65 };
  }
  if (/^172\.(1[6-9]|2\d|3[0-1])\./.test(address)) {
    return { kind: 'lan', score: isWifiName ? 72 : 55 };
  }
  return { kind: 'other', score: 25 };
}

export function getLanInterfaces(
  protocol: 'http' | 'https',
  port: number
): ServerNetworkInterface[] {
  const nets = os.networkInterfaces();
  const candidates: Array<ServerNetworkInterface & { score: number }> = [];

  for (const [name, entries] of Object.entries(nets)) {
    if (!entries) continue;
    for (const info of entries) {
      if (info.family !== 'IPv4' || info.internal) continue;
      if (info.address.startsWith('169.254.')) continue; // link-local APIPA
      const { kind, score } = classifyInterface(name, info.address);
      candidates.push({
        name,
        address: info.address,
        url: `${protocol}://${info.address}:${port}`,
        recommended: false,
        kind,
        score,
      });
    }
  }

  candidates.sort((a, b) => b.score - a.score || a.address.localeCompare(b.address));
  if (candidates.length > 0) {
    candidates[0].recommended = true;
  }

  return candidates.map(({ score: _score, ...rest }) => rest);
}

export interface TlsCertBundle {
  key: string;
  cert: string;
  certDir: string;
  generated: boolean;
}

/**
 * Loads or generates a self-signed TLS certificate cached in `.certs/`
 * including SAN entries for localhost + all current LAN IPv4 addresses.
 * This allows iOS 13+ Safari and Android Chrome to unlock DeviceOrientation/DeviceMotion
 * sensors when running over a local WiFi hotspot.
 */
export function ensureSelfSignedCert(baseDir: string, lanIps: string[]): TlsCertBundle {
  const certDir = path.resolve(baseDir, '.certs');
  const keyPath = path.join(certDir, 'localhost-lan.key.pem');
  const certPath = path.join(certDir, 'localhost-lan.cert.pem');
  const metaPath = path.join(certDir, 'sans.json');

  const sortedIps = Array.from(new Set(['127.0.0.1', ...lanIps])).sort();

  if (fs.existsSync(keyPath) && fs.existsSync(certPath) && fs.existsSync(metaPath)) {
    try {
      const savedIps = JSON.parse(fs.readFileSync(metaPath, 'utf8')) as string[];
      if (
        Array.isArray(savedIps) &&
        savedIps.length === sortedIps.length &&
        savedIps.every((ip, idx) => ip === sortedIps[idx])
      ) {
        return {
          key: fs.readFileSync(keyPath, 'utf8'),
          cert: fs.readFileSync(certPath, 'utf8'),
          certDir,
          generated: false,
        };
      }
    } catch {
      // Regenerate below
    }
  }

  fs.mkdirSync(certDir, { recursive: true });

  const altNames = [
    { type: 2, value: 'localhost' },
    ...sortedIps.map((ip) => ({ type: 7, ip })),
  ];

  const pems = selfsigned.generate(
    [{ name: 'commonName', value: 'APEX LINK Local Racing Server' }],
    {
      keySize: 2048,
      days: 365,
      algorithm: 'sha256',
      extensions: [
        { name: 'basicConstraints', cA: false },
        {
          name: 'keyUsage',
          keyCertSign: false,
          digitalSignature: true,
          keyEncipherment: true,
        },
        {
          name: 'extKeyUsage',
          serverAuth: true,
        },
        {
          name: 'subjectAltName',
          altNames,
        },
      ],
    }
  );

  fs.writeFileSync(keyPath, pems.private, 'utf8');
  fs.writeFileSync(certPath, pems.cert, 'utf8');
  fs.writeFileSync(metaPath, JSON.stringify(sortedIps, null, 2), 'utf8');

  return {
    key: pems.private,
    cert: pems.cert,
    certDir,
    generated: true,
  };
}

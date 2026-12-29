import { invoke, isTauri } from '@tauri-apps/api/core';
import type { DeviceIdentity } from './types';

const INSTALL_KEY = 'alpha0.device.install.v1';
const cache = { promise: null as Promise<DeviceIdentity> | null };

interface NativeIdentity {
  machineId?: string | null;
  hostname?: string | null;
  macAddresses?: string[];
  os?: string;
  arch?: string;
}

/**
 * The device id is a hash of a locally generated install id plus whatever
 * hardware hints the OS will share. A MAC address is one input, never the
 * whole key: Wi-Fi, docks, VPNs and virtual adapters all change it, and iOS and
 * Android do not expose it at all. The raw hints never leave the machine — the
 * license service only sees the hash, a friendly name and the platform.
 */
export function getDeviceIdentity(): Promise<DeviceIdentity> {
  cache.promise ??= detectDevice();
  return cache.promise;
}

async function detectDevice(): Promise<DeviceIdentity> {
  const installId = installIdForThisDevice();
  const native = await nativeIdentity();
  const platform = detectPlatform();
  const os = native?.os || describeOs();
  const userAgent = typeof navigator === 'undefined' ? '' : navigator.userAgent;
  const macs = (native?.macAddresses ?? []).map((mac) => mac.toLowerCase()).sort();
  const machineId = native?.machineId ?? null;
  const fingerprint = await sha256Hex(
    [installId, platform, os, machineId ?? '', ...macs, native?.arch ?? '', userAgent].join('|')
  );
  return {
    id: fingerprint.slice(0, 32),
    installId,
    name: deviceName(native?.hostname ?? null, platform),
    platform,
    os,
    arch: native?.arch,
    fingerprint: `sha256:${fingerprint}`,
    signals: { machineId, macCount: macs.length, userAgent },
  };
}

function installIdForThisDevice(): string {
  try {
    const existing = localStorage.getItem(INSTALL_KEY);
    if (existing && /^[a-z0-9-]{16,64}$/i.test(existing)) return existing;
    const created = newUuid();
    localStorage.setItem(INSTALL_KEY, created);
    return created;
  } catch {
    // Storage can be unavailable in hardened browsers; the id only needs to be
    // stable for this session in that case.
    return newUuid();
  }
}

function newUuid(): string {
  const cryptoApi = globalThis.crypto;
  if (typeof cryptoApi?.randomUUID === 'function') return cryptoApi.randomUUID();
  const random = new Uint8Array(16);
  if (cryptoApi?.getRandomValues) cryptoApi.getRandomValues(random);
  else for (let index = 0; index < random.length; index += 1) random[index] = Math.floor(Math.random() * 256);
  return [...random].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

async function nativeIdentity(): Promise<NativeIdentity | null> {
  if (!isTauri()) return null;
  try {
    return await invoke<NativeIdentity>('device_identity');
  } catch {
    return null;
  }
}

async function sha256Hex(value: string): Promise<string> {
  const subtle = globalThis.crypto?.subtle;
  if (subtle) {
    try {
      const digest = await subtle.digest('SHA-256', new TextEncoder().encode(value));
      return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
    } catch {
      /* fall through to the small non-crypto digest */
    }
  }
  // Only used where WebCrypto is unavailable (e.g. file:// portable builds).
  // This is a stable identifier, not a security boundary.
  let out = '';
  const text = String(value);
  for (const seed of [0x811c9dc5, 0x01000193, 0x9e3779b9, 0x85ebca6b]) {
    let hash = seed;
    for (let index = 0; index < text.length; index += 1) {
      hash ^= text.charCodeAt(index);
      hash = Math.imul(hash, 0x01000193) >>> 0;
    }
    out += hash.toString(16).padStart(8, '0');
  }
  return out;
}

export function detectPlatform(): DeviceIdentity['platform'] {
  const ua = typeof navigator === 'undefined' ? '' : navigator.userAgent;
  if (/android/i.test(ua)) return 'Android';
  if (/iphone|ipad|ipod/i.test(ua) || (/macintosh/i.test(ua) && (navigator?.maxTouchPoints ?? 0) > 1))
    return 'iOS';
  if (/windows/i.test(ua)) return 'Windows';
  if (/mac os x|macintosh/i.test(ua)) return 'macOS';
  if (/linux|x11|cros/i.test(ua)) return 'Linux';
  return 'Web';
}

function describeOs(): string {
  const ua = typeof navigator === 'undefined' ? '' : navigator.userAgent;
  const match =
    /(Windows NT [\d.]+)|(Android [\d.]+)|(iPhone OS [\d_]+)|(CPU (?:iPhone )?OS [\d_]+)|(Mac OS X [\d_.]+)|(Linux[^;)]*)/.exec(
      ua
    );
  return match?.[0]?.replaceAll('_', '.') ?? detectPlatform();
}

function deviceName(hostname: string | null, platform: DeviceIdentity['platform']): string {
  if (hostname && hostname.trim()) return hostname.trim().slice(0, 64);
  const ua = typeof navigator === 'undefined' ? '' : navigator.userAgent;
  const browser = /Edg\//.test(ua)
    ? 'Edge'
    : /OPR\//.test(ua)
      ? 'Opera'
      : /Firefox\//.test(ua)
        ? 'Firefox'
        : /Chrome\//.test(ua)
          ? 'Chrome'
          : /Safari\//.test(ua)
            ? 'Safari'
            : 'Alpha0';
  return `${browser} on ${platform}`;
}

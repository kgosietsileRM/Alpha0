import type { ActivationResponse, DeviceIdentity, LicenseSummary } from './types';

export class LicenseApiError extends Error {
  readonly code: string;
  readonly status: number;
  readonly details?: unknown;

  constructor(code: string, status: number, message: string, details?: unknown) {
    super(message);
    this.name = 'LicenseApiError';
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

const PRODUCTION_API = 'https://license.alpha0.studio/v1';
const TIMEOUT_MS = 12_000;

export function defaultApiBase(): string {
  const configured = (import.meta.env?.VITE_LICENSE_API as string | undefined)?.trim();
  if (configured) return normaliseApiBase(configured);
  // The Vite dev server proxies /license-api to the reference service so the
  // whole activation flow can be exercised locally.
  if (import.meta.env?.DEV) return '/license-api/v1';
  return PRODUCTION_API;
}

export function normaliseApiBase(value: string): string {
  const trimmed = String(value ?? '').trim().replace(/\/+$/, '');
  if (!trimmed) return PRODUCTION_API;
  if (trimmed.startsWith('/')) return trimmed;
  if (!/^https?:\/\//i.test(trimmed)) {
    throw new Error('The license server address must start with http:// or https://');
  }
  return trimmed;
}

interface RequestOptions {
  base: string;
  path: string;
  body: unknown;
}

async function post<T>({ base, path, body }: RequestOptions): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  let response: Response;
  try {
    response = await fetch(`${base}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
  } catch (error) {
    if ((error as Error)?.name === 'AbortError') {
      throw new LicenseApiError('timeout', 0, 'The license server took too long to respond.');
    }
    throw new LicenseApiError(
      'network',
      0,
      'Could not reach the license server. Check your connection and try again.'
    );
  } finally {
    clearTimeout(timer);
  }

  const text = await response.text().catch(() => '');
  let payload: unknown = null;
  if (text) {
    try {
      payload = JSON.parse(text);
    } catch {
      payload = null;
    }
  }
  if (!response.ok) {
    const error = (payload as { error?: { code?: string; message?: string; details?: unknown } } | null)?.error;
    throw new LicenseApiError(
      error?.code ?? `http_${response.status}`,
      response.status,
      error?.message ?? `The license server returned ${response.status}.`,
      error?.details
    );
  }
  if (!payload || typeof payload !== 'object') {
    throw new LicenseApiError('bad_response', response.status, 'The license server sent an unexpected reply.');
  }
  return payload as T;
}

export interface ActivationInput {
  email: string;
  key: string;
  device: DeviceIdentity;
  deviceName: string;
}

export async function activateLicense(input: ActivationInput, base: string): Promise<ActivationResponse> {
  const payload = await post<ActivationResponse>({
    base,
    path: '/activate',
    body: {
      key: input.key,
      email: input.email,
      device: {
        id: input.device.id,
        name: input.deviceName || input.device.name,
        platform: input.device.platform,
        os: input.device.os,
      },
    },
  });
  return requireActivation(payload);
}

export async function validateLicense(
  input: { email: string; key: string; deviceId: string },
  base: string
): Promise<ActivationResponse> {
  const payload = await post<ActivationResponse>({
    base,
    path: '/validate',
    body: { key: input.key, email: input.email, deviceId: input.deviceId },
  });
  return requireActivation(payload);
}

export async function deactivateDevice(
  input: { email: string; key: string; deviceId: string },
  base: string
): Promise<{ ok: boolean; devices: ActivationResponse['devices'] }> {
  return post({ base, path: '/deactivate', body: input });
}

export async function fetchLicense(
  input: { email: string; key: string; deviceId?: string },
  base: string
): Promise<{ license: LicenseSummary; devices: ActivationResponse['devices'] }> {
  const query = new URLSearchParams({ email: input.email, key: input.key });
  if (input.deviceId) query.set('deviceId', input.deviceId);
  let response: Response;
  try {
    response = await fetch(`${base}/license?${query.toString()}`, { headers: { accept: 'application/json' } });
  } catch {
    throw new LicenseApiError('network', 0, 'Could not reach the license server.');
  }
  const text = await response.text();
  let payload: unknown = null;
  try {
    payload = text ? JSON.parse(text) : null;
  } catch {
    payload = null;
  }
  if (!response.ok) {
    const error = (payload as { error?: { code?: string; message?: string; details?: unknown } } | null)?.error;
    throw new LicenseApiError(
      error?.code ?? `http_${response.status}`,
      response.status,
      error?.message ?? 'Could not load the license.'
    );
  }
  return payload as { license: LicenseSummary; devices: ActivationResponse['devices'] };
}

function requireActivation(payload: ActivationResponse): ActivationResponse {
  if (!payload?.token || !payload.claims || !payload.license) {
    throw new LicenseApiError('bad_response', 200, 'The license server reply is missing fields.');
  }
  return payload;
}

export function friendlyLicenseError(error: unknown): string {
  if (error instanceof LicenseApiError) {
    switch (error.code) {
      case 'network':
        return 'Could not reach the license server. Check your connection and try again.';
      case 'timeout':
        return 'The license server took too long to respond. Try again.';
      case 'device_limit':
        return 'This license is already active on its maximum number of devices. Deactivate another device first.';
      case 'invalid_key':
        return 'That license key is not valid. Check it and paste it again.';
      case 'email_mismatch':
        return 'That key was registered to a different email address.';
      case 'license_not_found':
        return 'No license matches that key and email.';
      case 'license_inactive':
        return 'This license is no longer active.';
      case 'subscription_expired':
        return 'The subscription has ended. Renew it to activate this device.';
      case 'device_not_activated':
        return 'This device is not activated. Enter the license key to activate it.';
      default:
        return error.message;
    }
  }
  return error instanceof Error ? error.message : 'Licensing failed. Try again.';
}

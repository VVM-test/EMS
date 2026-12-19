import { ENV } from '../config/env';
import type { ApiEnvelope, PingResponse } from '../types/api';

export class GasApiError extends Error {
  code: string;
  requestId: string | null;
  serverTime?: string;

  constructor(code: string, message: string, requestId: string | null = null, serverTime?: string) {
    super(message);
    this.name = 'GasApiError';
    this.code = code;
    this.requestId = requestId;
    this.serverTime = serverTime;
  }

  get isAuthError(): boolean {
    return (
      this.code === 'UNAUTHENTICATED' ||
      this.code === 'SESSION_EXPIRED' ||
      this.code === 'SESSION_REVOKED'
    );
  }
}

export function generateRequestId(prefix = 'req'): string {
  const cleanPrefix = prefix.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 12) || 'req';
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '')
      : Math.random().toString(36).slice(2) + Date.now().toString(36);
  return `${cleanPrefix}_${rand}`.slice(0, 48);
}

let onAuthExpiredHandler: ((err: GasApiError) => void) | null = null;
let serverOffsetMs = 0;

export function setAuthExpiredHandler(handler: ((err: GasApiError) => void) | null) {
  onAuthExpiredHandler = handler;
}

export function getServerNowMs(): number {
  return Date.now() + serverOffsetMs;
}

function updateClockSkew(serverTime?: string) {
  if (!serverTime) return;
  const parsed = Date.parse(serverTime);
  if (!Number.isNaN(parsed)) {
    serverOffsetMs = parsed - Date.now();
  }
}

/**
 * Connectivity probe using GET ?action=ping&requestId=...
 */
export async function gasPing(): Promise<{
  ok: true;
  data: PingResponse;
  requestId: string;
  serverTime: string;
  latencyMs: number;
}> {
  const requestId = generateRequestId('ping');
  const url = `${ENV.GAS_API_URL}?action=ping&requestId=${encodeURIComponent(requestId)}`;
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), ENV.REQUEST_TIMEOUT_MS);
  const started = performance.now();

  try {
    const res = await fetch(url, {
      method: 'GET',
      redirect: 'follow',
      signal: controller.signal,
      cache: 'no-store',
    });
    const text = await res.text();
    let json: ApiEnvelope<PingResponse>;
    try {
      json = JSON.parse(text) as ApiEnvelope<PingResponse>;
    } catch {
      throw new GasApiError(
        'BAD_RESPONSE',
        `Backend returned a non-JSON response (HTTP ${res.status}). Verify deployment access is set to "Anyone".`,
        requestId,
      );
    }

    if (!json.ok) {
      throw new GasApiError(
        json.error?.code || 'SERVER_ERROR',
        json.error?.message || 'Ping failed.',
        json.requestId || requestId,
        json.serverTime,
      );
    }

    updateClockSkew(json.serverTime);
    return {
      ok: true,
      data: json.data,
      requestId: json.requestId,
      serverTime: json.serverTime,
      latencyMs: Math.round(performance.now() - started),
    };
  } catch (err) {
    if (err instanceof GasApiError) throw err;
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new GasApiError('TIMEOUT', 'The backend request timed out. Please retry.', requestId);
    }
    throw new GasApiError(
      'NETWORK_ERROR',
      'Unable to reach the Apps Script backend. Check network connectivity or CORS deployment settings.',
      requestId,
    );
  } finally {
    window.clearTimeout(timeout);
  }
}

/**
 * Primary JSON-over-text/plain POST transport for all Code.gs actions.
 * Uses Content-Type: text/plain;charset=utf-8 to avoid CORS preflight
 * (OPTIONS), which Google Apps Script Web Apps do not support.
 */
export async function gasCall<TResponse = unknown>(
  action: string,
  data: Record<string, unknown> = {},
  options?: {
    token?: string | null;
    requestId?: string;
    skipAuthHandler?: boolean;
  },
): Promise<{ data: TResponse; requestId: string; serverTime: string }> {
  const requestId = options?.requestId || generateRequestId(action.split('/').pop() || 'api');
  const payload: Record<string, unknown> = {
    action,
    requestId,
    data,
  };
  if (options?.token) {
    payload.token = options.token;
  }

  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), ENV.REQUEST_TIMEOUT_MS);

  try {
    const res = await fetch(ENV.GAS_API_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'text/plain;charset=utf-8',
      },
      body: JSON.stringify(payload),
      redirect: 'follow',
      signal: controller.signal,
    });

    const text = await res.text();
    let json: ApiEnvelope<TResponse>;
    try {
      json = JSON.parse(text) as ApiEnvelope<TResponse>;
    } catch {
      throw new GasApiError(
        'BAD_RESPONSE',
        `Unexpected response from server (HTTP ${res.status}). Confirm the Apps Script Web App is deployed cleanly.`,
        requestId,
      );
    }

    updateClockSkew(json.serverTime);

    if (!json.ok) {
      const apiErr = new GasApiError(
        json.error?.code || 'SERVER_ERROR',
        json.error?.message || 'Operation failed.',
        json.requestId || requestId,
        json.serverTime,
      );
      if (apiErr.isAuthError && !options?.skipAuthHandler && onAuthExpiredHandler) {
        onAuthExpiredHandler(apiErr);
      }
      throw apiErr;
    }

    return {
      data: json.data,
      requestId: json.requestId,
      serverTime: json.serverTime,
    };
  } catch (err) {
    if (err instanceof GasApiError) throw err;
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new GasApiError(
        'TIMEOUT',
        'Request timed out while waiting for the server. For mutating actions, verify status before retrying.',
        requestId,
      );
    }
    throw new GasApiError(
      'NETWORK_ERROR',
      'Network error while communicating with the Apps Script backend.',
      requestId,
    );
  } finally {
    window.clearTimeout(timeout);
  }
}

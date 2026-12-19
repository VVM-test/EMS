/**
 * Network IP/ISP/Proxy lookup with offline short-circuit and HTTPS-safe fallbacks.
 */

import { CONFIG } from '../core/config.js';
import { collectDeviceDiagnostics } from './device-telemetry.js';

async function fetchJsonWithTimeout(url, timeoutMs = 2500) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal, cache: 'no-store' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

export async function collectNetworkTelemetry() {
  const offlineFallback = {
    provider: 'Offline',
    ip: 'Offline (No Network)',
    location: 'Unavailable',
    zip: 'N/A',
    coords: 'N/A',
    timezone: 'N/A',
    isp: 'Unavailable',
    org: 'Unavailable',
    as: 'Unavailable',
    mobile: false,
    proxy: false,
    hosting: false
  };

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return offlineFallback;
  }

  const isHttps = window.location.protocol === 'https:';

  if (!isHttps) {
    try {
      const data = await fetchJsonWithTimeout(CONFIG.IP_ENDPOINTS.PRIMARY_HTTP);
      if (data && data.status === 'success') {
        return {
          provider: 'ip-api.com',
          ip: data.query || 'Unknown',
          location: [data.city, data.regionName, data.country].filter(Boolean).join(', '),
          zip: data.zip || 'N/A',
          coords: data.lat && data.lon ? `${data.lat}, ${data.lon}` : 'N/A',
          timezone: data.timezone || 'N/A',
          isp: data.isp || 'Unknown',
          org: data.org || 'Unknown',
          as: data.as || 'Unknown',
          mobile: Boolean(data.mobile),
          proxy: Boolean(data.proxy),
          hosting: Boolean(data.hosting)
        };
      }
    } catch {
      // Fall through to HTTPS fallbacks
    }
  }

  try {
    const data = await fetchJsonWithTimeout(CONFIG.IP_ENDPOINTS.FALLBACK_HTTPS_1);
    if (data && data.success !== false && data.ip) {
      return {
        provider: 'ipwho.is',
        ip: data.ip,
        location: [data.city, data.region, data.country].filter(Boolean).join(', '),
        zip: data.postal || 'N/A',
        coords: data.latitude && data.longitude ? `${data.latitude}, ${data.longitude}` : 'N/A',
        timezone: data.timezone?.id || 'N/A',
        isp: data.connection?.isp || 'Unknown',
        org: data.connection?.org || 'Unknown',
        as: data.connection?.asn ? `AS${data.connection.asn}` : 'Unknown',
        mobile: false,
        proxy: false,
        hosting: false
      };
    }
  } catch {
    // Fall through to HTTPS fallback 2
  }

  try {
    const data = await fetchJsonWithTimeout(CONFIG.IP_ENDPOINTS.FALLBACK_HTTPS_2);
    if (data && data.ip) {
      return {
        provider: 'ipapi.co',
        ip: data.ip,
        location: [data.city, data.region, data.country_name].filter(Boolean).join(', '),
        zip: data.postal || 'N/A',
        coords: data.latitude && data.longitude ? `${data.latitude}, ${data.longitude}` : 'N/A',
        timezone: data.timezone || 'N/A',
        isp: data.org || 'Unknown',
        org: data.org || 'Unknown',
        as: data.asn || 'Unknown',
        mobile: false,
        proxy: false,
        hosting: false
      };
    }
  } catch {
    // Ignore all network lookup failures
  }

  return {
    ...offlineFallback,
    provider: 'Unavailable',
    ip: 'Unavailable (Blocked or Offline)'
  };
}

export async function collectInvestigationData() {
  const device = collectDeviceDiagnostics();
  const network = await collectNetworkTelemetry();
  return { device, network };
}

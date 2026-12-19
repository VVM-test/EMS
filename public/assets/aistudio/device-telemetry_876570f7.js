/**
 * Non-invasive client-side device, display, and WebGL diagnostics collector.
 */

function getWebGLInfo() {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl') || canvas.getContext('experimental-webgl');
    if (!gl) return { vendor: 'Unavailable', renderer: 'Unavailable' };
    const debugInfo = gl.getExtension('WEBGL_debug_renderer_info');
    if (debugInfo) {
      return {
        vendor: gl.getParameter(debugInfo.UNMASKED_VENDOR_WEBGL) || 'Unknown',
        renderer: gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL) || 'Unknown'
      };
    }
    return {
      vendor: gl.getParameter(gl.VENDOR) || 'Generic',
      renderer: gl.getParameter(gl.RENDERER) || 'Generic'
    };
  } catch {
    return { vendor: 'Blocked', renderer: 'Blocked' };
  }
}

export function collectDeviceDiagnostics() {
  const nav = navigator;
  const conn = nav.connection || nav.mozConnection || nav.webkitConnection || null;
  const uaData = nav.userAgentData || null;
  const webgl = getWebGLInfo();

  const brands =
    uaData && Array.isArray(uaData.brands)
      ? uaData.brands.map((b) => `${b.brand} v${b.version}`).join(', ')
      : 'N/A';

  return {
    timestamp: new Date().toISOString(),
    localTime: new Date().toLocaleString(),
    online: nav.onLine !== false,
    userAgent: nav.userAgent || 'Unknown',
    platform: nav.platform || 'Unknown',
    uaDataPlatform: uaData?.platform || 'N/A',
    uaDataMobile: uaData ? String(uaData.mobile) : 'N/A',
    uaDataBrands: brands,
    hardwareConcurrency: nav.hardwareConcurrency ?? 'Unknown',
    deviceMemory: nav.deviceMemory ?? 'Unknown',
    screenResolution: `${window.screen?.width || 0}x${window.screen?.height || 0}`,
    colorDepth: window.screen?.colorDepth ?? 'Unknown',
    devicePixelRatio: window.devicePixelRatio ?? 1,
    viewportSize: `${window.innerWidth}x${window.innerHeight}`,
    maxTouchPoints: nav.maxTouchPoints ?? 0,
    language: nav.language || 'Unknown',
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'Unknown',
    webglVendor: webgl.vendor,
    webglRenderer: webgl.renderer,
    connectionType: conn?.effectiveType || 'Unknown',
    connectionDownlink: conn?.downlink !== undefined ? `${conn.downlink} Mbps` : 'Unknown',
    connectionRtt: conn?.rtt !== undefined ? `${conn.rtt} ms` : 'Unknown'
  };
}

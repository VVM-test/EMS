/**
 * Strict Android & Linux OS Gate for student sessions.
 */

export function detectOperatingSystem() {
  const ua = navigator.userAgent || '';
  const platform = navigator.platform || '';
  const chPlatform = navigator.userAgentData?.platform || '';
  const combined = `${chPlatform} ${platform} ${ua}`;

  if (/Windows|Win32|Win64|WOW64/i.test(combined)) return { osName: 'Windows', allowed: false };
  if (/iPhone|iPad|iPod/i.test(combined)) return { osName: 'iOS', allowed: false };
  if (/Macintosh|Mac OS X|MacIntel/i.test(combined)) return { osName: 'macOS', allowed: false };
  if (/CrOS/i.test(combined)) return { osName: 'ChromeOS', allowed: false };

  if (/Android/i.test(combined)) return { osName: 'Android', allowed: true };
  if (/Linux|X11/i.test(combined)) return { osName: 'Linux', allowed: true };

  return { osName: chPlatform || platform || 'Unknown', allowed: false };
}

export function enforceOsGateOrRedirect() {
  const status = detectOperatingSystem();
  if (!status.allowed) {
    const params = new URLSearchParams({ reason: 'unsupported_os', os: status.osName });
    window.location.replace(`./warning.html?${params.toString()}`);
    return false;
  }
  return true;
}

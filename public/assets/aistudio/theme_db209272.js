/**
 * Question Font Scale manager.
 */

const FONT_SCALE_KEY = 'vvmg_portal_font_scale';
export function getSavedFontScale() {
  try {
    const val = parseFloat(localStorage.getItem(FONT_SCALE_KEY) || '1');
    if (Number.isFinite(val) && val >= 0.85 && val <= 1.4) return val;
  } catch {
    // Ignore
  }
  return 1;
}

export function applyFontScale(scale) {
  const clamped = Math.min(1.4, Math.max(0.85, Math.round(scale * 100) / 100));
  document.documentElement.style.setProperty('--q-font-scale', String(clamped));
  try {
    localStorage.setItem(FONT_SCALE_KEY, String(clamped));
  } catch {
    // Ignore
  }
  return clamped;
}

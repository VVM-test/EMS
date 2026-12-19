/**
 * Parses a leading duration phrase such as "30 minutes", "1 hour 10 minutes",
 * "2 hours" or "1 hr 30 min". Returns total minutes, or null if none found.
 */

export function parseDurationMinutes(text) {
  const s = String(text || '');
  const m = s.match(/^\s*(?:(\d+)\s*(?:hours?|hrs?|h)\b)?[\s,and]*(?:(\d+)\s*(?:minutes?|mins?|m)\b)?/i);
  if (!m || (m[1] === undefined && m[2] === undefined)) return null;
  const total = (parseInt(m[1] || '0', 10) * 60) + parseInt(m[2] || '0', 10);
  return total > 0 ? total : null;
}

/**
 * Deterministic test ID generator (FNV-1a) and question stem cleaner.
 */

/**
 * The ID fingerprints the title, time limit and every question, so a different test
 * published at the same address always gets a new ID (and a fresh attempt).
 */
export function computeTestId(title, questionCount, content = '') {
  const normalized = `${String(title || 'test').trim().toLowerCase()}::${questionCount}::${content}`;
  let hash = 2166136261;
  for (let i = 0; i < normalized.length; i += 1) {
    hash ^= normalized.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `test_${(hash >>> 0).toString(16)}`;
}

export function cleanQuestionStem(rawStem) {
  const stem = String(rawStem || '').trim();
  return stem.replace(/^\[(?:[^\[\]]|\[[^\]]*\])*\]\s*/g, '').trim();
}

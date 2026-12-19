/**
 * Question stem sanitizer: strips optional bracketed exam tags such as [CBSE SQP [1/1]].
 */

export function cleanQuestionStem(rawStem) {
  const stem = String(rawStem || '').trim();
  return stem.replace(/^\[(?:[^\[\]]|\[[^\]]*\])*\]\s*/g, '').trim();
}

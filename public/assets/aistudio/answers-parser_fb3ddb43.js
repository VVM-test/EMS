import { parseDurationMinutes } from './duration.js';
/**
 * Parser for answers.txt (answer key for MCQ & Fill-Up, fallback time limit, exam strategy).
 */

export function parseAnswers(rawText) {
  if (!rawText || typeof rawText !== 'string') {
    throw new Error('answers.txt content is empty or invalid.');
  }

  const normalized = rawText.replace(/\r\n/g, '\n').replace(/\r/g, '\n');

  let timeLimitMinutes = null;
  const fallbackMatch = normalized.match(/Maximum\s*Time\s*for\s*All\s*\d+\s*Questions:\s*([^|(\n]+)/i);
  if (fallbackMatch) {
    timeLimitMinutes = parseDurationMinutes(fallbackMatch[1]);
  } else {
    const genericMatch = normalized.match(/Max(?:imum)?\s*Time:\s*([^|(\n]+)/i);
    if (genericMatch) timeLimitMinutes = parseDurationMinutes(genericMatch[1]);
  }

  const answerKey = {};
  const lines = normalized.split('\n');

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    if (/^EXAM\s*STRATEGY:/i.test(line)) break;

    const arrowCount = (line.match(/=>/g) || []).length;
    if (arrowCount > 1) {
      const pairRegex = /(\d+)\s*=>\s*([a-dA-D])/g;
      let m;
      while ((m = pairRegex.exec(line)) !== null) {
        answerKey[parseInt(m[1], 10)] = m[2].toLowerCase();
      }
    } else if (arrowCount === 1) {
      const singleMatch = line.match(/^(\d+)\s*=>\s*(.+)$/);
      if (singleMatch) {
        const qNum = parseInt(singleMatch[1], 10);
        const rawVal = singleMatch[2].trim();
        answerKey[qNum] = /^[a-dA-D]$/.test(rawVal) ? rawVal.toLowerCase() : rawVal;
      }
    }
  }

  if (Object.keys(answerKey).length === 0) {
    throw new Error('No answer key pairs (e.g., "1 => c" or "7 => cat") were found in answers.txt.');
  }

  const strategy = [];
  const strategyHeaderMatch = normalized.match(/EXAM\s*STRATEGY:\s*\n([\s\S]*)$/i);
  if (strategyHeaderMatch) {
    const stratLines = strategyHeaderMatch[1].split('\n');
    let currentTip = '';
    for (const rawLine of stratLines) {
      const trimmed = rawLine.trim();
      if (!trimmed || /^[=\-]{5,}$/.test(trimmed)) {
        if (currentTip) {
          strategy.push(currentTip.trim());
          currentTip = '';
        }
        continue;
      }
      if (/^[A-Z0-9\s&/]+:$/.test(trimmed)) {
        if (currentTip) {
          strategy.push(currentTip.trim());
          currentTip = '';
        }
        break;
      }
      const tipMatch = trimmed.match(/^\d+\.\s+(.+)$/);
      if (tipMatch) {
        if (currentTip) strategy.push(currentTip.trim());
        currentTip = tipMatch[1].trim();
      } else if (currentTip) {
        currentTip = `${currentTip} ${trimmed}`;
      }
    }
    if (currentTip) strategy.push(currentTip.trim());
  }

  return { answerKey, timeLimitMinutes, strategy };
}

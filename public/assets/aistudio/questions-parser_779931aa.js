/**
 * Parser for questions.txt (supports MCQ a-d and Fill-Up / Fill-in-the-Blank).
 * CRITICAL PRIVACY RULE: Discards "How to answer:" and "--> Source:" completely.
 */

import { parseDurationMinutes } from './duration.js';
import { cleanQuestionStem } from './stem-cleaner.js';

export function parseQuestions(rawText) {
  if (!rawText || typeof rawText !== 'string') {
    throw new Error('questions.txt content is empty or invalid.');
  }

  const lines = rawText.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');

  let title = '';
  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed) {
      title = trimmed;
      break;
    }
  }
  if (!title) {
    throw new Error('Could not find a test title on the first non-empty line of questions.txt.');
  }

  let timeLimitMinutes = null;
  const maxTimeMatch = rawText.match(/Max\s*Time:\s*([^|(\n]+)/i);
  if (maxTimeMatch) {
    timeLimitMinutes = parseDurationMinutes(maxTimeMatch[1]);
  }

  const questions = [];
  let current = null;
  let lastOptionKey = null;

  const finalizeCurrent = () => {
    if (!current) return;
    current.stem = cleanQuestionStem(current.stemLines.join(' ').replace(/\s+/g, ' ').trim());
    delete current.stemLines;
    if (!current.category) current.category = 'General';
    const hasOptions = Object.keys(current.options).length > 0;
    if (!current.type) {
      current.type = hasOptions ? 'mcq' : 'fillup';
    }
    if (current.stem) {
      questions.push(current);
    }
    current = null;
    lastOptionKey = null;
  };

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed || /^[=\-]{5,}$/.test(trimmed)) continue;

    const qMatch = trimmed.match(/^Q(\d+)\.\s*(.+)$/i);
    if (qMatch) {
      finalizeCurrent();
      current = {
        number: parseInt(qMatch[1], 10),
        stemLines: [qMatch[2].trim()],
        options: {},
        category: '',
        type: ''
      };
      lastOptionKey = null;
      continue;
    }

    if (!current) continue;

    if (/^How\s*to\s*answer\s*:/i.test(trimmed)) {
      lastOptionKey = null;
      continue;
    }

    if (trimmed.startsWith('-->')) {
      const metaText = trimmed.slice(3).trim();
      if (/^Category\b/i.test(metaText)) {
        const pipeIdx = metaText.indexOf('|');
        current.category = (pipeIdx !== -1 ? metaText.slice(0, pipeIdx) : metaText).trim();
      } else if (/^Type\s*:/i.test(metaText)) {
        const rawType = metaText.replace(/^Type\s*:\s*/i, '').trim().toLowerCase();
        if (rawType.includes('fill')) current.type = 'fillup';
        else if (rawType.includes('mcq')) current.type = 'mcq';
      }
      lastOptionKey = null;
      continue;
    }

    const optMatch = trimmed.match(/^([a-dA-D])\)\s*(.+)$/);
    if (optMatch) {
      const letter = optMatch[1].toLowerCase();
      current.options[letter] = optMatch[2].trim();
      lastOptionKey = letter;
      continue;
    }

    if (lastOptionKey && current.options[lastOptionKey]) {
      current.options[lastOptionKey] = `${current.options[lastOptionKey]} ${trimmed}`.trim();
    } else {
      current.stemLines.push(trimmed);
    }
  }

  finalizeCurrent();

  if (questions.length === 0) {
    throw new Error('No valid questions (Q1., Q2., ...) were found in questions.txt.');
  }

  return { title, timeLimitMinutes, questions };
}

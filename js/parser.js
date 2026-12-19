function normalizeText(text) {
  return String(text || '')
    .replace(/^\uFEFF/, '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n');
}

function parseDurationMinutes(text) {
  const m = String(text || '').match(
    /^\s*(?:(\d+)\s*(?:hours?|hrs?|h)\b)?[\s,and]*(?:(\d+)\s*(?:minutes?|mins?|m)\b)?/i,
  );
  if (!m || (m[1] === undefined && m[2] === undefined)) return null;
  const total = parseInt(m[1] || '0', 10) * 60 + parseInt(m[2] || '0', 10);
  return total > 0 ? total : null;
}

function cleanQuestionStem(rawStem) {
  return String(rawStem || '')
    .trim()
    .replace(/^\[(?:[^[\]]|\[[^\]]*\])*\]\s*/g, '')
    .trim();
}

export function parseQuestionsTxt(rawText) {
  const normalized = normalizeText(rawText);
  const lines = normalized.split('\n');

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
  const maxTimeMatch = normalized.match(/Max\s*Time:\s*([^|(\n]+)/i);
  if (maxTimeMatch) timeLimitMinutes = parseDurationMinutes(maxTimeMatch[1]);

  const questions = [];
  let current = null;
  let lastOptionKey = null;

  const finalizeCurrent = () => {
    if (!current) return;
    const stem = cleanQuestionStem(current.stemLines.join(' ').replace(/\s+/g, ' ').trim());
    const hasOptions = Object.keys(current.options).length > 0;
    const type = current.type || (hasOptions ? 'mcq' : 'fillup');
    if (stem) {
      questions.push({
        number: current.number,
        stem,
        options: current.options,
        category: current.category || 'General',
        type,
      });
    }
    current = null;
    lastOptionKey = null;
  };

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed || /^[=-]{5,}$/.test(trimmed)) continue;

    const qMatch = trimmed.match(/^Q(\d+)\.\s*(.+)$/i);
    if (qMatch) {
      finalizeCurrent();
      current = {
        number: parseInt(qMatch[1], 10),
        stemLines: [qMatch[2].trim()],
        options: {},
        category: '',
        type: '',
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

export function parseAnswersTxt(rawText) {
  const normalized = normalizeText(rawText);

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
      const pairRegex = /(\d+)\s*=>\s*([a-dA-D])\*?/g;
      let m;
      while ((m = pairRegex.exec(line)) !== null) {
        answerKey[parseInt(m[1], 10)] = m[2].toLowerCase();
      }
    } else if (arrowCount === 1) {
      const singleMatch = line.match(/^(\d+)\s*=>\s*(.+)$/);
      if (singleMatch) {
        const qNum = parseInt(singleMatch[1], 10);
        const rawVal = singleMatch[2].trim();
        answerKey[qNum] = /^[a-dA-D]\*?$/.test(rawVal) ? rawVal.charAt(0).toLowerCase() : rawVal;
      }
    }
  }

  if (Object.keys(answerKey).length === 0) {
    throw new Error('No answer pairs (e.g. "1 => c") were found in answers.txt.');
  }

  return { answerKey, timeLimitMinutes };
}

export async function sha256Hex(content) {
  const data = new TextEncoder().encode(content);
  const hashBuffer = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function fetchAndVerifyExamBundle(pub, opts = {}) {
  let qRaw = '';
  let aRaw = '';
  let loadedFromServer = false;

  if (opts.token && opts.attemptId && pub.hasDriveBundle !== false && typeof opts.fetchBundle === 'function') {
    try {
      const bundle = await opts.fetchBundle(opts.attemptId, opts.token);
      if (bundle && bundle.questionsText && bundle.answersText) {
        qRaw = bundle.questionsText;
        aRaw = bundle.answersText;
        loadedFromServer = true;
      }
    } catch (err) {
      if (pub.hasDriveBundle === true && err?.code !== 'UNKNOWN_ACTION') {
        throw err;
      }
    }
  }

  if (!loadedFromServer) {
    const base = pub.baseUrl.endsWith('/') ? pub.baseUrl : `${pub.baseUrl}/`;
    const cb = `?cb=${Date.now()}`;

    const [qRes, aRes] = await Promise.all([
      fetch(`${base}questions.txt${cb}`, { cache: 'no-store' }),
      fetch(`${base}answers.txt${cb}`, { cache: 'no-store' }),
    ]);

    if (!qRes.ok || !aRes.ok) {
      throw new Error('Could not load published examination files.');
    }
    [qRaw, aRaw] = await Promise.all([qRes.text(), aRes.text()]);
  }

  const [qNorm, aNorm] = [normalizeText(qRaw), normalizeText(aRaw)];
  const [qHash, aHash] = await Promise.all([sha256Hex(qNorm), sha256Hex(aNorm)]);

  if (qHash !== pub.questionsSha256 || aHash !== pub.answersSha256) {
    throw new Error(
      'Integrity check failed: examination files do not match server verification hashes. Please try again in a moment.',
    );
  }

  const pq = parseQuestionsTxt(qNorm);
  const pa = parseAnswersTxt(aNorm);

  return {
    title: pq.title,
    timeLimitMinutes: pq.timeLimitMinutes || pa.timeLimitMinutes,
    questions: pq.questions,
    answerKey: pa.answerKey,
  };
}

function normalizeFillUp(val) {
  return String(val || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

function isFillUpMatch(chosen, expected) {
  const normChosen = normalizeFillUp(chosen);
  if (!normChosen || !expected) return false;
  return String(expected)
    .split('|')
    .map((v) => normalizeFillUp(v))
    .filter(Boolean)
    .includes(normChosen);
}

export function gradeExamInMemory(questions, answerKey, answersObj) {
  let correctCount = 0;
  let incorrectCount = 0;
  let unansweredCount = 0;
  const categoryBreakdown = {};

  for (const q of questions) {
    const rawChosen = answersObj[q.number];
    const chosen = typeof rawChosen === 'string' ? rawChosen.trim() : '';
    const expected = answerKey[q.number] || '';
    const cat = q.category || 'General';
    const isFillUp = q.type === 'fillup' || Object.keys(q.options || {}).length === 0;

    if (!categoryBreakdown[cat]) categoryBreakdown[cat] = { correct: 0, total: 0 };
    categoryBreakdown[cat].total += 1;

    if (!chosen) unansweredCount += 1;
    else if (isFillUp ? isFillUpMatch(chosen, expected) : chosen.toLowerCase() === expected.toLowerCase()) {
      correctCount += 1;
      categoryBreakdown[cat].correct += 1;
    } else {
      incorrectCount += 1;
    }
  }

  return {
    score: correctCount,
    total: questions.length,
    correctCount,
    incorrectCount,
    unansweredCount,
    categoryBreakdown,
  };
}

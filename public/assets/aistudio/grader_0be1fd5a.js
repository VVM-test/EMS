/**
 * Strict in-memory exam grader (supports MCQ and Fill-Up questions).
 * Never exposes correct answers or answerKey to student-facing DOM.
 */

function normalizeFillUp(val) {
  return String(val || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

function isFillUpMatch(chosen, expected) {
  const normChosen = normalizeFillUp(chosen);
  if (!normChosen || !expected) return false;
  const accepted = String(expected)
    .split('|')
    .map((v) => normalizeFillUp(v))
    .filter(Boolean);
  return accepted.includes(normChosen);
}

export function gradeExam(questions, answerKey, answersObj) {
  let correctCount = 0;
  let incorrectCount = 0;
  let unansweredCount = 0;
  const categoryBreakdown = {};
  const selectedAuditParts = [];

  for (const q of questions) {
    const rawChosen = answersObj[q.number];
    const chosen = typeof rawChosen === 'string' ? rawChosen.trim() : rawChosen;
    const expected = answerKey[q.number];
    const cat = q.category || 'General';
    const isFillUp = q.type === 'fillup' || Object.keys(q.options || {}).length === 0;

    if (!categoryBreakdown[cat]) {
      categoryBreakdown[cat] = { correct: 0, total: 0 };
    }
    categoryBreakdown[cat].total += 1;
    selectedAuditParts.push(`Q${q.number}: ${chosen || '-'}`);

    if (!chosen) {
      unansweredCount += 1;
    } else if (isFillUp ? isFillUpMatch(chosen, expected) : chosen === expected) {
      correctCount += 1;
      categoryBreakdown[cat].correct += 1;
    } else {
      incorrectCount += 1;
    }
  }

  const total = questions.length;
  const score = correctCount;
  const percentage = total > 0 ? ((score / total) * 100).toFixed(1) : '0.0';

  return {
    score,
    total,
    percentage,
    correctCount,
    incorrectCount,
    unansweredCount,
    categoryBreakdown,
    selectedOptionsSummary: selectedAuditParts.join(' | ')
  };
}

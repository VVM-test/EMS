/**
 * Results-only summary renderer (Strict No-Answers Policy)
 * with SVG score ring, animated score roll-up, category bars, and offline receipt download.
 */

import { CONFIG } from '../core/config.js';
import { sfx } from '../core/sound-fx.js';

export function renderResultsScreen({
  test,
  studentName,
  rollNumber,
  grade,
  timeTakenFormatted,
  sneakOutCount,
  reasonNote
}) {
  sfx.playSubmit();

  const pctNum = parseFloat(grade.percentage) || 0;

  document.getElementById('res-test-title').textContent = test.title;
  document.getElementById('res-student-meta').textContent = `${studentName} (Roll: ${rollNumber})`;
  document.getElementById('res-timestamp').textContent = `Submitted at ${new Date().toLocaleString()}${reasonNote ? ` • ${reasonNote}` : ''}`;

  // Animated score roll-up
  const scoreEl = document.getElementById('res-score');
  const pctEl = document.getElementById('res-percentage');
  const durationMs = 700;
  const startTime = performance.now();

  const animateNumbers = (now) => {
    const progress = Math.min(1, (now - startTime) / durationMs);
    const eased = 1 - Math.pow(1 - progress, 3);
    const curScore = Math.round(grade.score * eased);
    const curPct = (pctNum * eased).toFixed(progress < 1 ? 0 : 1);
    if (scoreEl) scoreEl.textContent = `${curScore} / ${grade.total}`;
    if (pctEl) pctEl.textContent = `${curPct}%`;
    if (progress < 1) requestAnimationFrame(animateNumbers);
  };
  requestAnimationFrame(animateNumbers);

  document.getElementById('res-correct').textContent = String(grade.correctCount);
  document.getElementById('res-incorrect').textContent = String(grade.incorrectCount);
  document.getElementById('res-unanswered').textContent = String(grade.unansweredCount);
  document.getElementById('res-time-taken').textContent = timeTakenFormatted;
  document.getElementById('res-sneak-count').textContent = `${sneakOutCount} / ${CONFIG.MAX_SNEAK_OUTS}`;

  const scoreRingEl = document.getElementById('res-score-ring');
  if (scoreRingEl) {
    const circumference = 283;
    const offset = circumference - (pctNum / 100) * circumference;
    requestAnimationFrame(() => {
      scoreRingEl.style.strokeDashoffset = String(offset);
    });
  }

  const catListEl = document.getElementById('res-category-list');
  catListEl.innerHTML = '';
  Object.entries(grade.categoryBreakdown).forEach(([cat, stats]) => {
    const catPct = stats.total > 0 ? Math.round((stats.correct / stats.total) * 100) : 0;
    const li = document.createElement('li');
    li.className = 'category-row';
    li.innerHTML = `
      <div class="category-row-top">
        <span>${cat}</span>
        <strong>${stats.correct} / ${stats.total}</strong>
      </div>
      <div class="category-bar-track"><div class="category-bar-fill" style="width: ${catPct}%"></div></div>
    `;
    catListEl.appendChild(li);
  });

  const receiptBtn = document.getElementById('res-offline-receipt-btn');
  if (receiptBtn) {
    receiptBtn.onclick = () => {
      const catLines = Object.entries(grade.categoryBreakdown)
        .map(([cat, s]) => `  - ${cat}: ${s.correct} / ${s.total}`)
        .join('\n');
      const receiptText = [
        `${CONFIG.INSTITUTION_NAME.toUpperCase()} — EXAM SUBMISSION RECEIPT`,
        `Engineered by ${CONFIG.DEVELOPED_BY}`,
        `==================================================================`,
        `Test: ${test.title}`,
        `Student: ${studentName} (Roll: ${rollNumber})`,
        `Submitted: ${new Date().toISOString()}`,
        `Score: ${grade.score} / ${grade.total} (${grade.percentage}%)`,
        `Correct: ${grade.correctCount} | Incorrect: ${grade.incorrectCount} | Unanswered: ${grade.unansweredCount}`,
        `Time Taken: ${timeTakenFormatted}`,
        `Sneak-Outs: ${sneakOutCount} / ${CONFIG.MAX_SNEAK_OUTS}`,
        `Category Summary:`,
        catLines
      ].join('\n');
      const blob = new Blob([receiptText], { type: 'text/plain;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `receipt_${rollNumber}_${test.testId}.txt`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    };
  }
}

import { getPortalSettings } from '../config.js';
import {
  clearAllPasswordCookiesForStudent,
  getLinkedEmails,
  getMaxLinkedEmails,
  hasPasswordCookieForEmail,
  linkEmailToStudent,
  savePasswordCookieForEmail,
  unlinkEmailFromStudent,
} from '../email-links.js';
import {
  findStudentByRoll,
  linkStudentEmail,
  unlinkStudentEmail,
} from '../firebase-auth-db.js';
import {
  SneakOutTracker,
  collectDeviceDiagnostics,
  collectNetworkTelemetry,
  detectOperatingSystem,
  downloadReceiptTxt,
  enforceOsGateOrRedirect,
  formatSneakLogEntry,
  getDeviceInfo,
  getLocalIntegrity,
  getTheme,
  installShortcutBlocker,
  isLocalAttemptLocked,
  isSoundEnabled,
  lockLocalAttempt,
  playMark,
  playMilestone,
  playSelect,
  playStart,
  playSubmit,
  playTick,
  playWarning,
  recordLocalIntegrity,
  toggleFullscreen,
  toggleSound,
  toggleTheme,
} from '../extras.js';
import { gasCall, getServerNowMs } from '../gas-client.js';
import { describeGoogleAuthError, signInWithGoogleEmail } from '../google-auth.js';
import { ICONS } from '../icons.js';
import { fetchAndVerifyExamBundle, gradeExamInMemory } from '../parser.js';
import { clearAttemptDraft, loadAttemptDraft, saveAttemptDraft } from '../storage.js';
import {
  bannerHtml,
  emptyStateHtml,
  loadingRowsHtml,
  openModal,
  pageHeaderHtml,
} from '../ui.js';
import { esc, formatDurationSeconds, formatIstDateTime, statusClass } from '../utils.js';

export function renderStudentPortal(root, ctx) {
  const initialPs = getPortalSettings();
  if (initialPs.enforceOsGate && !enforceOsGateOrRedirect()) {
    return () => {};
  }

  const session = ctx.session;
  const student = session.user;
  const token = session.token;
  const deviceInfo = getDeviceInfo();
  const osStatus = detectOperatingSystem();
  const contactEmail = session.googleEmail || '';
  const googleDisplayName = session.googleDisplayName || '';

  const state = {
    tab: 'exams',
    exams: [],
    results: [],
    linkedEmails: Array.isArray(student.linkedEmails) ? student.linkedEmails : getLinkedEmails(student.rollNumber),
    loadingExams: Boolean(token),
    loadingResults: false,
    error: null,
    bridgeBusy: false,
    bridgeError: null,
    receipt: null, // { data, duplicate }
    lobbyExam: null,
    lobbyError: '',
    lobbyStarting: false,
    active: null,  // { scheduleId, title, attempt, bundle, idx, answers, marked, scratchpads, fontScale, filter, tabSwitches, maxSneakOuts, sneakLog, blockedToast, submitError, submitting, milestone50, milestone100 }
  };

  let timerId = null;
  let devToolsInterval = null;
  let devToolsStrikes = 0;
  let keyHandler = null;
  let visHandler = null;
  let blurHandler = null;
  let focusHandler = null;
  let pageHideHandler = null;
  let unloadHandler = null;
  let fsHandler = null;
  let shortcutCleanup = null;
  let sneakTracker = null;
  let cachedNetwork = null;
  let networkPromise = null;
  let toastTimer = null;
  let pollTimer = null;
  let autoSubmitted = false;
  let submitLocked = false;
  let disposed = false;

  function ensureNetworkTelemetry() {
    if (!networkPromise) {
      networkPromise = collectNetworkTelemetry()
        .then((n) => {
          cachedNetwork = n;
          return n;
        })
        .catch(() => null);
    }
    return networkPromise;
  }

  function clearPollTimer() {
    if (pollTimer) { window.clearTimeout(pollTimer); pollTimer = null; }
  }

  function clearExamListeners() {
    clearPollTimer();
    if (timerId) { window.clearInterval(timerId); timerId = null; }
    if (devToolsInterval) { window.clearInterval(devToolsInterval); devToolsInterval = null; }
    if (toastTimer) { window.clearTimeout(toastTimer); toastTimer = null; }
    if (keyHandler) { window.removeEventListener('keydown', keyHandler); keyHandler = null; }
    if (visHandler) { document.removeEventListener('visibilitychange', visHandler); visHandler = null; }
    if (blurHandler) { window.removeEventListener('blur', blurHandler); blurHandler = null; }
    if (focusHandler) { window.removeEventListener('focus', focusHandler); focusHandler = null; }
    if (pageHideHandler) { window.removeEventListener('pagehide', pageHideHandler); pageHideHandler = null; }
    if (unloadHandler) { window.removeEventListener('beforeunload', unloadHandler); unloadHandler = null; }
    if (fsHandler) { document.removeEventListener('fullscreenchange', fsHandler); fsHandler = null; }
    if (shortcutCleanup) { shortcutCleanup(); shortcutCleanup = null; }
    sneakTracker = null;
  }

  function checkAnswerMilestones(ex) {
    const total = ex.bundle.questions.length;
    if (!total) return;
    const answered = ex.bundle.questions.filter((q) => (ex.answers[q.number] || '').trim()).length;
    const half = Math.ceil(total / 2);
    if (!ex.milestone50 && total >= 4 && answered >= half && answered < total) {
      ex.milestone50 = true;
      playMilestone();
      showBlockedToast(`Halfway there! ${answered}/${total} answered.`);
    } else if (!ex.milestone100 && answered === total) {
      ex.milestone100 = true;
      playMilestone();
      showBlockedToast(`All ${total} questions answered! Review and submit.`);
    }
  }

  function showBlockedToast(message) {
    const ex = state.active;
    if (!ex || disposed) return;
    ex.blockedToast = message;
    let el = root.querySelector('#exam-toast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'exam-toast';
      el.className = 'exam-toast';
      el.setAttribute('role', 'status');
      el.setAttribute('aria-live', 'polite');
      root.appendChild(el);
    }
    el.textContent = message;
    if (toastTimer) window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => {
      if (state.active) state.active.blockedToast = '';
      root.querySelector('#exam-toast')?.remove();
    }, 2400);
  }

  function utilityTogglesHtml({ includeFullscreen = false } = {}) {
    const dark = getTheme() === 'dark';
    const soundOn = isSoundEnabled();
    const isFs = Boolean(document.fullscreenElement);
    return `
      <button type="button" class="icon-btn" data-toggle-sound aria-label="${soundOn ? 'Mute sounds' : 'Enable sounds'}" title="${soundOn ? 'Mute sounds' : 'Enable sounds'}">
        ${soundOn ? ICONS.volume('icon-sm') : ICONS.volumeOff('icon-sm')}
      </button>
      <button type="button" class="icon-btn" data-toggle-theme aria-label="Toggle color theme" title="${dark ? 'Switch to light mode' : 'Switch to dark mode'}">
        ${dark ? ICONS.sun('icon-sm') : ICONS.moon('icon-sm')}
      </button>
      ${
        includeFullscreen
          ? `<button type="button" class="icon-btn hide-mobile" data-toggle-fs aria-label="${isFs ? 'Exit fullscreen' : 'Enter fullscreen'}" title="${isFs ? 'Exit fullscreen' : 'Fullscreen mode'}">
              ${isFs ? ICONS.minimize('icon-sm') : ICONS.maximize('icon-sm')}
            </button>`
          : ''
      }
    `;
  }

  function bindUtilityToggles() {
    root.querySelectorAll('[data-toggle-theme]').forEach((btn) => {
      btn.addEventListener('click', () => { toggleTheme(); paint(); });
    });
    root.querySelectorAll('[data-toggle-sound]').forEach((btn) => {
      btn.addEventListener('click', () => { toggleSound(); paint(); });
    });
    root.querySelectorAll('[data-toggle-fs]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        await toggleFullscreen();
        paint();
      });
    });
  }

  function scheduleExamPoll() {
    clearPollTimer();
    if (disposed || state.active || state.lobbyExam || state.tab !== 'exams') return;
    const now = Date.now();
    const needsPoll = state.exams.some((ex) => {
      if (ex.state === 'PREPARING') return true;
      if (ex.state === 'UPCOMING') {
        const opens = Date.parse(ex.opensAt);
        return !Number.isNaN(opens) && opens - now <= 5 * 60000 && opens - now > -60000;
      }
      return false;
    });
    if (!needsPoll) return;
    pollTimer = window.setTimeout(() => {
      void loadExams(true);
    }, 15000);
  }

  async function refreshLinkedEmailsFromFirestore() {
    try {
      const stuDoc = await findStudentByRoll(student.rollNumber);
      if (!disposed && stuDoc && Array.isArray(stuDoc.linkedEmails)) {
        state.linkedEmails = stuDoc.linkedEmails;
        if (!state.active) paint();
      }
    } catch {
      // keep cached list if Firestore lookup fails
    }
  }

  async function loadExams(silent = false) {
    if (!token) {
      state.loadingExams = false;
      if (!state.active) paint();
      return;
    }
    if (!silent) {
      state.loadingExams = true;
      state.error = null;
      if (!state.active) paint();
    }
    try {
      const res = await gasCall('student/examinations', {}, { token });
      if (disposed) return;
      state.exams = res.data.exams || [];
    } catch (err) {
      if (disposed) return;
      if (!silent) state.error = err instanceof Error ? err.message : 'Could not load examinations.';
    } finally {
      if (!disposed) {
        state.loadingExams = false;
        if (!state.active) paint();
        scheduleExamPoll();
      }
    }
  }

  async function loadResults() {
    if (!token) {
      state.loadingResults = false;
      if (!state.active) paint();
      return;
    }
    state.loadingResults = true;
    state.error = null;
    if (!state.active) paint();
    try {
      const res = await gasCall('student/results', {}, { token });
      if (disposed) return;
      state.results = res.data.results || [];
    } catch (err) {
      if (disposed) return;
      state.error = err instanceof Error ? err.message : 'Could not load your results.';
    } finally {
      if (!disposed) {
        state.loadingResults = false;
        if (!state.active) paint();
      }
    }
  }

  function renderReceipt() {
    const r = state.receipt.data;
    const dup = state.receipt.duplicate;
    const pct = Math.max(0, Math.min(100, Number(r.percentage || 0)));
    const cats = Object.entries(r.categoryBreakdown || {});
    const local = getLocalIntegrity(r.submissionId, r.rollNumber, r.testId);
    const ps = getPortalSettings();
    const sneakUsed = r.sneakOuts != null ? Number(r.sneakOuts) || 0 : local ? Number(local.sneakOuts) || 0 : null;
    const sneakMax = Number(r.maxSneakOuts || local?.maxSneakOuts || ps.maxSneakOuts);
    const sneakLeft = sneakUsed != null ? Math.max(0, sneakMax - sneakUsed) : null;
    const submitReason = r.autoSubmitReason || local?.autoSubmitReason || 'MANUAL';
    const device = r.device || local?.device || '';
    const rEmail = r.contactEmail || local?.contactEmail || contactEmail || '';
    const rNet = r.network || local?.network || null;
    const sneakLog = Array.isArray(r.sneakLog) ? r.sneakLog : Array.isArray(local?.sneakLog) ? local.sneakLog : [];
    const ringTone = pct >= 70 ? '' : pct >= 40 ? 'warn' : 'err';

    return `
      <div class="receipt-wrap stack">
        <div class="flex flex-wrap items-center justify-between gap-2 no-print">
          <button type="button" class="btn-link muted inline-flex items-center gap-1" id="btn-receipt-back">
            ${ICONS.arrowLeft('icon-sm')} Back to Examinations
          </button>
          <div class="flex items-center gap-2">
            <button type="button" class="btn btn-secondary btn-xs" id="btn-download-receipt">
              ${ICONS.download('icon-sm')} Download .txt Receipt
            </button>
            <button type="button" class="btn btn-secondary btn-xs" id="btn-print-receipt">
              ${ICONS.printer('icon-sm')} Print / Save PDF
            </button>
          </div>
        </div>

        <section class="card card-pad">
          <div class="flex flex-wrap items-center justify-between gap-4" style="padding-bottom:20px;border-bottom:1px solid var(--border);">
            <div class="flex-1 min-w-0">
              <p class="text-xs fw-600 st-ok inline-flex items-center gap-1">
                ${ICONS.checkCircle('icon-sm')}
                ${dup ? 'Existing submission retrieved' : 'Submission recorded'} · <span style="color:var(--text-secondary)">${esc(r.submissionStatus)}</span>
              </p>
              <h1 style="font-size:24px;margin-top:8px;">${esc(r.testTitle || 'Examination Result Receipt')}</h1>
              <p class="text-sm text-muted mt-1">${esc(r.studentName)} · Roll ${esc(r.rollNumber)} · ${esc(formatIstDateTime(r.submittedAt))}</p>
              ${rEmail ? `<p class="verified-email-line">${ICONS.shieldCheck('icon-sm st-ok')} <span class="mono">${esc(rEmail)}</span></p>` : ''}
            </div>
            <div class="score-ring-wrap" aria-label="Score ${r.score} out of ${r.totalMarks} (${pct.toFixed(1)}%)">
              <svg class="score-ring-svg" viewBox="0 0 100 100" aria-hidden="true">
                <circle class="score-ring-bg" cx="50" cy="50" r="45"></circle>
                <circle class="score-ring-progress ${ringTone}" id="res-score-ring" cx="50" cy="50" r="45" data-pct="${pct}"></circle>
              </svg>
              <div class="score-ring-center">
                <span class="score-ring-pct" id="res-pct-num" data-target="${pct}">${pct.toFixed(1)}%</span>
                <span class="score-ring-sub" id="res-score-num" data-score="${r.score}" data-total="${r.totalMarks}">${r.score}/${r.totalMarks}</span>
              </div>
            </div>
          </div>

          <div class="grid-3" style="padding:20px 0;border-bottom:1px solid var(--border);">
            <div>
              <p class="text-xs text-muted">Correct</p>
              <p class="mono fw-700 st-ok tabular mt-1" style="font-size:22px;">${r.correctCount}</p>
            </div>
            <div>
              <p class="text-xs text-muted">Incorrect</p>
              <p class="mono fw-700 st-err tabular mt-1" style="font-size:22px;">${r.incorrectCount}</p>
            </div>
            <div>
              <p class="text-xs text-muted">Unanswered</p>
              <p class="mono fw-700 tabular mt-1" style="font-size:22px;">${r.unansweredCount}</p>
            </div>
          </div>

          ${
            sneakUsed != null || submitReason !== 'MANUAL' || device || rNet?.ip
              ? `<div class="summary-box grid-3 text-xs mt-5">
                  <div>
                    <div class="text-muted">Sneak-Outs</div>
                    <div class="mono fw-600 tabular mt-1 ${sneakLeft === 0 ? 'st-err' : sneakUsed > 0 ? 'st-warn' : ''}">${sneakUsed != null ? `${sneakUsed}/${sneakMax} (${sneakLeft} left)` : '—'}</div>
                  </div>
                  <div>
                    <div class="text-muted">Submitted Via</div>
                    <div class="mono mt-1">${esc(submitReason)}</div>
                  </div>
                  ${device ? `<div><div class="text-muted">Device</div><div class="mono mt-1">${esc(device)}</div></div>` : ''}
                  ${rNet?.ip ? `<div><div class="text-muted">Network</div><div class="mono mt-1 truncate" title="${esc(`${rNet.ip} · ${rNet.location}`)}">${esc(rNet.ip)}</div></div>` : ''}
                </div>`
              : ''
          }

          ${
            sneakLog.length > 0
              ? `<div class="mt-4">
                  <h2 class="text-sm fw-600">Sneak-Out Log</h2>
                  <ol class="sneak-log">${sneakLog.map((t) => `<li class="mono">${esc(formatSneakLogEntry(t))}</li>`).join('')}</ol>
                </div>`
              : ''
          }

          ${
            cats.length > 0
              ? `
            <div class="mt-5">
              <h2 class="text-sm fw-600">Category breakdown</h2>
              <ul class="cat-bar-list">
                ${cats
                  .map(([cat, s]) => {
                    const acc = s.total > 0 ? Math.round((s.correct / s.total) * 100) : 0;
                    return `<li class="cat-bar-row">
                      <div class="cat-bar-top">
                        <span class="fw-500">${esc(cat)}</span>
                        <span class="mono tabular fw-600">${s.correct} / ${s.total} <span class="text-muted fw-400">(${acc}%)</span></span>
                      </div>
                      <div class="cat-bar-track"><div class="cat-bar-fill" style="width:${acc}%;"></div></div>
                    </li>`;
                  })
                  .join('')}
              </ul>
            </div>`
              : ''
          }

          ${
            ps.strictNoAnswers
              ? `<div class="mt-5">
                  ${bannerHtml('info', 'For exam security, individual question answers and answer keys are withheld.', { title: 'Strict No-Answers Policy' })}
                </div>`
              : ''
          }

          <div class="flex flex-wrap justify-between gap-2 text-xs text-muted mt-6" style="padding-top:16px;border-top:1px solid var(--border);">
            <span class="mono tabular">Receipt ID: ${esc(r.submissionId)}</span>
            <span class="inline-flex items-center gap-1">${ICONS.clock('icon-sm')} Grading source: <span class="mono">${esc(r.gradingSource)}</span> · Verification: <span class="mono">${esc(r.verificationStatus)}</span></span>
          </div>
          <p class="vvmg-footer mt-4">${esc(ps.institutionName)} (${esc(ps.institutionShort)}) · ${esc(ps.developedBy)}</p>
        </section>
      </div>
    `;
  }

  function animateReceiptRing() {
    const ringEl = root.querySelector('#res-score-ring');
    const scoreEl = root.querySelector('#res-score-num');
    const pctEl = root.querySelector('#res-pct-num');
    if (!ringEl || !pctEl || !scoreEl) return;

    const pct = Number(ringEl.dataset.pct || 0);
    const targetScore = Number(scoreEl.dataset.score || 0);
    const totalMarks = Number(scoreEl.dataset.total || 0);
    const circumference = 283;
    const offset = circumference - (pct / 100) * circumference;

    window.requestAnimationFrame(() => {
      ringEl.style.strokeDashoffset = String(offset);
    });

    const durationMs = 680;
    const startTime = performance.now();
    const tick = (now) => {
      if (disposed || !state.receipt) return;
      const progress = Math.min(1, (now - startTime) / durationMs);
      const eased = 1 - Math.pow(1 - progress, 3);
      scoreEl.textContent = `${Math.round(targetScore * eased)}/${totalMarks}`;
      pctEl.textContent = `${(pct * eased).toFixed(progress < 1 ? 0 : 1)}%`;
      if (progress < 1) window.requestAnimationFrame(tick);
    };
    window.requestAnimationFrame(tick);
  }

  function renderPaletteHtml(ex) {
    const questions = ex.bundle.questions;
    const answered = questions.filter((q) => (ex.answers[q.number] || '').trim()).length;
    const filtered = questions
      .map((q, idx) => ({ q, idx }))
      .filter(({ q }) => {
        const isAns = Boolean((ex.answers[q.number] || '').trim());
        const isMark = ex.marked.has(q.number);
        if (ex.filter === 'unanswered') return !isAns;
        if (ex.filter === 'marked') return isMark;
        return true;
      });

    return `
      <div class="stack-sm">
        <div class="flex items-center justify-between">
          <h2 class="text-sm fw-600">Question palette</h2>
          <span class="mono text-xs text-muted tabular">${answered}/${questions.length}</span>
        </div>
        <div class="segmented cols-3">
          ${[
            ['all', 'All'],
            ['unanswered', 'Blank'],
            ['marked', 'Marked'],
          ]
            .map(
              ([val, label]) =>
                `<button type="button" class="seg-btn ${ex.filter === val ? 'active' : ''}" data-pal-filter="${val}">${label}</button>`,
            )
            .join('')}
        </div>
        <div class="palette-grid">
          ${
            filtered.length === 0
              ? `<div style="grid-column:1/-1;padding:18px 0;" class="text-center text-xs text-muted">No questions match this filter.</div>`
              : filtered
                  .map(({ q, idx }) => {
                    const isAns = Boolean((ex.answers[q.number] || '').trim());
                    const isMark = ex.marked.has(q.number);
                    const cls =
                      idx === ex.idx
                        ? 'current'
                        : isMark && isAns
                          ? 'marked-answered'
                          : isMark
                            ? 'marked'
                            : isAns
                              ? 'answered'
                              : '';
                    return `<button type="button" class="pal-btn ${cls}" data-jump="${idx}">${q.number}</button>`;
                  })
                  .join('')
          }
        </div>
        <div class="palette-legend">
          <span><i class="legend-dot current"></i>Current</span>
          <span><i class="legend-dot answered"></i>Answered</span>
          <span><i class="legend-dot marked"></i>Marked</span>
          <span><i class="legend-dot marked-answered"></i>Ans + Mark</span>
          <span><i class="legend-dot"></i>Unanswered</span>
        </div>
      </div>
    `;
  }

  function openConfirmSubmit() {
    const ex = state.active;
    if (!ex) return;
    const total = ex.bundle.questions.length;
    const answered = ex.bundle.questions.filter((q) => (ex.answers[q.number] || '').trim()).length;
    const blank = total - answered;
    const marked = ex.marked.size;

    openModal({
      title: 'Confirm examination submission',
      description: 'Once submitted, your answers cannot be changed.',
      bodyHtml: `
        <div class="summary-box grid-3 text-center">
          <div><div class="text-xs text-muted">Answered</div><div class="mono fw-700 st-ok mt-1" style="font-size:20px;">${answered}</div></div>
          <div><div class="text-xs text-muted">Unanswered</div><div class="mono fw-700 mt-1" style="font-size:20px;">${blank}</div></div>
          <div><div class="text-xs text-muted">Marked</div><div class="mono fw-700 st-warn mt-1" style="font-size:20px;">${marked}</div></div>
        </div>
        ${blank > 0 ? `<p class="flex items-start gap-2 text-sm st-warn mt-4">${ICONS.alertTriangle()} You still have ${blank} unanswered ${blank === 1 ? 'question' : 'questions'}.</p>` : ''}
        <div class="modal-foot">
          <button type="button" class="btn btn-secondary" data-close-confirm>Continue Exam</button>
          <button type="button" class="btn btn-danger" id="btn-final-submit">Submit Final Answers</button>
        </div>
      `,
      onMount(mRoot, close) {
        mRoot.querySelector('[data-close-confirm]')?.addEventListener('click', close);
        mRoot.querySelector('#btn-final-submit')?.addEventListener('click', () => {
          close();
          void performSubmit();
        });
      },
    });
  }

  async function performSubmit(reason = 'MANUAL') {
    const ex = state.active;
    if (!ex || submitLocked) return;
    submitLocked = true;
    ex.submitting = true;
    ex.submitError = null;
    paint();

    try {
      const graded = gradeExamInMemory(ex.bundle.questions, ex.bundle.answerKey, ex.answers);
      const diagnostics = collectDeviceDiagnostics();
      let network = cachedNetwork;
      if (!network && networkPromise) {
        try {
          network = await Promise.race([
            networkPromise,
            new Promise((resolve) => window.setTimeout(() => resolve(null), 600)),
          ]);
        } catch {
          network = null;
        }
      }
      const finalLog = sneakTracker ? sneakTracker.getLog() : Array.isArray(ex.sneakLog) ? [...ex.sneakLog] : [];
      const res = await gasCall(
        'student/examinations/submit',
        {
          attemptId: ex.attempt.attemptId,
          publicationId: ex.attempt.publication.publicationId,
          score: graded.score,
          total: graded.total,
          correctCount: graded.correctCount,
          incorrectCount: graded.incorrectCount,
          unansweredCount: graded.unansweredCount,
          categoryBreakdown: graded.categoryBreakdown,
          sneakOuts: ex.tabSwitches || 0,
          maxSneakOuts: ex.maxSneakOuts || getPortalSettings().maxSneakOuts,
          autoSubmitReason: reason,
          contactEmail,
          device: deviceInfo,
          network,
          sneakLog: finalLog,
        },
        { token },
      );
      clearAttemptDraft(ex.attempt.attemptId);
      clearExamListeners();
      const maxSneak = ex.maxSneakOuts || getPortalSettings().maxSneakOuts;
      const sneakUsed = ex.tabSwitches || 0;
      const receiptBase = res.data.receipt || {};
      recordLocalIntegrity({
        submissionId: receiptBase.submissionId || '',
        rollNumber: student.rollNumber,
        testId: receiptBase.testId || ex.attempt.testId || '',
        sneakOuts: sneakUsed,
        maxSneakOuts: maxSneak,
        sneakLog: finalLog,
        autoSubmitReason: reason,
        device: deviceInfo,
        contactEmail,
        googleDisplayName,
        diagnostics,
        network,
      });
      lockLocalAttempt(ex.scheduleId, student.rollNumber);
      playSubmit();
      const title = ex.title;
      state.active = null;
      if (res.data.receipt) {
        state.receipt = {
          data: {
            ...res.data.receipt,
            testTitle: title,
            sneakOuts: sneakUsed,
            maxSneakOuts: maxSneak,
            sneakLog: finalLog,
            autoSubmitReason: reason,
            device: deviceInfo,
            contactEmail,
            network,
          },
          duplicate: res.data.duplicate,
        };
      }
      paint();
      void loadExams();
      void loadResults();
    } catch (err) {
      submitLocked = false;
      ex.submitting = false;
      ex.submitError =
        err instanceof Error
          ? err.message
          : 'Failed to submit examination. Your answers are preserved — please retry.';
      paint();
    }
  }

  function startExamListeners() {
    clearExamListeners();
    autoSubmitted = false;
    submitLocked = false;
    devToolsStrikes = 0;

    const exStart = state.active;
    if (!exStart) return;

    // Collect HTTPS-safe network telemetry asynchronously in the background
    void ensureNetworkTelemetry();

    const psLive = getPortalSettings();
    sneakTracker = new SneakOutTracker({
      initialCount: exStart.tabSwitches || 0,
      initialLog: exStart.sneakLog || [],
      max: exStart.maxSneakOuts || psLive.maxSneakOuts,
      onUpdate({ count, log, justLeft }) {
        const ex = state.active;
        if (!ex) return;
        ex.tabSwitches = count;
        ex.sneakLog = log;
        saveAttemptDraft(ex.attempt.attemptId, ex.answers, Array.from(ex.marked), count);
        if (justLeft) playWarning();
        if (!disposed && state.active) paint();
      },
      onMaxReached(log) {
        const ex = state.active;
        if (!ex || submitLocked || autoSubmitted) return;
        ex.sneakLog = log;
        autoSubmitted = true;
        paint();
        void performSubmit('SNEAK_OUT_LIMIT');
      },
    });

    const updateTimer = () => {
      const ex = state.active;
      if (!ex) return;
      const left = Math.max(0, Math.floor((Date.parse(ex.attempt.deadlineAt) - getServerNowMs()) / 1000));
      const box = root.querySelector('#exam-timer-box');
      if (box) {
        box.textContent = formatDurationSeconds(left);
        box.classList.toggle('crit', left <= 300);
        box.classList.toggle('warn', left > 300 && left <= 900);
      }
      if (left <= 0 && !autoSubmitted) {
        autoSubmitted = true;
        void performSubmit('TIMER');
      }
    };
    timerId = window.setInterval(updateTimer, 1000);

    // Docked DevTools dimension heuristic on Linux desktop (2 consecutive strikes)
    if (psLive.devtoolsHeuristic && osStatus.osName === 'Linux') {
      devToolsInterval = window.setInterval(() => {
        if (!state.active || submitLocked || autoSubmitted) return;
        const wDiff = Math.abs((window.outerWidth || 0) - (window.innerWidth || 0));
        const hDiff = Math.abs((window.outerHeight || 0) - (window.innerHeight || 0));
        if (wDiff > 160 || hDiff > 160) {
          devToolsStrikes += 1;
          if (devToolsStrikes >= 2) {
            try {
              window.sessionStorage.setItem(
                'last_violation_meta',
                JSON.stringify({
                  trigger: 'Docked DevTools Dimension Heuristic',
                  studentName: student.name,
                  rollNumber: student.rollNumber,
                  contactEmail,
                  timestamp: new Date().toISOString(),
                }),
              );
            } catch {
              // ignore storage errors
            }
            window.location.replace('./warning.html?reason=devtools&trigger=Dimension+Heuristic');
          }
        } else {
          devToolsStrikes = 0;
        }
      }, 1500);
    }

    visHandler = () => {
      if (submitLocked || autoSubmitted || !state.active) return;
      if (document.hidden) sneakTracker?.recordLeave('Tab Hidden');
      else sneakTracker?.recordReturn();
    };
    document.addEventListener('visibilitychange', visHandler);

    blurHandler = () => {
      if (submitLocked || autoSubmitted || !state.active) return;
      // Ignore blur if focus moved inside the same document
      if (!document.hasFocus()) sneakTracker?.recordLeave('Window Blur');
    };
    window.addEventListener('blur', blurHandler);

    focusHandler = () => {
      if (submitLocked || autoSubmitted || !state.active) return;
      sneakTracker?.recordReturn();
    };
    window.addEventListener('focus', focusHandler);

    pageHideHandler = () => {
      if (submitLocked || autoSubmitted || !state.active) return;
      sneakTracker?.recordLeave('Page Hide');
    };
    window.addEventListener('pagehide', pageHideHandler);

    unloadHandler = (e) => {
      if (!submitLocked && state.active) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', unloadHandler);

    fsHandler = () => {
      if (!disposed && state.active) {
        const fsBtn = root.querySelector('[data-toggle-fs]');
        if (fsBtn) {
          const isFs = Boolean(document.fullscreenElement);
          fsBtn.innerHTML = isFs ? ICONS.minimize('icon-sm') : ICONS.maximize('icon-sm');
          fsBtn.setAttribute('aria-label', isFs ? 'Exit fullscreen' : 'Enter fullscreen');
        }
      }
    };
    document.addEventListener('fullscreenchange', fsHandler);

    if (psLive.shortcutBlocker) {
      shortcutCleanup = installShortcutBlocker((msg) => showBlockedToast(msg));
    }

    keyHandler = (e) => {
      const ex = state.active;
      if (!ex) return;
      const tag = e.target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (document.querySelector('#modal-root .modal-backdrop')) return;
      if (e.key === 'ArrowRight' && ex.idx < ex.bundle.questions.length - 1) {
        ex.idx += 1;
        playTick();
        paint();
      } else if (e.key === 'ArrowLeft' && ex.idx > 0) {
        ex.idx -= 1;
        playTick();
        paint();
      } else {
        const q = ex.bundle.questions[ex.idx];
        const l = e.key.toLowerCase();
        if (q.type === 'mcq' && ['a', 'b', 'c', 'd'].includes(l) && q.options[l]) {
          ex.answers[q.number] = l;
          saveAttemptDraft(ex.attempt.attemptId, ex.answers, Array.from(ex.marked));
          playSelect();
          checkAnswerMilestones(ex);
          paint();
        }
      }
    };
    window.addEventListener('keydown', keyHandler);
  }

  function paintExamWorkspace() {
    const ex = state.active;
    const questions = ex.bundle.questions;
    const q = questions[ex.idx];
    const answered = questions.filter((item) => (ex.answers[item.number] || '').trim()).length;
    const pct = questions.length ? Math.round((answered / questions.length) * 100) : 0;
    const left = Math.max(0, Math.floor((Date.parse(ex.attempt.deadlineAt) - getServerNowMs()) / 1000));
    const timerCls = left <= 300 ? 'crit' : left <= 900 ? 'warn' : '';
    const curAns = ex.answers[q.number] || '';
    const isMarked = ex.marked.has(q.number);
    const options = Object.entries(q.options || {}).sort(([a], [b]) => a.localeCompare(b));

    const maxSneak = ex.maxSneakOuts || getPortalSettings().maxSneakOuts;
    const sneakLeft = Math.max(0, maxSneak - ex.tabSwitches);
    const sneakCls = sneakLeft <= 0 ? 'crit' : sneakLeft === 1 ? 'warn' : '';

    root.innerHTML = `
      <div class="portal-shell">
        <header class="exam-header">
          <div class="exam-header-inner">
            <div class="flex-1 min-w-0">
              <div class="truncate fw-700" style="font-family:var(--font-display);font-size:15px;">${esc(ex.title)}</div>
              <div class="text-xs text-muted truncate tabular">Roll ${esc(student.rollNumber)} · ${answered} of ${questions.length} answered (${pct}%)</div>
            </div>
            <div class="flex items-center gap-2 shrink-0">
              ${utilityTogglesHtml({ includeFullscreen: true })}
              <div class="sneak-box ${sneakCls}" aria-live="polite" title="Sneak-outs remaining before auto-submit">
                ${ICONS.alertCircle('icon-sm')}
                <span id="exam-sneak-left">${sneakLeft} left</span>
              </div>
              <div class="timer-box ${timerCls}" aria-live="polite">
                ${ICONS.clock('icon-sm')}
                <span id="exam-timer-box">${formatDurationSeconds(left)}</span>
              </div>
              <button type="button" class="btn btn-danger btn-xs btn-submit-header" id="btn-header-submit" ${ex.submitting ? 'disabled' : ''}>
                ${ICONS.send('icon-sm')} Submit
              </button>
            </div>
          </div>
          <div class="exam-progress-track"><div class="exam-progress-fill" style="width:${pct}%"></div></div>
        </header>

        <main class="exam-layout">
          <section>
            <div class="stack-sm mb-4">
              ${ex.submitError ? bannerHtml('error', `${esc(ex.submitError)} <button type="button" class="btn-link err" id="btn-retry-submit">Retry now</button>`, { title: 'Submission failed' }) : ''}
              ${
                ex.tabSwitches > 0
                  ? bannerHtml(
                      sneakLeft <= 0 ? 'error' : 'warning',
                      sneakLeft <= 0
                        ? `Sneak-out limit reached (${ex.tabSwitches}/${maxSneak}). Submitting your examination automatically…`
                        : `Sneak-out detected (${ex.tabSwitches}/${maxSneak}) — <strong>${sneakLeft} sneak-out${sneakLeft === 1 ? '' : 's'} left</strong>. Leaving this tab again will bring you closer to auto-submit.`,
                    )
                  : ''
              }
            </div>

            <article class="card card-pad">
              <div class="question-meta">
                <p class="text-xs text-muted tabular">
                  <strong style="color:var(--text)">Question ${ex.idx + 1} of ${questions.length}</strong> · ${esc(q.category)} · ${q.type === 'fillup' ? 'Fill in the blank' : 'Multiple choice'}
                </p>
                <div class="flex items-center gap-1">
                  <button type="button" class="btn btn-ghost btn-xs" id="btn-font-dec" aria-label="Decrease text size" title="Decrease text size">A-</button>
                  <span class="mono text-xs text-muted tabular" style="padding:0 4px;">${Math.round(ex.fontScale * 100)}%</span>
                  <button type="button" class="btn btn-ghost btn-xs" id="btn-font-inc" aria-label="Increase text size" title="Increase text size">A+</button>
                  <button type="button" class="btn btn-ghost btn-xs" id="btn-clear-ans" ${!curAns ? 'disabled' : ''}>Clear</button>
                </div>
              </div>

              <div class="question-stem" style="font-size:${ex.fontScale * 17}px;">${esc(q.stem)}</div>

              ${
                q.type === 'mcq'
                  ? `<div class="options-list" role="radiogroup" aria-label="Answer options">
                      ${options
                        .map(([letter, text]) => {
                          const sel = curAns === letter;
                          return `<button type="button" role="radio" aria-checked="${sel}" class="option-btn ${sel ? 'selected' : ''}" data-opt="${esc(letter)}">
                            <span class="option-key">${esc(letter)}</span>
                            <span style="font-size:${ex.fontScale * 15}px;line-height:1.45;">${esc(text)}</span>
                          </button>`;
                        })
                        .join('')}
                    </div>`
                  : `<div class="mt-6">
                      <label class="field-label" for="fill-input">Type your answer</label>
                      <input class="input" id="fill-input" type="text" value="${esc(curAns)}" placeholder="Enter your answer here" />
                    </div>`
              }

              <details class="scratchpad">
                <summary>Scratchpad (in-memory only, cleared on submit)</summary>
                <textarea class="textarea mt-2" rows="3" id="scratchpad-input" placeholder="Rough notes for this question…">${esc(ex.scratchpads[q.number] || '')}</textarea>
              </details>
            </article>

            <div class="exam-nav-desktop">
              <button type="button" class="btn btn-secondary" id="btn-prev" ${ex.idx === 0 ? 'disabled' : ''}>${ICONS.chevronLeft()} Previous</button>
              <button type="button" class="btn ${isMarked ? '' : 'btn-secondary'}" style="${isMarked ? 'background:var(--warn-bg);border-color:var(--warn-border);color:var(--warn);' : ''}" id="btn-mark">
                ${ICONS.flag()} ${isMarked ? 'Marked for Review' : 'Mark for Review'}
              </button>
              ${
                ex.idx < questions.length - 1
                  ? `<button type="button" class="btn btn-primary" id="btn-next">Next ${ICONS.chevronRight()}</button>`
                  : `<button type="button" class="btn btn-danger" id="btn-finish" ${ex.submitting ? 'disabled' : ''}>${ICONS.send()} Finish &amp; Submit</button>`
              }
            </div>
          </section>

          <aside class="exam-sidebar">
            <div class="card card-pad-sm exam-sidebar-sticky">
              ${renderPaletteHtml(ex)}
              <button type="button" class="btn btn-ghost w-full mt-4" id="btn-exit-lobby">Return to Lobby (timer continues)</button>
            </div>
          </aside>
        </main>

        <nav class="exam-nav-mobile">
          <button type="button" class="btn btn-secondary btn-xs" id="m-prev" ${ex.idx === 0 ? 'disabled' : ''}>Prev</button>
          <button type="button" class="btn btn-secondary btn-xs" style="${isMarked ? 'background:var(--warn-bg);border-color:var(--warn-border);color:var(--warn);' : ''}" id="m-mark">${ICONS.flag('icon-sm')} Mark</button>
          <button type="button" class="btn btn-secondary btn-xs" id="m-grid">${ICONS.grid('icon-sm')} Grid</button>
          ${
            ex.idx < questions.length - 1
              ? `<button type="button" class="btn btn-primary btn-xs" id="m-next">Next</button>`
              : `<button type="button" class="btn btn-danger btn-xs" id="m-finish">Submit</button>`
          }
        </nav>

        <div id="mobile-drawer-host"></div>
        ${ex.blockedToast ? `<div class="exam-toast" id="exam-toast" role="status" aria-live="polite">${esc(ex.blockedToast)}</div>` : ''}
      </div>
    `;

    bindUtilityToggles();
    root.querySelector('#btn-header-submit')?.addEventListener('click', openConfirmSubmit);
    root.querySelector('#btn-finish')?.addEventListener('click', openConfirmSubmit);
    root.querySelector('#m-finish')?.addEventListener('click', openConfirmSubmit);
    root.querySelector('#btn-retry-submit')?.addEventListener('click', () => void performSubmit());

    root.querySelector('#btn-font-dec')?.addEventListener('click', () => {
      ex.fontScale = Math.max(0.85, Number((ex.fontScale - 0.1).toFixed(2)));
      paint();
    });
    root.querySelector('#btn-font-inc')?.addEventListener('click', () => {
      ex.fontScale = Math.min(1.4, Number((ex.fontScale + 0.1).toFixed(2)));
      paint();
    });
    root.querySelector('#btn-clear-ans')?.addEventListener('click', () => {
      delete ex.answers[q.number];
      saveAttemptDraft(ex.attempt.attemptId, ex.answers, Array.from(ex.marked));
      playTick();
      paint();
    });

    root.querySelectorAll('[data-opt]').forEach((btn) => {
      btn.addEventListener('click', () => {
        ex.answers[q.number] = btn.dataset.opt;
        saveAttemptDraft(ex.attempt.attemptId, ex.answers, Array.from(ex.marked));
        playSelect();
        checkAnswerMilestones(ex);
        paint();
      });
    });

    root.querySelector('#fill-input')?.addEventListener('input', (e) => {
      const val = e.target.value;
      if (val) ex.answers[q.number] = val;
      else delete ex.answers[q.number];
      saveAttemptDraft(ex.attempt.attemptId, ex.answers, Array.from(ex.marked));
    });

    root.querySelector('#scratchpad-input')?.addEventListener('input', (e) => {
      ex.scratchpads[q.number] = e.target.value;
    });

    const toggleMark = () => {
      if (ex.marked.has(q.number)) ex.marked.delete(q.number);
      else ex.marked.add(q.number);
      saveAttemptDraft(ex.attempt.attemptId, ex.answers, Array.from(ex.marked));
      playMark();
      paint();
    };
    root.querySelector('#btn-mark')?.addEventListener('click', toggleMark);
    root.querySelector('#m-mark')?.addEventListener('click', toggleMark);

    const prev = () => { if (ex.idx > 0) { ex.idx -= 1; playTick(); paint(); } };
    const next = () => { if (ex.idx < questions.length - 1) { ex.idx += 1; playTick(); paint(); } };
    root.querySelector('#btn-prev')?.addEventListener('click', prev);
    root.querySelector('#m-prev')?.addEventListener('click', prev);
    root.querySelector('#btn-next')?.addEventListener('click', next);
    root.querySelector('#m-next')?.addEventListener('click', next);

    root.querySelector('#btn-exit-lobby')?.addEventListener('click', () => {
      clearExamListeners();
      state.active = null;
      paint();
      void loadExams();
    });

    const bindPalette = (container) => {
      container.querySelectorAll('[data-pal-filter]').forEach((btn) => {
        btn.addEventListener('click', () => {
          ex.filter = btn.dataset.palFilter;
          paint();
        });
      });
      container.querySelectorAll('[data-jump]').forEach((btn) => {
        btn.addEventListener('click', () => {
          ex.idx = Number(btn.dataset.jump);
          paint();
        });
      });
    };
    bindPalette(root);

    root.querySelector('#m-grid')?.addEventListener('click', () => {
      const host = root.querySelector('#mobile-drawer-host');
      if (!host) return;
      host.innerHTML = `
        <div class="drawer-bottom" id="m-drawer-bg">
          <div class="drawer-bottom-panel">
            <div class="flex justify-end mb-4">
              <button type="button" class="btn-link muted inline-flex items-center gap-1" id="m-drawer-close">${ICONS.x('icon-sm')} Close</button>
            </div>
            ${renderPaletteHtml(ex)}
            <button type="button" class="btn btn-danger w-full mt-4" id="m-drawer-submit">Submit Examination</button>
          </div>
        </div>
      `;
      const close = () => { host.innerHTML = ''; };
      host.querySelector('#m-drawer-bg')?.addEventListener('click', (e) => {
        if (e.target.id === 'm-drawer-bg') close();
      });
      host.querySelector('#m-drawer-close')?.addEventListener('click', close);
      host.querySelector('#m-drawer-submit')?.addEventListener('click', () => {
        close();
        openConfirmSubmit();
      });
      host.querySelectorAll('[data-pal-filter]').forEach((btn) => {
        btn.addEventListener('click', () => {
          ex.filter = btn.dataset.palFilter;
          close();
          paint();
        });
      });
      host.querySelectorAll('[data-jump]').forEach((btn) => {
        btn.addEventListener('click', () => {
          ex.idx = Number(btn.dataset.jump);
          close();
          paint();
        });
      });
    });
  }

  function openInstructions(exam) {
    state.lobbyExam = exam;
    state.lobbyError = '';
    state.lobbyStarting = false;
    paint();
  }

  function paintLobby() {
    const ps = getPortalSettings();
    const exam = state.lobbyExam;
    const effMaxSneak = Number(exam.maxSneakOuts) || ps.maxSneakOuts;
    const strategy = [
      'Read each question carefully before selecting your option or typing your answer.',
      'Your countdown timer is anchored to the server deadline and runs continuously.',
      'Use Mark for Review and the Question Palette to revisit tricky questions before submitting.',
      'Your answers are auto-saved on this device during the attempt.',
      'Click Submit Examination once finished — the test also auto-submits when time reaches 00:00.',
    ];

    root.innerHTML = `
      <div class="portal-shell">
        <header class="topbar">
          <div class="topbar-inner">
            <span class="brand"><span class="brand-mark" aria-hidden="true">${ICONS.crest('icon-sm')}</span><span>${esc(ps.institutionName)} (${esc(ps.institutionShort)})</span></span>
            <div class="flex items-center gap-2">
              ${utilityTogglesHtml()}
              <button type="button" class="btn btn-ghost btn-xs" id="btn-lobby-back">Back to Examinations</button>
            </div>
          </div>
        </header>
        <main class="vvmg-lobby">
          <section class="card card-pad stack">
            <div class="vvmg-lobby-head">
              <div class="min-w-0">
                <div class="flex flex-wrap items-center gap-3">
                  <span class="brand-badge">Ready to Begin</span>
                  <span class="os-badge ${osStatus.allowed ? 'ok' : 'warn'}">
                    ${osStatus.allowed ? ICONS.shieldCheck('icon-sm') : ICONS.alertTriangle('icon-sm')}
                    ${esc(osStatus.osName)}${osStatus.allowed ? ' · Verified OS' : ' · Desktop Mode'}
                  </span>
                </div>
                <h1 class="vvmg-lobby-title">${esc(exam.title)}</h1>
                <p class="text-sm text-muted mt-1">${esc(student.name)} · Roll ${esc(student.rollNumber)} · Closes ${esc(formatIstDateTime(exam.closesAt))} IST</p>
                ${contactEmail ? `<p class="verified-email-line">${ICONS.shieldCheck('icon-sm st-ok')} <span class="mono">${esc(contactEmail)}</span></p>` : ''}
              </div>
              <button type="button" class="btn btn-ghost btn-xs" id="btn-logout">${ICONS.logout('icon-sm')} Sign Out</button>
            </div>

            <div class="stats-grid">
              <div class="stat-box">
                <span class="stat-label">Questions</span>
                <strong class="stat-value tabular">${exam.publication?.questionCount ?? '—'}</strong>
              </div>
              <div class="stat-box">
                <span class="stat-label">Time Limit</span>
                <strong class="stat-value tabular">${exam.durationMin} min</strong>
              </div>
              <div class="stat-box">
                <span class="stat-label">Max Sneak-Outs</span>
                <strong class="stat-value tabular">${effMaxSneak}</strong>
              </div>
            </div>

            ${ps.defaultStrategyNote ? bannerHtml('info', esc(ps.defaultStrategyNote), { title: 'Notice from Administration' }) : ''}

            <div class="strategy-box">
              <h2>Exam Strategy &amp; Instructions</h2>
              ${exam.instructions ? `<p class="text-sm mt-2" style="color:var(--text-secondary);line-height:1.55;">${esc(exam.instructions)}</p>` : ''}
              <ol class="strategy-list">${strategy.map((line) => `<li>${esc(line)}</li>`).join('')}</ol>
            </div>

            <div class="rules-notice">
              <strong>Integrity Rules:</strong> You have <strong>${effMaxSneak} sneak-out(s)</strong> allowed. Switching tabs, blurring the window, or minimizing deducts one — at <strong>0 left</strong>, your exam submits automatically.
            </div>

            ${state.lobbyError ? bannerHtml('error', esc(state.lobbyError)) : ''}

            <button type="button" class="btn btn-primary btn-lg btn-block" id="btn-launch-exam" ${state.lobbyStarting ? 'disabled' : ''}>
              ${state.lobbyStarting ? 'Verifying & Starting…' : exam.state === 'IN_PROGRESS' ? 'Resume Examination' : 'Start Examination'}
            </button>

            <footer class="vvmg-footer">
              ${esc(ps.institutionName)} (${esc(ps.institutionShort)}) · ${esc(ps.developedBy)} · <span class="mono">${esc(deviceInfo)}</span>
            </footer>
          </section>
        </main>
      </div>
    `;

    bindUtilityToggles();
    root.querySelector('#btn-logout')?.addEventListener('click', () => void ctx.logout());
    root.querySelector('#btn-lobby-back')?.addEventListener('click', () => {
      state.lobbyExam = null;
      state.lobbyError = '';
      paint();
    });
    root.querySelector('#btn-launch-exam')?.addEventListener('click', async () => {
      state.lobbyStarting = true;
      state.lobbyError = '';
      paint();
      try {
        const startRes = await gasCall(
          'student/examinations/start',
          { scheduleId: exam.scheduleId },
          { token },
        );
        const bundle = await fetchAndVerifyExamBundle(startRes.data.publication, {
          token,
          attemptId: startRes.data.attemptId,
          fetchBundle: async (attemptId, tok) => {
            const br = await gasCall('student/examinations/bundle', { attemptId }, { token: tok });
            return br.data;
          },
        });
        const draft = loadAttemptDraft(startRes.data.attemptId);
        state.lobbyExam = null;
        state.lobbyStarting = false;
        const maxSneakOuts = Number(exam.maxSneakOuts) || ps.maxSneakOuts;
        state.active = {
          scheduleId: exam.scheduleId,
          title: exam.title || bundle.title,
          attempt: startRes.data,
          bundle,
          idx: 0,
          answers: draft.answers,
          marked: new Set(draft.marked),
          scratchpads: {},
          fontScale: 1,
          filter: 'all',
          tabSwitches: draft.tabSwitches || 0,
          maxSneakOuts,
          sneakLog: [],
          blockedToast: '',
          submitError: null,
          submitting: false,
          milestone50: false,
          milestone100: false,
        };
        playStart();
        startExamListeners();
        paint();
      } catch (err) {
        state.lobbyStarting = false;
        state.lobbyError = err instanceof Error ? err.message : 'Could not start examination.';
        paint();
      }
    });
  }

  function paint() {
    if (disposed) return;
    if (state.active) {
      paintExamWorkspace();
      return;
    }
    if (state.lobbyExam) {
      paintLobby();
      return;
    }

    const isExams = state.tab === 'exams';

    let bodyContent = '';
    if (state.receipt) {
      bodyContent = renderReceipt();
    } else {
      const header = pageHeaderHtml({
        kicker: `${student.name} · Roll ${student.rollNumber}${contactEmail ? ` · ${contactEmail}` : ''}`,
        title: isExams ? 'Examinations' : 'My Results',
        description: isExams
          ? 'Available, in-progress, and upcoming examinations scheduled by your teachers.'
          : 'Your recorded examination submissions and score receipts.',
        actionsHtml: `<button type="button" class="btn btn-secondary btn-xs" id="btn-stu-refresh">${ICONS.refresh((isExams ? state.loadingExams : state.loadingResults) ? 'icon-sm spin' : 'icon-sm')} Refresh</button>`,
      });

      let mainArea = '';
      if (!token) {
        mainArea = `
          <section class="card card-pad stack-sm" style="max-width:520px;">
            <div>
              <h2 style="font-size:17px;">Connect Exam Engine (Apps Script)</h2>
              <p class="text-sm text-muted mt-1">
                You are signed in via Firebase${contactEmail ? ` (<span class="mono">${esc(contactEmail)}</span>)` : ''}. Enter your student password once to unlock live examinations and score receipts.
              </p>
            </div>
            ${state.bridgeError ? bannerHtml('error', esc(state.bridgeError)) : ''}
            <form id="stu-bridge-form" class="stack-sm">
              <div>
                <label class="field-label" for="stu-bridge-pw">Student Password (Roll ${esc(student.rollNumber)})</label>
                <input class="input" id="stu-bridge-pw" name="password" type="password" autocomplete="current-password" required placeholder="Enter your student password" />
              </div>
              <div class="flex items-center justify-between gap-2">
                <span class="text-xs text-muted">Encrypted on this session only</span>
                <button type="submit" class="btn btn-primary btn-xs" ${state.bridgeBusy ? 'disabled' : ''}>
                  ${state.bridgeBusy ? 'Connecting…' : 'Connect Exam Engine'}
                </button>
              </div>
            </form>
          </section>
        `;
      } else if (isExams) {
        if (state.loadingExams) mainArea = loadingRowsHtml(4);
        else if (state.exams.length === 0) {
          mainArea = emptyStateHtml(
            'No examinations scheduled',
            'When your teacher schedules an examination window, it will appear here automatically.',
            `<button type="button" class="btn btn-secondary" id="btn-empty-check">Check again</button>`,
          );
        } else {
          mainArea = `<div class="exam-list">
            ${state.exams
              .map(
                (exam) => {
                  const localLocked = exam.state !== 'SUBMITTED' && isLocalAttemptLocked(exam.scheduleId, student.rollNumber);
                  return `
              <div class="exam-row">
                <div class="flex-1 min-w-0">
                  <p class="text-xs fw-500 text-muted">
                    <span class="${statusClass(localLocked ? 'SUBMITTED' : exam.state)} fw-600">${esc(localLocked ? 'Submitted' : exam.state)}</span> · <span class="tabular">${exam.durationMin} min</span>${exam.publication?.questionCount ? ` · <span class="tabular">${exam.publication.questionCount} questions</span>` : ''}
                  </p>
                  <h2 style="font-size:17px;margin-top:4px;">${esc(exam.title)}</h2>
                  <p class="text-xs text-muted tabular mt-1">Window: ${esc(formatIstDateTime(exam.opensAt))} to ${esc(formatIstDateTime(exam.closesAt))}</p>
                  ${localLocked ? `<p class="text-xs mt-1" style="color:var(--text-secondary);">Attempt already submitted on this device — syncing status.</p>` : exam.reason && !exam.eligible ? `<p class="text-xs mt-1" style="color:var(--text-secondary);">${esc(exam.reason)}</p>` : ''}
                </div>
                <div class="shrink-0">
                  ${
                    localLocked || exam.state === 'SUBMITTED'
                      ? `<button type="button" class="btn btn-secondary btn-xs" data-goto-results>View Results</button>`
                      : exam.eligible
                        ? `<button type="button" class="btn btn-primary" data-open-exam="${esc(exam.scheduleId)}">${ICONS.play('icon-sm')} ${exam.state === 'IN_PROGRESS' ? 'Resume Exam' : 'Review & Start'}</button>`
                        : `<span class="text-xs text-muted">Not open</span>`
                  }
                </div>
              </div>`;
                },
              )
              .join('')}
          </div>`;
        }
      } else {
        if (state.loadingResults) mainArea = loadingRowsHtml(4);
        else if (state.results.length === 0) {
          mainArea = emptyStateHtml(
            'No results recorded yet',
            'Completed examination score receipts will appear here after submission.',
          );
        } else {
          mainArea = `<div class="table-wrap"><div class="table-scroll">
            <table class="data-table">
              <thead>
                <tr>
                  <th>Examination</th>
                  <th>Submitted (IST)</th>
                  <th class="text-right">Score</th>
                  <th class="text-right">Percentage</th>
                  <th>Status</th>
                  <th class="text-right">Receipt</th>
                </tr>
              </thead>
              <tbody>
                ${state.results
                  .map(
                    (r) => `<tr>
                      <td class="fw-500">${esc(r.testTitle || r.testId)}</td>
                      <td class="text-xs text-muted tabular">${esc(formatIstDateTime(r.submittedAt))}</td>
                      <td class="text-right mono tabular">${r.score}/${r.totalMarks}</td>
                      <td class="text-right mono fw-600 tabular">${Number(r.percentage).toFixed(1)}%</td>
                      <td class="text-xs"><span class="${statusClass(r.submissionStatus)} fw-600">${esc(r.submissionStatus)}</span> · <span class="text-muted">${esc(r.verificationStatus)}</span></td>
                      <td class="text-right"><button type="button" class="btn-link" data-open-receipt="${esc(r.submissionId)}">Open</button></td>
                    </tr>`,
                  )
                  .join('')}
              </tbody>
            </table>
          </div></div>`;
        }
      }

      bodyContent = `<div class="stack">${header}${state.error ? bannerHtml('error', esc(state.error)) : ''}${mainArea}</div>`;
    }

    const psNav = getPortalSettings();
    const maxEmails = getMaxLinkedEmails();
    const emailCount = Math.max(state.linkedEmails.length, getLinkedEmails(student.rollNumber).length);
    root.innerHTML = `
      <div class="portal-shell">
        <header class="topbar">
          <div class="topbar-inner">
            <span class="brand"><span class="brand-mark" aria-hidden="true">${ICONS.crest('icon-sm')}</span><span>${esc(psNav.appName)}</span></span>
            <nav class="topnav">
              <button type="button" class="topnav-link ${isExams && !state.receipt ? 'active' : ''}" data-tab="exams">Examinations</button>
              <button type="button" class="topnav-link ${!isExams && !state.receipt ? 'active' : ''}" data-tab="results">My Results</button>
            </nav>
            <div class="flex items-center gap-2">
              <button type="button" class="btn btn-secondary btn-xs" id="btn-stu-emails" title="Manage linked Gmail accounts">
                Gmails (${emailCount}/${maxEmails})
              </button>
              ${utilityTogglesHtml()}
              <button type="button" class="btn btn-ghost btn-xs" id="btn-logout">${ICONS.logout('icon-sm')} Sign Out</button>
            </div>
          </div>
        </header>
        <main class="portal-main">${bodyContent}</main>
      </div>
    `;

    bindUtilityToggles();
    if (state.receipt) animateReceiptRing();
    root.querySelector('#btn-logout')?.addEventListener('click', () => void ctx.logout());
    root.querySelector('#btn-stu-emails')?.addEventListener('click', () => openMyEmailsModal());
    root.querySelector('#stu-bridge-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const pw = String(new FormData(e.target).get('password') || '');
      if (!pw) return;
      state.bridgeBusy = true;
      state.bridgeError = null;
      paint();
      try {
        const res = await gasCall(
          'auth/student/login',
          { rollNumber: student.rollNumber, password: pw },
          { skipAuthHandler: true },
        );
        if (psNav.allowCookieLogin && contactEmail && session.firebaseUid) {
          await savePasswordCookieForEmail({
            email: contactEmail,
            uid: session.firebaseUid,
            rollNumber: student.rollNumber,
            password: pw,
          });
        }
        ctx.attachGasToken(res.data.token, res.data.expiresAt);
      } catch (err) {
        state.bridgeBusy = false;
        state.bridgeError = err instanceof Error ? err.message : 'Could not connect to Apps Script exam engine.';
        paint();
      }
    });
    root.querySelectorAll('[data-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.receipt = null;
        state.tab = btn.dataset.tab;
        if (state.tab === 'results') void loadResults();
        else paint();
      });
    });
    root.querySelector('#btn-stu-refresh')?.addEventListener('click', () => {
      if (state.tab === 'exams') void loadExams();
      else void loadResults();
    });
    root.querySelector('#btn-empty-check')?.addEventListener('click', () => void loadExams());
    root.querySelector('#btn-receipt-back')?.addEventListener('click', () => {
      state.receipt = null;
      state.tab = 'exams';
      paint();
    });
    root.querySelector('#btn-download-receipt')?.addEventListener('click', () => {
      if (!state.receipt?.data) return;
      const r = state.receipt.data;
      const local = getLocalIntegrity(r.submissionId, r.rollNumber, r.testId);
      downloadReceiptTxt(r, {
        sneakUsed: r.sneakOuts != null ? Number(r.sneakOuts) || 0 : local ? Number(local.sneakOuts) || 0 : null,
        sneakMax: Number(r.maxSneakOuts || local?.maxSneakOuts || getPortalSettings().maxSneakOuts),
        submitReason: r.autoSubmitReason || local?.autoSubmitReason || 'MANUAL',
        device: r.device || local?.device || '',
        contactEmail: r.contactEmail || local?.contactEmail || contactEmail || '',
        network: r.network || local?.network || null,
        sneakLog: Array.isArray(r.sneakLog) ? r.sneakLog : Array.isArray(local?.sneakLog) ? local.sneakLog : [],
      });
    });
    root.querySelector('#btn-print-receipt')?.addEventListener('click', () => {
      try { window.print(); } catch { /* ignore */ }
    });
    root.querySelectorAll('[data-goto-results]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.tab = 'results';
        void loadResults();
      });
    });
    root.querySelectorAll('[data-open-exam]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const exam = state.exams.find((e) => e.scheduleId === btn.dataset.openExam);
        if (exam) openInstructions(exam);
      });
    });
    root.querySelectorAll('[data-open-receipt]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const found = state.results.find((r) => r.submissionId === btn.dataset.openReceipt);
        if (found) {
          state.receipt = { data: found, duplicate: false };
          paint();
        }
      });
    });
  }

  function openMyEmailsModal() {
    const ps = getPortalSettings();
    const maxEmails = getMaxLinkedEmails();
    const renderInner = async (mRoot, close, msg = null) => {
      let fsStu = null;
      try {
        fsStu = await findStudentByRoll(student.rollNumber);
      } catch {
        fsStu = null;
      }
      const list = fsStu && Array.isArray(fsStu.linkedEmails)
        ? fsStu.linkedEmails
        : state.linkedEmails.length
          ? state.linkedEmails
          : getLinkedEmails(student.rollNumber);
      state.linkedEmails = list;

      const cookieFlags = await Promise.all(list.map((e) => hasPasswordCookieForEmail(e.email)));
      const full = list.length >= maxEmails;
      const body = mRoot.querySelector('#stu-emails-body');
      if (!body) return;

      body.innerHTML = `
        <div class="stack-sm">
          ${msg ? bannerHtml(msg.type, esc(msg.text)) : ''}
          <div class="flex items-center justify-between">
            <span class="text-xs text-muted">Roll ${esc(student.rollNumber)} · Linked Gmail IDs</span>
            <span class="email-count-badge ${full ? 'full' : ''}">${list.length} / ${maxEmails}</span>
          </div>
          ${
            list.length
              ? `<ul class="linked-email-list">${list
                  .map(
                    (entry, idx) => `<li class="linked-email-row">
                      <div class="flex-1 min-w-0">
                        <div class="mono text-xs fw-600 truncate">${esc(entry.email)}</div>
                        <div class="text-xs text-muted mt-1">
                          ${entry.verified ? '<span class="st-ok fw-500">Verified</span>' : 'Pre-linked'}
                          ${cookieFlags[idx] ? ' · One-tap cookie saved' : ''}
                          ${entry.email === contactEmail ? ' · Active session' : ''}
                        </div>
                      </div>
                      <button type="button" class="btn-link err text-xs" data-stu-rm-email="${esc(entry.email)}">Remove</button>
                    </li>`,
                  )
                  .join('')}</ul>`
              : `<p class="text-xs text-muted">No Gmail accounts linked yet.</p>`
          }
          <div class="summary-box stack-xs">
            ${
              ps.allowCookieLogin
                ? `<label class="field-label" for="stu-extra-pw">Optional: Enter your password to save an encrypted cookie for the newly linked Gmail</label>
                   <input type="password" class="input input-sm" id="stu-extra-pw" placeholder="Leave blank to link email only" autocomplete="current-password" />`
                : `<p class="text-xs text-muted">Cookie credential recall is currently disabled by administrator policy.</p>`
            }
            <button type="button" class="btn btn-primary btn-xs mt-2 w-full" id="btn-stu-link-google" ${full ? 'disabled' : ''}>
              ${full ? `Limit reached (${maxEmails}/${maxEmails})` : `${ICONS.plus('icon-sm')} Link Another Gmail via Google`}
            </button>
          </div>
          <div class="modal-foot" style="justify-content:space-between;">
            <button type="button" class="btn btn-secondary btn-xs" id="btn-stu-forget-cookies" ${!cookieFlags.some(Boolean) ? 'disabled' : ''}>Forget Saved Cookies</button>
            <button type="button" class="btn btn-secondary btn-xs" id="btn-stu-emails-done">Done</button>
          </div>
        </div>
      `;

      body.querySelector('#btn-stu-emails-done')?.addEventListener('click', () => {
        close();
        paint();
      });
      body.querySelector('#btn-stu-forget-cookies')?.addEventListener('click', async () => {
        await clearAllPasswordCookiesForStudent(student.rollNumber);
        await renderInner(mRoot, close, { type: 'success', text: 'All saved login cookies for your account were cleared from this browser.' });
      });
      body.querySelectorAll('[data-stu-rm-email]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const targetEmail = btn.dataset.stuRmEmail;
          try {
            const fsRes = await unlinkStudentEmail(
              { studentId: student.studentId, rollNumber: student.rollNumber, email: targetEmail },
              { type: 'student', id: student.studentId, uid: session.firebaseUid, email: contactEmail },
            );
            if (fsRes?.emails) state.linkedEmails = fsRes.emails;
          } catch (err) {
            const msg = String(err?.message || '').toLowerCase();
            const softDbErr =
              msg.includes('does not exist') ||
              msg.includes('not-found') ||
              msg.includes('permission-denied') ||
              msg.includes('unavailable');
            if (!softDbErr) {
              await renderInner(mRoot, close, { type: 'error', text: err instanceof Error ? err.message : 'Failed to unlink email.' });
              return;
            }
          }
          const localUnlink = await unlinkEmailFromStudent(student.rollNumber, targetEmail);
          if (localUnlink?.emails) state.linkedEmails = localUnlink.emails;
          paint();
          await renderInner(mRoot, close, { type: 'info', text: `Unlinked ${targetEmail} from your account and cleared its cookie.` });
        });
      });
      body.querySelector('#btn-stu-link-google')?.addEventListener('click', async (ev) => {
        const pwVal = ps.allowCookieLogin ? String(body.querySelector('#stu-extra-pw')?.value || '') : '';
        ev.currentTarget.disabled = true;
        try {
          const gUser = await signInWithGoogleEmail();
          if (token) {
            await gasCall(
              'auth/google/verify',
              { email: gUser.email, displayName: gUser.displayName || '' },
              { token, skipAuthHandler: true },
            );
          }

          let fsLinked = false;
          try {
            const fsRes = await linkStudentEmail(
              {
                studentId: student.studentId,
                rollNumber: student.rollNumber,
                email: gUser.email,
                displayName: gUser.displayName,
                verified: true,
                addedBy: 'student',
                uid: gUser.uid,
              },
              { type: 'student', id: student.studentId, uid: session.firebaseUid || gUser.uid, email: gUser.email },
            );
            if (!fsRes.ok) {
              await renderInner(mRoot, close, { type: 'error', text: fsRes.error });
              return;
            }
            state.linkedEmails = fsRes.emails || state.linkedEmails;
            fsLinked = true;
          } catch (fsErr) {
            const fsMsg = String(fsErr?.message || '').toLowerCase();
            if (fsMsg.includes('already linked') || fsMsg.includes('maximum of')) {
              await renderInner(mRoot, close, { type: 'error', text: fsErr.message });
              return;
            }
          }

          const localRes = linkEmailToStudent(student.rollNumber, gUser.email, {
            displayName: gUser.displayName,
            addedBy: 'student',
            verified: true,
          });
          if (!fsLinked) {
            if (!localRes.ok) {
              await renderInner(mRoot, close, { type: 'error', text: localRes.error });
              return;
            }
            state.linkedEmails = localRes.emails || state.linkedEmails;
          }

          let savedCookie = false;
          if (pwVal && gUser.uid && ps.allowCookieLogin) {
            savedCookie = await savePasswordCookieForEmail({
              email: gUser.email,
              uid: gUser.uid,
              rollNumber: student.rollNumber,
              password: pwVal,
            });
          }
          paint();
          await renderInner(mRoot, close, {
            type: 'success',
            text: `Linked ${gUser.email} to your account${savedCookie ? ' and saved encrypted login cookie' : ''}.`,
          });
        } catch (err) {
          await renderInner(mRoot, close, { type: 'error', text: describeGoogleAuthError(err) });
        }
      });
    };

    openModal({
      title: 'My Linked Gmail Accounts',
      description: `Link up to ${maxEmails} Gmail IDs in Firebase to sign in faster with Google.`,
      bodyHtml: `<div id="stu-emails-body"><p class="text-xs text-muted">Loading…</p></div>`,
      onMount(mRoot, close) {
        void renderInner(mRoot, close);
      },
    });
  }

  paint();
  void refreshLinkedEmailsFromFirestore();
  if (token) {
    void loadExams();
    void loadResults();
  }

  return () => {
    disposed = true;
    clearExamListeners();
  };
}

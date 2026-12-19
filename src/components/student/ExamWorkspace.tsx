import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Clock,
  Flag,
  LayoutGrid,
  Send,
  X,
} from 'lucide-react';
import {
  gradeExamInMemory,
  type ParsedExamBundle,
} from '../../services/examParser';
import { gasCall, getServerNowMs } from '../../services/gasClient';
import {
  clearAttemptDraft,
  loadAttemptDraft,
  saveAttemptDraft,
} from '../../services/sessionStorage';
import type {
  StartExamResponse,
  StudentUser,
  SubmitExamResponse,
} from '../../types/api';
import { formatDurationSeconds } from '../../utils/format';
import { Banner } from '../ui/Feedback';
import { Modal } from '../ui/Modal';

export interface ActiveExamSession {
  title: string;
  attempt: StartExamResponse;
  bundle: ParsedExamBundle;
}

type PaletteFilter = 'all' | 'unanswered' | 'marked';

export const ExamWorkspace: React.FC<{
  token: string;
  student: StudentUser;
  active: ActiveExamSession;
  onSubmitted: (res: SubmitExamResponse, testTitle: string) => void;
  onExit: () => void;
}> = ({ token, student, active, onSubmitted, onExit }) => {
  const { bundle, attempt } = active;
  const questions = bundle.questions;

  const [currentIndex, setCurrentIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<number, string>>(
    () => loadAttemptDraft(attempt.attemptId).answers,
  );
  const [markedSet, setMarkedSet] = useState<Set<number>>(
    () => new Set(loadAttemptDraft(attempt.attemptId).marked),
  );
  const [scratchpads, setScratchpads] = useState<Record<number, string>>({});
  const [fontScale, setFontScale] = useState(1);
  const [paletteFilter, setPaletteFilter] = useState<PaletteFilter>('all');
  const [mobilePaletteOpen, setMobilePaletteOpen] = useState(false);
  const [confirmSubmitOpen, setConfirmSubmitOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [tabSwitches, setTabSwitches] = useState(0);
  const [remainingSeconds, setRemainingSeconds] = useState(() =>
    Math.max(0, Math.floor((Date.parse(attempt.deadlineAt) - getServerNowMs()) / 1000)),
  );

  const autoSubmittedRef = useRef(false);
  const submitLockRef = useRef(false);

  // Persist local answer progress in sessionStorage for resilience against accidental refresh
  useEffect(() => {
    saveAttemptDraft(attempt.attemptId, answers, Array.from(markedSet));
  }, [attempt.attemptId, answers, markedSet]);

  // Warn before accidental page unload
  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (submitLockRef.current) return;
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, []);

  // Advisory tab-switch tracking (client-side indicator only)
  useEffect(() => {
    const onVisibility = () => {
      if (document.hidden) {
        setTabSwitches((c) => c + 1);
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);

  const performSubmit = useCallback(async () => {
    if (submitLockRef.current) return;
    submitLockRef.current = true;
    setSubmitting(true);
    setSubmitError(null);
    setConfirmSubmitOpen(false);

    try {
      const graded = gradeExamInMemory(questions, bundle.answerKey, answers);
      const res = await gasCall<SubmitExamResponse>(
        'student/examinations/submit',
        {
          attemptId: attempt.attemptId,
          publicationId: attempt.publication.publicationId,
          score: graded.score,
          total: graded.total,
          correctCount: graded.correctCount,
          incorrectCount: graded.incorrectCount,
          unansweredCount: graded.unansweredCount,
          categoryBreakdown: graded.categoryBreakdown,
        },
        { token },
      );
      clearAttemptDraft(attempt.attemptId);
      onSubmitted(res.data, active.title);
    } catch (err) {
      submitLockRef.current = false;
      setSubmitting(false);
      setSubmitError(
        err instanceof Error
          ? err.message
          : 'Failed to submit examination. Your answers are preserved—please retry.',
      );
    }
  }, [questions, bundle.answerKey, answers, attempt, token, onSubmitted, active.title]);

  // Server-anchored countdown timer
  useEffect(() => {
    const tick = () => {
      const left = Math.max(
        0,
        Math.floor((Date.parse(attempt.deadlineAt) - getServerNowMs()) / 1000),
      );
      setRemainingSeconds(left);
      if (left <= 0 && !autoSubmittedRef.current) {
        autoSubmittedRef.current = true;
        void performSubmit();
      }
    };
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [attempt.deadlineAt, performSubmit]);

  const currentQuestion = questions[currentIndex];
  const answeredCount = useMemo(
    () => questions.filter((q) => (answers[q.number] || '').trim().length > 0).length,
    [questions, answers],
  );
  const unansweredCount = questions.length - answeredCount;
  const markedCount = markedSet.size;
  const progressPct = questions.length > 0 ? Math.round((answeredCount / questions.length) * 100) : 0;

  const filteredIndices = useMemo(() => {
    return questions
      .map((q, idx) => ({ q, idx }))
      .filter(({ q }) => {
        const isAnswered = (answers[q.number] || '').trim().length > 0;
        const isMarked = markedSet.has(q.number);
        if (paletteFilter === 'unanswered') return !isAnswered;
        if (paletteFilter === 'marked') return isMarked;
        return true;
      })
      .map(({ idx }) => idx);
  }, [questions, answers, markedSet, paletteFilter]);

  const setAnswer = (qNum: number, val: string) => {
    setAnswers((prev) => {
      if (!val) {
        const next = { ...prev };
        delete next[qNum];
        return next;
      }
      return { ...prev, [qNum]: val };
    });
  };

  const toggleMark = (qNum: number) => {
    setMarkedSet((prev) => {
      const next = new Set(prev);
      if (next.has(qNum)) next.delete(qNum);
      else next.add(qNum);
      return next;
    });
  };

  // Keyboard navigation shortcuts (disabled while typing inside inputs/textareas)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || confirmSubmitOpen) return;
      if (e.key === 'ArrowRight') {
        setCurrentIndex((i) => Math.min(questions.length - 1, i + 1));
      } else if (e.key === 'ArrowLeft') {
        setCurrentIndex((i) => Math.max(0, i - 1));
      } else if (currentQuestion.type === 'mcq' && ['a', 'b', 'c', 'd'].includes(e.key.toLowerCase())) {
        const letter = e.key.toLowerCase();
        if (currentQuestion.options[letter]) {
          setAnswer(currentQuestion.number, letter);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [questions.length, currentQuestion, confirmSubmitOpen]);

  const timerTone =
    remainingSeconds <= 300
      ? 'text-red-700 bg-red-50 border-red-200'
      : remainingSeconds <= 900
        ? 'text-amber-700 bg-amber-50 border-amber-200'
        : 'text-slate-900 bg-slate-100 border-slate-200';

  const renderPaletteContent = () => (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold text-slate-900">Question palette</h2>
        <span className="font-mono text-xs text-slate-500 tabular-nums">
          {answeredCount}/{questions.length}
        </span>
      </div>

      <div className="grid grid-cols-3 gap-1 rounded-lg bg-slate-100 p-1">
        {(
          [
            ['all', 'All'],
            ['unanswered', 'Blank'],
            ['marked', 'Marked'],
          ] as Array<[PaletteFilter, string]>
        ).map(([val, label]) => (
          <button
            key={val}
            type="button"
            onClick={() => setPaletteFilter(val)}
            className={`rounded-md px-2 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
              paletteFilter === val
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="custom-scroll grid max-h-[340px] grid-cols-6 gap-1.5 overflow-y-auto pr-1 sm:grid-cols-5">
        {filteredIndices.length === 0 ? (
          <p className="col-span-full py-6 text-center text-xs text-slate-500">
            No questions match this filter.
          </p>
        ) : (
          filteredIndices.map((idx) => {
            const q = questions[idx];
            const isCurrent = idx === currentIndex;
            const isAnswered = (answers[q.number] || '').trim().length > 0;
            const isMarked = markedSet.has(q.number);

            let btnStyle = 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50';
            if (isCurrent) {
              btnStyle = 'border-[#1e3a5f] bg-[#1e3a5f] text-white';
            } else if (isMarked && isAnswered) {
              btnStyle = 'border-amber-400 bg-amber-100 text-amber-900';
            } else if (isMarked) {
              btnStyle = 'border-amber-300 bg-amber-50 text-amber-800';
            } else if (isAnswered) {
              btnStyle = 'border-emerald-200 bg-emerald-50 text-emerald-800';
            }

            return (
              <button
                key={q.number}
                type="button"
                onClick={() => {
                  setCurrentIndex(idx);
                  setMobilePaletteOpen(false);
                }}
                aria-label={`Question ${q.number}${isAnswered ? ', answered' : ''}${
                  isMarked ? ', marked for review' : ''
                }`}
                className={`flex h-9 items-center justify-center rounded-md border font-mono text-xs font-medium tabular-nums transition-colors ${btnStyle}`}
              >
                {q.number}
              </button>
            );
          })
        )}
      </div>

      <div className="grid grid-cols-2 gap-2 border-t border-slate-200 pt-3 text-xs text-slate-600">
        <span className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-xs bg-[#1e3a5f]" /> Current
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-xs border border-emerald-300 bg-emerald-50" />{' '}
          Answered
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-xs border border-amber-300 bg-amber-50" /> Marked
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-xs border border-slate-300 bg-white" /> Unanswered
        </span>
      </div>
    </div>
  );

  const optionEntries = Object.entries(currentQuestion.options).sort(([a], [b]) =>
    a.localeCompare(b),
  );
  const currentAnswer = answers[currentQuestion.number] || '';
  const isCurrentMarked = markedSet.has(currentQuestion.number);

  return (
    <div className="flex min-h-screen flex-col bg-slate-50">
      {/* Compact sticky exam header (well within 15% mobile height cap) */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white">
        <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6">
          <div className="min-w-0 flex-1">
            <p className="truncate font-display text-sm font-bold text-slate-900 sm:text-base">
              {active.title}
            </p>
            <p className="truncate text-xs text-slate-500">
              Roll {student.rollNumber} · {answeredCount} of {questions.length} answered
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <div
              aria-live="polite"
              className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 font-mono text-xs font-semibold tabular-nums sm:text-sm ${timerTone}`}
            >
              <Clock className="h-3.5 w-3.5" />
              {formatDurationSeconds(remainingSeconds)}
            </div>
            <button
              type="button"
              disabled={submitting}
              onClick={() => setConfirmSubmitOpen(true)}
              className="hidden items-center gap-1.5 rounded-md bg-red-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50 sm:inline-flex whitespace-nowrap shrink-0"
            >
              <Send className="h-3.5 w-3.5" />
              Submit
            </button>
          </div>
        </div>
        <div className="h-1 w-full bg-slate-100">
          <div
            className="h-full bg-[#1e3a5f] transition-[width] duration-200"
            style={{ width: `${progressPct}%` }}
          />
        </div>
      </header>

      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 pb-24 sm:px-6">
        {(submitError || tabSwitches > 0) && (
          <div className="mb-5 space-y-2.5">
            {submitError && (
              <Banner tone="error" title="Submission failed">
                <div className="flex flex-wrap items-center gap-3">
                  <span>{submitError}</span>
                  <button
                    type="button"
                    onClick={() => void performSubmit()}
                    className="font-semibold underline underline-offset-2"
                  >
                    Retry now
                  </button>
                </div>
              </Banner>
            )}
            {tabSwitches > 0 && (
              <Banner tone="warning">
                Focus left this examination window {tabSwitches}{' '}
                {tabSwitches === 1 ? 'time' : 'times'} during this session. Please remain on this
                tab until you submit.
              </Banner>
            )}
          </div>
        )}

        <div className="grid gap-6 lg:grid-cols-12">
          {/* Question Workspace */}
          <section className="lg:col-span-8 xl:col-span-9">
            <article className="rounded-xl border border-slate-200 bg-white p-5 sm:p-8">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
                <p className="text-xs font-medium text-slate-500 tabular-nums">
                  <span className="font-semibold text-slate-900">
                    Question {currentIndex + 1} of {questions.length}
                  </span>{' '}
                  · {currentQuestion.category} ·{' '}
                  {currentQuestion.type === 'fillup' ? 'Fill in the blank' : 'Multiple choice'}
                </p>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    aria-label="Decrease text size"
                    onClick={() => setFontScale((s) => Math.max(0.85, Number((s - 0.1).toFixed(2))))}
                    className="rounded border border-slate-200 px-2 py-1 text-xs font-medium text-slate-600 hover:bg-slate-50"
                  >
                    A-
                  </button>
                  <button
                    type="button"
                    aria-label="Increase text size"
                    onClick={() => setFontScale((s) => Math.min(1.4, Number((s + 0.1).toFixed(2))))}
                    className="rounded border border-slate-200 px-2 py-1 text-xs font-medium text-slate-600 hover:bg-slate-50"
                  >
                    A+
                  </button>
                  <button
                    type="button"
                    disabled={!currentAnswer}
                    onClick={() => setAnswer(currentQuestion.number, '')}
                    className="rounded border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    Clear
                  </button>
                </div>
              </div>

              <div
                className="mt-6 leading-relaxed text-slate-900 font-medium"
                style={{ fontSize: `${fontScale * 1.0625}rem` }}
              >
                {currentQuestion.stem}
              </div>

              {currentQuestion.type === 'mcq' ? (
                <div className="mt-6 space-y-2.5" role="radiogroup" aria-label="Answer options">
                  {optionEntries.map(([letter, text]) => {
                    const selected = currentAnswer === letter;
                    return (
                      <button
                        key={letter}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        onClick={() => setAnswer(currentQuestion.number, letter)}
                        className={`flex w-full items-start gap-3.5 rounded-lg border px-4 py-3.5 text-left transition-colors ${
                          selected
                            ? 'border-[#1e3a5f] bg-[#f0f4f8] text-slate-900'
                            : 'border-slate-200 bg-white text-slate-800 hover:border-slate-300 hover:bg-slate-50'
                        }`}
                      >
                        <span
                          className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-md border font-mono text-xs font-semibold uppercase ${
                            selected
                              ? 'border-[#1e3a5f] bg-[#1e3a5f] text-white'
                              : 'border-slate-300 bg-white text-slate-600'
                          }`}
                        >
                          {letter}
                        </span>
                        <span
                          className="leading-snug"
                          style={{ fontSize: `${fontScale * 0.95}rem` }}
                        >
                          {text}
                        </span>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <div className="mt-6">
                  <label
                    htmlFor={`fill-${currentQuestion.number}`}
                    className="block text-sm font-medium text-slate-700"
                  >
                    Type your answer
                  </label>
                  <input
                    id={`fill-${currentQuestion.number}`}
                    type="text"
                    value={currentAnswer}
                    onChange={(e) => setAnswer(currentQuestion.number, e.target.value)}
                    placeholder="Enter your answer here"
                    className="mt-2 w-full rounded-lg border border-slate-300 bg-white px-4 py-3 text-base text-slate-900 focus:border-[#1e3a5f] focus:ring-2 focus:ring-[#1e3a5f]/15 focus:outline-none"
                  />
                </div>
              )}

              <details className="mt-8 border-t border-slate-200 pt-4">
                <summary className="cursor-pointer text-xs font-medium text-slate-500 hover:text-slate-800">
                  Scratchpad (in-memory only, cleared on submit)
                </summary>
                <textarea
                  rows={3}
                  value={scratchpads[currentQuestion.number] || ''}
                  onChange={(e) =>
                    setScratchpads((prev) => ({ ...prev, [currentQuestion.number]: e.target.value }))
                  }
                  placeholder="Rough notes for this question..."
                  className="mt-2 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-800 focus:border-[#1e3a5f] focus:bg-white focus:outline-none"
                />
              </details>
            </article>

            {/* Desktop navigation footer inside main column */}
            <div className="mt-4 hidden items-center justify-between gap-3 sm:flex">
              <button
                type="button"
                disabled={currentIndex === 0}
                onClick={() => setCurrentIndex((i) => Math.max(0, i - 1))}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-45"
              >
                <ChevronLeft className="h-4 w-4" />
                Previous
              </button>

              <button
                type="button"
                onClick={() => toggleMark(currentQuestion.number)}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-4 py-2.5 text-sm font-medium transition-colors ${
                  isCurrentMarked
                    ? 'border-amber-300 bg-amber-50 text-amber-900'
                    : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                <Flag className="h-4 w-4" />
                {isCurrentMarked ? 'Marked for Review' : 'Mark for Review'}
              </button>

              {currentIndex < questions.length - 1 ? (
                <button
                  type="button"
                  onClick={() => setCurrentIndex((i) => Math.min(questions.length - 1, i + 1))}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#1e3a5f] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#142842]"
                >
                  Next
                  <ChevronRight className="h-4 w-4" />
                </button>
              ) : (
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => setConfirmSubmitOpen(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50"
                >
                  <Send className="h-4 w-4" />
                  Finish &amp; Submit
                </button>
              )}
            </div>
          </section>

          {/* Desktop Sidebar Palette */}
          <aside className="hidden lg:col-span-4 lg:block xl:col-span-3">
            <div className="sticky top-20 rounded-xl border border-slate-200 bg-white p-5">
              {renderPaletteContent()}
              <button
                type="button"
                onClick={onExit}
                className="mt-4 w-full rounded-md border border-slate-200 px-3 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50"
              >
                Return to Lobby (timer continues)
              </button>
            </div>
          </aside>
        </div>
      </main>

      {/* Mobile bottom action bar */}
      <nav className="fixed inset-x-0 bottom-0 z-30 flex items-center justify-between gap-2 border-t border-slate-200 bg-white px-3 py-2.5 sm:hidden">
        <button
          type="button"
          disabled={currentIndex === 0}
          onClick={() => setCurrentIndex((i) => Math.max(0, i - 1))}
          className="inline-flex h-10 items-center justify-center rounded-lg border border-slate-200 px-3 text-xs font-medium text-slate-700 disabled:opacity-40"
        >
          Prev
        </button>
        <button
          type="button"
          onClick={() => toggleMark(currentQuestion.number)}
          aria-label="Mark for review"
          className={`inline-flex h-10 items-center justify-center gap-1 rounded-lg border px-3 text-xs font-medium ${
            isCurrentMarked
              ? 'border-amber-300 bg-amber-50 text-amber-900'
              : 'border-slate-200 text-slate-700'
          }`}
        >
          <Flag className="h-3.5 w-3.5" />
          Mark
        </button>
        <button
          type="button"
          onClick={() => setMobilePaletteOpen(true)}
          className="inline-flex h-10 items-center justify-center gap-1 rounded-lg border border-slate-200 px-3 text-xs font-medium text-slate-700"
        >
          <LayoutGrid className="h-3.5 w-3.5" />
          Grid
        </button>
        {currentIndex < questions.length - 1 ? (
          <button
            type="button"
            onClick={() => setCurrentIndex((i) => Math.min(questions.length - 1, i + 1))}
            className="inline-flex h-10 items-center justify-center rounded-lg bg-[#1e3a5f] px-4 text-xs font-semibold text-white"
          >
            Next
          </button>
        ) : (
          <button
            type="button"
            onClick={() => setConfirmSubmitOpen(true)}
            className="inline-flex h-10 items-center justify-center rounded-lg bg-red-600 px-4 text-xs font-semibold text-white"
          >
            Submit
          </button>
        )}
      </nav>

      {/* Mobile Palette Drawer */}
      {mobilePaletteOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end bg-slate-900/50 lg:hidden"
          onClick={() => setMobilePaletteOpen(false)}
        >
          <div
            className="w-full rounded-t-2xl border-t border-slate-200 bg-white p-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex justify-end">
              <button
                type="button"
                onClick={() => setMobilePaletteOpen(false)}
                className="inline-flex items-center gap-1 text-xs font-medium text-slate-500"
              >
                <X className="h-4 w-4" /> Close
              </button>
            </div>
            {renderPaletteContent()}
            <button
              type="button"
              onClick={() => {
                setMobilePaletteOpen(false);
                setConfirmSubmitOpen(true);
              }}
              className="mt-4 w-full rounded-lg bg-red-600 px-4 py-2.5 text-sm font-semibold text-white"
            >
              Submit Examination
            </button>
          </div>
        </div>
      )}

      {/* Submission Confirmation Modal */}
      <Modal
        open={confirmSubmitOpen}
        onClose={() => !submitting && setConfirmSubmitOpen(false)}
        title="Confirm examination submission"
        description="Once submitted, your answers cannot be changed."
      >
        <div className="space-y-5">
          <div className="grid grid-cols-3 gap-3 rounded-lg border border-slate-200 bg-slate-50 p-4 text-center">
            <div>
              <p className="text-xs text-slate-500">Answered</p>
              <p className="mt-1 font-mono text-xl font-semibold text-emerald-700 tabular-nums">
                {answeredCount}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Unanswered</p>
              <p className="mt-1 font-mono text-xl font-semibold text-slate-800 tabular-nums">
                {unansweredCount}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Marked</p>
              <p className="mt-1 font-mono text-xl font-semibold text-amber-700 tabular-nums">
                {markedCount}
              </p>
            </div>
          </div>

          {unansweredCount > 0 && (
            <p className="flex items-start gap-2 text-sm text-amber-800">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
              You still have {unansweredCount} unanswered{' '}
              {unansweredCount === 1 ? 'question' : 'questions'}.
            </p>
          )}

          <div className="flex items-center justify-end gap-2.5 border-t border-slate-200 pt-4">
            <button
              type="button"
              disabled={submitting}
              onClick={() => setConfirmSubmitOpen(false)}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Continue Exam
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={() => void performSubmit()}
              className="rounded-lg bg-red-600 px-5 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-60"
            >
              {submitting ? 'Submitting…' : 'Submit Final Answers'}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
};

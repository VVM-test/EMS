import React, { useCallback, useEffect, useState } from 'react';
import { LogOut, Play, RefreshCw } from 'lucide-react';
import { ENV } from '../../config/env';
import { useAuth } from '../../contexts/AuthContext';
import { fetchAndVerifyExamBundle } from '../../services/examParser';
import { gasCall } from '../../services/gasClient';
import type {
  StartExamResponse,
  StudentExamItem,
  StudentUser,
  SubmissionReceipt,
  SubmitExamResponse,
} from '../../types/api';
import { formatIstDateTime, statusColorClass } from '../../utils/format';
import { Banner, EmptyState, LoadingRows, PageHeader } from '../ui/Feedback';
import { Modal } from '../ui/Modal';
import { ExamWorkspace, type ActiveExamSession } from './ExamWorkspace';
import { ResultReceiptView } from './ResultReceiptView';

export const StudentPortal: React.FC = () => {
  const { session, logout } = useAuth();
  const student = session!.user as StudentUser;
  const token = session!.token;

  const [tab, setTab] = useState<'exams' | 'results'>('exams');
  const [exams, setExams] = useState<StudentExamItem[]>([]);
  const [results, setResults] = useState<SubmissionReceipt[]>([]);
  const [loadingExams, setLoadingExams] = useState(true);
  const [loadingResults, setLoadingResults] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [selectedExam, setSelectedExam] = useState<StudentExamItem | null>(null);
  const [startingExam, setStartingExam] = useState(false);
  const [startError, setStartError] = useState<string | null>(null);

  const [activeExam, setActiveExam] = useState<ActiveExamSession | null>(null);
  const [receiptView, setReceiptView] = useState<{
    receipt: SubmissionReceipt;
    duplicate?: boolean;
  } | null>(null);

  const fetchExams = useCallback(async () => {
    setLoadingExams(true);
    setError(null);
    try {
      const res = await gasCall<{ serverTime: string; exams: StudentExamItem[] }>(
        'student/examinations',
        {},
        { token },
      );
      setExams(res.data.exams || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load examinations.');
    } finally {
      setLoadingExams(false);
    }
  }, [token]);

  const fetchResults = useCallback(async () => {
    setLoadingResults(true);
    setError(null);
    try {
      const res = await gasCall<{ results: SubmissionReceipt[] }>('student/results', {}, { token });
      setResults(res.data.results || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load your results.');
    } finally {
      setLoadingResults(false);
    }
  }, [token]);

  useEffect(() => {
    void fetchExams();
    void fetchResults();
  }, [fetchExams, fetchResults]);

  const handleStartExam = async (exam: StudentExamItem) => {
    setStartingExam(true);
    setStartError(null);
    try {
      const startRes = await gasCall<StartExamResponse>(
        'student/examinations/start',
        { scheduleId: exam.scheduleId },
        { token },
      );
      const bundle = await fetchAndVerifyExamBundle(startRes.data.publication);
      setSelectedExam(null);
      setActiveExam({
        title: exam.title || bundle.title,
        attempt: startRes.data,
        bundle,
      });
    } catch (err) {
      setStartError(
        err instanceof Error ? err.message : 'Could not start this examination. Please try again.',
      );
    } finally {
      setStartingExam(false);
    }
  };

  if (activeExam) {
    return (
      <ExamWorkspace
        token={token}
        student={student}
        active={activeExam}
        onSubmitted={(res: SubmitExamResponse, testTitle: string) => {
          setActiveExam(null);
          if (res.receipt) {
            setReceiptView({
              receipt: { ...res.receipt, testTitle },
              duplicate: res.duplicate,
            });
          }
          void fetchExams();
          void fetchResults();
        }}
        onExit={() => {
          setActiveExam(null);
          void fetchExams();
        }}
      />
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      {/* Clean 3-zone top bar */}
      <header className="sticky top-0 z-20 border-b border-slate-200 bg-white">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-8 px-4 sm:px-6">
          <span className="font-display text-base font-bold tracking-tight text-[#0c192c] whitespace-nowrap shrink-0">
            {ENV.APP_NAME}
          </span>

          <nav className="flex items-center gap-6 text-sm font-medium text-slate-600">
            <button
              type="button"
              onClick={() => {
                setReceiptView(null);
                setTab('exams');
              }}
              className={`whitespace-nowrap shrink-0 transition-colors ${
                tab === 'exams' && !receiptView
                  ? 'text-[#1e3a5f] underline underline-offset-8 decoration-2'
                  : 'hover:text-slate-900'
              }`}
            >
              Examinations
            </button>
            <button
              type="button"
              onClick={() => {
                setReceiptView(null);
                setTab('results');
                void fetchResults();
              }}
              className={`whitespace-nowrap shrink-0 transition-colors ${
                tab === 'results' && !receiptView
                  ? 'text-[#1e3a5f] underline underline-offset-8 decoration-2'
                  : 'hover:text-slate-900'
              }`}
            >
              My Results
            </button>
          </nav>

          <button
            type="button"
            onClick={() => void logout()}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            <LogOut className="h-3.5 w-3.5" />
            Sign Out
          </button>
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6">
        {receiptView ? (
          <ResultReceiptView
            receipt={receiptView.receipt}
            duplicate={receiptView.duplicate}
            onBack={() => {
              setReceiptView(null);
              setTab('exams');
            }}
          />
        ) : (
          <div className="space-y-6">
            <PageHeader
              kicker={`${student.name} · Roll ${student.rollNumber}`}
              title={tab === 'exams' ? 'Examinations' : 'My Results'}
              description={
                tab === 'exams'
                  ? 'Available, in-progress, and upcoming examinations scheduled by your teachers.'
                  : 'Your recorded examination submissions and score receipts.'
              }
              actions={
                <button
                  type="button"
                  onClick={() => (tab === 'exams' ? void fetchExams() : void fetchResults())}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${
                      (tab === 'exams' ? loadingExams : loadingResults) ? 'animate-spin' : ''
                    }`}
                  />
                  Refresh
                </button>
              }
            />

            {error && <Banner tone="error">{error}</Banner>}

            {tab === 'exams' ? (
              loadingExams ? (
                <LoadingRows rows={4} />
              ) : exams.length === 0 ? (
                <EmptyState
                  title="No examinations scheduled"
                  description="When your teacher schedules an examination window, it will appear here automatically."
                  action={
                    <button
                      type="button"
                      onClick={() => void fetchExams()}
                      className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                    >
                      Check again
                    </button>
                  }
                />
              ) : (
                <div className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white">
                  {exams.map((exam) => (
                    <div
                      key={exam.scheduleId}
                      className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-medium text-slate-500">
                          <span className={statusColorClass(exam.state)}>{exam.state}</span> ·{' '}
                          <span className="tabular-nums">{exam.durationMin} min</span>
                          {exam.publication?.questionCount
                            ? ` · ${exam.publication.questionCount} questions`
                            : ''}
                        </p>
                        <h2 className="mt-1 text-lg font-semibold text-slate-900">{exam.title}</h2>
                        <p className="mt-1 text-xs text-slate-500 tabular-nums">
                          Window: {formatIstDateTime(exam.opensAt)} to{' '}
                          {formatIstDateTime(exam.closesAt)}
                        </p>
                        {exam.reason && !exam.eligible && (
                          <p className="mt-1.5 text-xs text-slate-600">{exam.reason}</p>
                        )}
                      </div>

                      <div className="shrink-0">
                        {exam.eligible ? (
                          <button
                            type="button"
                            onClick={() => {
                              setStartError(null);
                              setSelectedExam(exam);
                            }}
                            className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#1e3a5f] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#142842] sm:w-auto whitespace-nowrap"
                          >
                            <Play className="h-4 w-4" />
                            {exam.state === 'IN_PROGRESS' ? 'Resume Exam' : 'Review & Start'}
                          </button>
                        ) : exam.state === 'SUBMITTED' ? (
                          <button
                            type="button"
                            onClick={() => setTab('results')}
                            className="w-full rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 sm:w-auto whitespace-nowrap"
                          >
                            View Results
                          </button>
                        ) : (
                          <span className="text-xs font-medium text-slate-400">Not open</span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )
            ) : loadingResults ? (
              <LoadingRows rows={4} />
            ) : results.length === 0 ? (
              <EmptyState
                title="No results recorded yet"
                description="Completed examination score receipts will appear here after submission."
              />
            ) : (
              <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                      <tr>
                        <th className="px-5 py-3">Examination</th>
                        <th className="px-5 py-3">Submitted (IST)</th>
                        <th className="px-5 py-3 text-right">Score</th>
                        <th className="px-5 py-3 text-right">Percentage</th>
                        <th className="px-5 py-3">Status</th>
                        <th className="px-5 py-3 text-right">Receipt</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {results.map((r) => (
                        <tr key={r.submissionId} className="hover:bg-slate-50/70">
                          <td className="px-5 py-3.5 font-medium text-slate-900">
                            {r.testTitle || r.testId}
                          </td>
                          <td className="px-5 py-3.5 text-xs text-slate-500 tabular-nums whitespace-nowrap">
                            {formatIstDateTime(r.submittedAt)}
                          </td>
                          <td className="px-5 py-3.5 text-right font-mono tabular-nums text-slate-900">
                            {r.score}/{r.totalMarks}
                          </td>
                          <td className="px-5 py-3.5 text-right font-mono font-semibold tabular-nums text-slate-900">
                            {Number(r.percentage).toFixed(1)}%
                          </td>
                          <td className="px-5 py-3.5 text-xs font-medium">
                            <span className={statusColorClass(r.submissionStatus)}>
                              {r.submissionStatus}
                            </span>{' '}
                            <span className="text-slate-400">·</span>{' '}
                            <span className="text-slate-500">{r.verificationStatus}</span>
                          </td>
                          <td className="px-5 py-3.5 text-right">
                            <button
                              type="button"
                              onClick={() => setReceiptView({ receipt: r })}
                              className="text-xs font-semibold text-[#1e3a5f] hover:underline"
                            >
                              Open
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        )}
      </main>

      {/* Instructions & Start Modal */}
      <Modal
        open={!!selectedExam}
        onClose={() => !startingExam && setSelectedExam(null)}
        title={selectedExam?.title || 'Examination instructions'}
        description="Read the instructions carefully before starting your server-timed attempt."
      >
        {selectedExam && (
          <div className="space-y-5">
            <div className="grid grid-cols-2 gap-4 rounded-lg border border-slate-200 bg-slate-50 p-4 text-sm">
              <div>
                <p className="text-xs text-slate-500">Duration</p>
                <p className="mt-0.5 font-mono font-semibold text-slate-900 tabular-nums">
                  {selectedExam.durationMin} minutes
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Questions</p>
                <p className="mt-0.5 font-mono font-semibold text-slate-900 tabular-nums">
                  {selectedExam.publication?.questionCount ?? '—'}
                </p>
              </div>
              <div className="col-span-2">
                <p className="text-xs text-slate-500">Window closes (IST)</p>
                <p className="mt-0.5 font-medium text-slate-900 tabular-nums">
                  {formatIstDateTime(selectedExam.closesAt)}
                </p>
              </div>
            </div>

            <div className="space-y-2 text-sm leading-relaxed text-slate-700">
              <p className="font-semibold text-slate-900">Instructions</p>
              <p>{selectedExam.instructions}</p>
              <ul className="list-disc space-y-1 pl-5 text-slate-600">
                <li>Your countdown timer is anchored to the server deadline.</li>
                <li>Published test files are SHA-256 verified before loading.</li>
                <li>Submit before the timer expires to ensure acceptance.</li>
              </ul>
            </div>

            {startError && <Banner tone="error">{startError}</Banner>}

            <div className="flex items-center justify-end gap-2.5 border-t border-slate-200 pt-4">
              <button
                type="button"
                disabled={startingExam}
                onClick={() => setSelectedExam(null)}
                className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={startingExam}
                onClick={() => void handleStartExam(selectedExam)}
                className="inline-flex items-center gap-2 rounded-lg bg-[#1e3a5f] px-5 py-2 text-sm font-semibold text-white hover:bg-[#142842] disabled:opacity-60"
              >
                {startingExam
                  ? 'Verifying & Starting…'
                  : selectedExam.state === 'IN_PROGRESS'
                    ? 'Resume Attempt'
                    : 'Start Examination'}
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};

import React, { useCallback, useEffect, useState } from 'react';
import {
  Archive,
  CheckCircle2,
  Eye,
  Plus,
  RefreshCw,
  Save,
  Upload,
  X,
} from 'lucide-react';
import { gasCall } from '../../services/gasClient';
import type {
  PreviewQuestion,
  PublicationRecord,
  TestDetail,
  TestSummary,
  ValidationResult,
} from '../../types/api';
import { formatIstDateTime, statusColorClass } from '../../utils/format';
import { Banner, EmptyState, LoadingRows, PageHeader } from '../ui/Feedback';
import { Modal } from '../ui/Modal';

export const TestsModule: React.FC<{ token: string }> = ({ token }) => {
  const [tests, setTests] = useState<TestSummary[]>([]);
  const [statusFilter, setStatusFilter] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Editor state
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [expectedVersion, setExpectedVersion] = useState<number | undefined>(undefined);
  const [title, setTitle] = useState('');
  const [instructions, setInstructions] = useState('');
  const [questionsText, setQuestionsText] = useState('');
  const [answersText, setAnswersText] = useState('');
  const [locked, setLocked] = useState(false);
  const [editorTab, setEditorTab] = useState<'questions' | 'answers' | 'meta'>('questions');
  const [validation, setValidation] = useState<ValidationResult | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewQuestions, setPreviewQuestions] = useState<PreviewQuestion[]>([]);

  const loadTests = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const payload: Record<string, unknown> = { op: 'list' };
      if (statusFilter) payload.status = statusFilter;
      const res = await gasCall<{ tests: TestSummary[] }>('admin/tests', payload, { token });
      setTests(res.data.tests || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load tests.');
    } finally {
      setLoading(false);
    }
  }, [token, statusFilter]);

  useEffect(() => {
    void loadTests();
  }, [loadTests]);

  const openNewDraft = () => {
    setEditingId(null);
    setExpectedVersion(undefined);
    setTitle('');
    setInstructions('');
    setQuestionsText('');
    setAnswersText('');
    setLocked(false);
    setValidation(null);
    setEditorTab('questions');
    setEditorOpen(true);
    setError(null);
    setNotice(null);
  };

  const openEditTest = async (testId: string) => {
    setBusy(testId);
    setError(null);
    setNotice(null);
    try {
      const res = await gasCall<TestDetail>('admin/tests', { op: 'get', testId }, { token });
      setEditingId(res.data.testId);
      setExpectedVersion(res.data.version);
      setTitle(res.data.title || '');
      setInstructions(res.data.instructions || '');
      setQuestionsText(res.data.questionsText || '');
      setAnswersText(res.data.answersText || '');
      setLocked(Boolean(res.data.locked));
      setValidation(res.data.validation || null);
      setEditorTab('questions');
      setEditorOpen(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load test draft.');
    } finally {
      setBusy(null);
    }
  };

  const handleFileUpload = (target: 'questions' | 'answers', file: File | undefined) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const text = typeof reader.result === 'string' ? reader.result : '';
      if (target === 'questions') setQuestionsText(text);
      else setAnswersText(text);
      setValidation(null);
    };
    reader.readAsText(file);
  };

  const handleSave = async () => {
    setBusy('save');
    setError(null);
    setNotice(null);
    try {
      const payload: Record<string, unknown> = {
        op: 'save',
        title,
        instructions,
        questionsText,
        answersText,
      };
      if (editingId) {
        payload.testId = editingId;
        payload.expectedVersion = expectedVersion;
      }
      const res = await gasCall<TestSummary>('admin/tests', payload, { token });
      setEditingId(res.data.testId);
      setExpectedVersion(res.data.version);
      setTitle(res.data.title);
      setNotice(`Saved draft "${res.data.title}" (v${res.data.version}).`);
      void loadTests();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save draft.');
    } finally {
      setBusy(null);
    }
  };

  const handleValidate = async (targetTestId?: string) => {
    setBusy('validate');
    setError(null);
    setNotice(null);
    try {
      const payload: Record<string, unknown> = targetTestId
        ? { testId: targetTestId }
        : { questionsText, answersText };
      const res = await gasCall<ValidationResult>('admin/tests/validate', payload, { token });
      setValidation(res.data);
      if (targetTestId) {
        setNotice(
          res.data.ok
            ? 'Validation passed. This test is now VALIDATED and ready to schedule or publish.'
            : `Validation found ${res.data.errors.length} error(s).`,
        );
        void loadTests();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Validation failed.');
    } finally {
      setBusy(null);
    }
  };

  const handlePreview = async () => {
    setBusy('preview');
    setError(null);
    try {
      const payload: Record<string, unknown> = editingId && !questionsText
        ? { op: 'preview', testId: editingId }
        : { op: 'preview', questionsText };
      const res = await gasCall<{ questions: PreviewQuestion[] }>('admin/tests', payload, { token });
      setPreviewQuestions(res.data.questions || []);
      setPreviewOpen(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Preview failed.');
    } finally {
      setBusy(null);
    }
  };

  const handlePublish = async (test: TestSummary) => {
    setBusy(`pub-${test.testId}`);
    setError(null);
    setNotice(null);
    try {
      const res = await gasCall<{ publication: PublicationRecord; note: string }>(
        'admin/tests/publish',
        { op: 'publish', testId: test.testId },
        { token },
      );
      setNotice(
        `Published ${res.data.publication.publicationId} (commit ${
          res.data.publication.commitSha?.slice(0, 7) || 'verified'
        }). ${res.data.note}`,
      );
      void loadTests();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Publish failed.');
    } finally {
      setBusy(null);
    }
  };

  const handleArchive = async (testId: string) => {
    setBusy(`arch-${testId}`);
    setError(null);
    setNotice(null);
    try {
      await gasCall('admin/tests', { op: 'archive', testId }, { token });
      setNotice(`Archived test ${testId}.`);
      void loadTests();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Archive failed.');
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Test Workspace"
        description="Author, upload, validate, preview, and publish paired questions.txt and answers.txt sets."
        actions={
          <>
            <button
              type="button"
              onClick={() => void loadTests()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
            <button
              type="button"
              onClick={openNewDraft}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#1e3a5f] px-4 py-2 text-xs font-semibold text-white hover:bg-[#142842]"
            >
              <Plus className="h-3.5 w-3.5" />
              New Test Draft
            </button>
          </>
        }
      />

      {error && <Banner tone="error" onDismiss={() => setError(null)}>{error}</Banner>}
      {notice && <Banner tone="success" onDismiss={() => setNotice(null)}>{notice}</Banner>}

      {editorOpen ? (
        <section className="rounded-xl border border-slate-200 bg-white">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                {editingId ? `Editing ${editingId} (v${expectedVersion})` : 'New Test Draft'}
              </h2>
              {locked && (
                <p className="text-xs text-amber-700">
                  Attached to an active schedule — content is locked until closed or cancelled.
                </p>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => void handlePreview()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                <Eye className="h-3.5 w-3.5" />
                Preview
              </button>
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => void handleValidate(editingId || undefined)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                {busy === 'validate' ? 'Validating…' : 'Validate'}
              </button>
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => void handleSave()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#1e3a5f] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#142842]"
              >
                <Save className="h-3.5 w-3.5" />
                {busy === 'save' ? 'Saving…' : 'Save Draft'}
              </button>
              <button
                type="button"
                onClick={() => setEditorOpen(false)}
                className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                aria-label="Close editor"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div className="space-y-4 p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="inline-flex rounded-lg bg-slate-100 p-1">
                {(
                  [
                    ['questions', 'questions.txt'],
                    ['answers', 'answers.txt'],
                    ['meta', 'Title & Instructions'],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setEditorTab(key)}
                    className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                      editorTab === key ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              {(editorTab === 'questions' || editorTab === 'answers') && (
                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50">
                  <Upload className="h-3.5 w-3.5" />
                  Upload {editorTab}.txt
                  <input
                    type="file"
                    accept=".txt,text/plain"
                    className="hidden"
                    onChange={(e) => {
                      handleFileUpload(editorTab, e.target.files?.[0]);
                      e.target.value = '';
                    }}
                  />
                </label>
              )}
            </div>

            {editorTab === 'questions' && (
              <textarea
                rows={16}
                value={questionsText}
                onChange={(e) => {
                  setQuestionsText(e.target.value);
                  setValidation(null);
                }}
                placeholder={`Paste questions.txt content here...\n\nExample:\nCLASS 10 ENGLISH TEST\nTotal Questions: 2 | Max Time: 30 Minutes\nQ1. Who wrote "A Letter to God"?\na) G.L. Fuentes\nb) Ruskin Bond\n--> Category 1(comprehension)`}
                className="custom-scroll w-full rounded-lg border border-slate-300 bg-slate-50/50 p-4 font-mono text-xs leading-relaxed text-slate-800 focus:border-[#1e3a5f] focus:bg-white focus:outline-none"
              />
            )}

            {editorTab === 'answers' && (
              <textarea
                rows={16}
                value={answersText}
                onChange={(e) => {
                  setAnswersText(e.target.value);
                  setValidation(null);
                }}
                placeholder={`Paste answers.txt content here...\n\nExample:\n1 => a\n2 => c`}
                className="custom-scroll w-full rounded-lg border border-slate-300 bg-slate-50/50 p-4 font-mono text-xs leading-relaxed text-slate-800 focus:border-[#1e3a5f] focus:bg-white focus:outline-none"
              />
            )}

            {editorTab === 'meta' && (
              <div className="space-y-4">
                <div>
                  <label className="block text-sm font-medium text-slate-700">
                    Test Title (optional override)
                  </label>
                  <input
                    type="text"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="Defaults to first non-empty line of questions.txt"
                    className="mt-1.5 w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm focus:border-[#1e3a5f] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700">
                    Student Instructions
                  </label>
                  <textarea
                    rows={5}
                    value={instructions}
                    onChange={(e) => setInstructions(e.target.value)}
                    placeholder="Shown to students in the pre-exam lobby before starting."
                    className="mt-1.5 w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm focus:border-[#1e3a5f] focus:outline-none"
                  />
                </div>
              </div>
            )}

            {validation && (
              <div className="space-y-3 border-t border-slate-200 pt-4">
                <p
                  className={`text-sm font-semibold ${
                    validation.ok ? 'text-emerald-700' : 'text-red-700'
                  }`}
                >
                  {validation.ok ? 'Validation passed' : 'Validation failed'} ·{' '}
                  {validation.errors.length} error(s) · {validation.warnings.length} warning(s)
                </p>
                {validation.summary && (
                  <p className="text-xs text-slate-600 tabular-nums">
                    {validation.summary.title} · {validation.summary.questionCount} questions (
                    {validation.summary.types.mcq} MCQ, {validation.summary.types.fillup} Fill-up) ·{' '}
                    {validation.summary.durationMin ?? 'No'} min duration
                  </p>
                )}
                {validation.errors.length > 0 && (
                  <ul className="space-y-1 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-900">
                    {validation.errors.map((e, i) => (
                      <li key={i}>
                        <span className="font-mono font-semibold">{e.code}</span>
                        {e.question ? ` (Q${e.question})` : ''}: {e.message}
                      </li>
                    ))}
                  </ul>
                )}
                {validation.warnings.length > 0 && (
                  <ul className="space-y-1 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                    {validation.warnings.map((w, i) => (
                      <li key={i}>
                        <span className="font-mono font-semibold">{w.code}</span>
                        {w.question ? ` (Q${w.question})` : ''}: {w.message}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>
        </section>
      ) : (
        <>
          <div className="inline-flex rounded-lg bg-slate-200/70 p-1">
            {[
              ['', 'All'],
              ['DRAFT', 'Draft'],
              ['VALIDATED', 'Validated'],
              ['ARCHIVED', 'Archived'],
            ].map(([val, label]) => (
              <button
                key={label}
                type="button"
                onClick={() => setStatusFilter(val)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  statusFilter === val
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {loading ? (
            <LoadingRows rows={5} />
          ) : tests.length === 0 ? (
            <EmptyState
              title="No tests found"
              description="Create a new test draft by pasting or uploading a paired questions.txt and answers.txt."
              action={
                <button
                  type="button"
                  onClick={openNewDraft}
                  className="rounded-lg bg-[#1e3a5f] px-4 py-2 text-sm font-semibold text-white hover:bg-[#142842]"
                >
                  Create First Draft
                </button>
              }
            />
          ) : (
            <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                    <tr>
                      <th className="px-5 py-3">Test</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3 text-right">Questions</th>
                      <th className="px-4 py-3 text-right">Duration</th>
                      <th className="px-4 py-3">Updated</th>
                      <th className="px-5 py-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {tests.map((t) => (
                      <tr key={t.testId} className="hover:bg-slate-50/70">
                        <td className="px-5 py-3.5">
                          <p className="font-medium text-slate-900">{t.title}</p>
                          <p className="font-mono text-xs text-slate-500">
                            {t.testId} · v{t.version}
                            {t.locked ? ' · Locked' : ''}
                          </p>
                        </td>
                        <td className={`px-4 py-3.5 text-xs font-semibold ${statusColorClass(t.status)}`}>
                          {t.status}
                        </td>
                        <td className="px-4 py-3.5 text-right font-mono tabular-nums text-slate-700">
                          {t.validation?.summary?.questionCount ?? '—'}
                        </td>
                        <td className="px-4 py-3.5 text-right font-mono tabular-nums text-slate-700">
                          {t.validation?.summary?.durationMin
                            ? `${t.validation.summary.durationMin}m`
                            : '—'}
                        </td>
                        <td className="px-4 py-3.5 text-xs text-slate-500 tabular-nums whitespace-nowrap">
                          {formatIstDateTime(t.updatedAt)}
                        </td>
                        <td className="px-5 py-3.5 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-3 text-xs font-semibold">
                            <button
                              type="button"
                              disabled={busy !== null}
                              onClick={() => void openEditTest(t.testId)}
                              className="text-[#1e3a5f] hover:underline"
                            >
                              Edit
                            </button>
                            {t.status === 'VALIDATED' && (
                              <button
                                type="button"
                                disabled={busy !== null}
                                onClick={() => void handlePublish(t)}
                                className="text-emerald-700 hover:underline"
                              >
                                {busy === `pub-${t.testId}` ? 'Publishing…' : 'Publish'}
                              </button>
                            )}
                            {t.status !== 'ARCHIVED' && !t.locked && (
                              <button
                                type="button"
                                disabled={busy !== null}
                                onClick={() => void handleArchive(t.testId)}
                                className="inline-flex items-center gap-1 text-slate-500 hover:text-red-700"
                              >
                                <Archive className="h-3.5 w-3.5" />
                                Archive
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      )}

      <Modal
        open={previewOpen}
        onClose={() => setPreviewOpen(false)}
        title={`Student preview (${previewQuestions.length} questions)`}
        description="Shows cleaned question text only. Answer keys and source hints are stripped."
        maxWidthClass="max-w-3xl"
      >
        <div className="space-y-4">
          {previewQuestions.map((q) => (
            <div key={q.number} className="border-b border-slate-100 pb-4 last:border-0">
              <p className="text-xs text-slate-500">
                Q{q.number} · {q.category} · {q.type}
              </p>
              <p className="mt-1 text-sm font-medium text-slate-900">{q.stem}</p>
              {Object.keys(q.options).length > 0 && (
                <ul className="mt-2 grid grid-cols-1 gap-1 text-xs text-slate-700 sm:grid-cols-2">
                  {Object.entries(q.options)
                    .sort(([a], [b]) => a.localeCompare(b))
                    .map(([k, v]) => (
                      <li key={k}>
                        <span className="font-mono font-semibold uppercase">{k})</span> {v}
                      </li>
                    ))}
                </ul>
              )}
            </div>
          ))}
        </div>
      </Modal>
    </div>
  );
};

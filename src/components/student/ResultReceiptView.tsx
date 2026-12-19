import React from 'react';
import { ArrowLeft, CheckCircle2, Clock } from 'lucide-react';
import type { SubmissionReceipt } from '../../types/api';
import { formatIstDateTime } from '../../utils/format';

export const ResultReceiptView: React.FC<{
  receipt: SubmissionReceipt;
  onBack: () => void;
  duplicate?: boolean;
}> = ({ receipt, onBack, duplicate }) => {
  const categories = Object.entries(receipt.categoryBreakdown || {});
  const pct = Number(receipt.percentage || 0);

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <button
        type="button"
        onClick={onBack}
        className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-slate-900"
      >
        <ArrowLeft className="h-4 w-4" />
        Back to Examinations
      </button>

      <section className="rounded-xl border border-slate-200 bg-white p-6 sm:p-8">
        <div className="flex flex-col gap-4 border-b border-slate-200 pb-6 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <p className="flex items-center gap-1.5 text-xs font-medium text-emerald-700">
              <CheckCircle2 className="h-4 w-4" />
              {duplicate ? 'Existing submission retrieved' : 'Submission recorded'}
              <span className="text-slate-400">·</span>
              <span className="text-slate-600">{receipt.submissionStatus}</span>
            </p>
            <h1 className="mt-2 text-2xl font-bold tracking-tight text-slate-900">
              {receipt.testTitle || 'Examination Result Receipt'}
            </h1>
            <p className="mt-1 text-sm text-slate-500">
              {receipt.studentName} · Roll {receipt.rollNumber} ·{' '}
              {formatIstDateTime(receipt.submittedAt)}
            </p>
          </div>
          <div className="sm:text-right">
            <p className="font-mono text-3xl font-bold text-slate-900 tabular-nums">
              {receipt.score}/{receipt.totalMarks}
            </p>
            <p
              className={`mt-0.5 font-mono text-sm font-semibold tabular-nums ${
                pct >= 40 ? 'text-emerald-700' : 'text-amber-700'
              }`}
            >
              {pct.toFixed(1)}%
            </p>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-4 border-b border-slate-200 py-6 text-center sm:text-left">
          <div>
            <p className="text-xs font-medium text-slate-500">Correct</p>
            <p className="mt-1 font-mono text-xl font-semibold text-emerald-700 tabular-nums">
              {receipt.correctCount}
            </p>
          </div>
          <div>
            <p className="text-xs font-medium text-slate-500">Incorrect</p>
            <p className="mt-1 font-mono text-xl font-semibold text-red-700 tabular-nums">
              {receipt.incorrectCount}
            </p>
          </div>
          <div>
            <p className="text-xs font-medium text-slate-500">Unanswered</p>
            <p className="mt-1 font-mono text-xl font-semibold text-slate-700 tabular-nums">
              {receipt.unansweredCount}
            </p>
          </div>
        </div>

        {categories.length > 0 && (
          <div className="pt-6">
            <h2 className="text-sm font-semibold text-slate-900">Category breakdown</h2>
            <div className="mt-3 overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-xs font-medium text-slate-500">
                    <th className="py-2 pr-4">Category</th>
                    <th className="py-2 px-4 text-right">Correct</th>
                    <th className="py-2 px-4 text-right">Total</th>
                    <th className="py-2 pl-4 text-right">Accuracy</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {categories.map(([cat, stats]) => {
                    const acc = stats.total > 0 ? (stats.correct / stats.total) * 100 : 0;
                    return (
                      <tr key={cat} className="hover:bg-slate-50/70">
                        <td className="py-2.5 pr-4 font-medium text-slate-800">{cat}</td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-700">
                          {stats.correct}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-700">
                          {stats.total}
                        </td>
                        <td className="py-2.5 pl-4 text-right font-mono tabular-nums text-slate-900">
                          {acc.toFixed(1)}%
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        <div className="mt-6 flex flex-col gap-2 border-t border-slate-200 pt-5 text-xs text-slate-500 sm:flex-row sm:items-center sm:justify-between">
          <p className="font-mono tabular-nums">Receipt ID: {receipt.submissionId}</p>
          <p className="flex items-center gap-1.5">
            <Clock className="h-3.5 w-3.5" />
            Grading source: <span className="font-mono text-slate-700">{receipt.gradingSource}</span>{' '}
            · Verification:{' '}
            <span className="font-mono text-slate-700">{receipt.verificationStatus}</span>
          </p>
        </div>
      </section>
    </div>
  );
};

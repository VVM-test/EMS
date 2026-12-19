import { gasCall } from '../../gas-client.js';
import { ICONS } from '../../icons.js';
import { bannerHtml, emptyStateHtml, loadingRowsHtml, openModal, pageHeaderHtml, paginationHtml } from '../../ui.js';
import { esc, formatDurationSeconds, formatIstDateTime, statusClass } from '../../utils.js';

export function mountResults(container, { token }) {
  const s = {
    data: { items: [], total: 0, page: 1, pageSize: 25 },
    tests: [],
    q: '', testId: '', from: '', to: '', minPct: '', maxPct: '',
    page: 1, loading: true, error: null,
  };

  async function load() {
    s.loading = true; s.error = null; paint();
    try {
      const payload = { op: 'list', page: s.page, pageSize: 25 };
      if (s.q.trim()) payload.q = s.q.trim();
      if (s.testId) payload.testId = s.testId;
      if (s.from) payload.from = s.from;
      if (s.to) payload.to = s.to;
      if (s.minPct !== '') payload.minPct = s.minPct;
      if (s.maxPct !== '') payload.maxPct = s.maxPct;
      const res = await gasCall('admin/results', payload, { token });
      s.data = res.data;
    } catch (err) {
      s.error = err instanceof Error ? err.message : 'Failed to load results.';
    } finally {
      s.loading = false; paint();
    }
  }

  function paint() {
    const header = pageHeaderHtml({
      title: 'Results Ledger',
      description: 'Search and inspect stored examination submissions from the Google Sheets ledger.',
      actionsHtml: `<button type="button" class="btn btn-secondary btn-xs" id="res-refresh">${ICONS.refresh(s.loading ? 'icon-sm spin' : 'icon-sm')} Refresh</button>`,
    });

    const filters = `
      <div class="card card-pad-sm grid-filters">
        <div class="search-wrap">${ICONS.search()}<input type="search" class="input input-sm" id="res-q" value="${esc(s.q)}" placeholder="Student name or roll…" /></div>
        <select class="select select-sm" id="res-test">
          <option value="">All tests</option>
          ${s.tests.map((t) => `<option value="${esc(t.testId)}" ${t.testId === s.testId ? 'selected' : ''}>${esc(t.title)}</option>`).join('')}
        </select>
        <input type="date" class="input input-sm" id="res-from" value="${esc(s.from)}" aria-label="From date" />
        <input type="date" class="input input-sm" id="res-to" value="${esc(s.to)}" aria-label="To date" />
        <div class="flex gap-2">
          <input type="number" min="0" max="100" class="input input-sm tabular" id="res-min" value="${esc(s.minPct)}" placeholder="Min %" />
          <input type="number" min="0" max="100" class="input input-sm tabular" id="res-max" value="${esc(s.maxPct)}" placeholder="Max %" />
        </div>
      </div>
    `;

    let table = '';
    if (s.loading) table = loadingRowsHtml(6);
    else if (!s.data.items.length) {
      table = emptyStateHtml('No submissions match these filters', 'Adjust your search criteria or wait for students to submit examinations.');
    } else {
      table = `<div class="table-wrap"><div class="table-scroll"><table class="data-table">
        <thead><tr><th>Student</th><th>Test ID</th><th class="text-right">Score</th><th class="text-right">%</th><th>Status &amp; Verification</th><th>Submitted (IST)</th><th class="text-right">Detail</th></tr></thead>
        <tbody>
          ${s.data.items
            .map(
              (r) => `<tr>
                <td><div class="fw-500">${esc(r.studentName)}</div><div class="mono text-xs text-muted">${esc(r.rollNumber)}</div></td>
                <td class="mono text-xs">${esc(r.testId)}</td>
                <td class="text-right mono tabular">${r.score}/${r.totalMarks}</td>
                <td class="text-right mono fw-600 tabular">${Number(r.percentage).toFixed(1)}%</td>
                <td class="text-xs"><span class="fw-600 ${statusClass(r.submissionStatus)}">${esc(r.submissionStatus)}</span> · <span class="mono text-muted">${esc(r.gradingSource)} / ${esc(r.verificationStatus)}</span></td>
                <td class="text-xs text-muted tabular" style="white-space:nowrap;">${esc(formatIstDateTime(r.submittedAt))}</td>
                <td class="text-right"><button type="button" class="btn-link" data-det="${esc(r.submissionId)}">Inspect</button></td>
              </tr>`,
            )
            .join('')}
        </tbody>
      </table></div>${paginationHtml(s.data.page, s.data.pageSize, s.data.total)}</div>`;
    }

    container.innerHTML = `<div class="stack">${header}${s.error ? bannerHtml('error', esc(s.error)) : ''}${filters}${table}</div>`;
    container.querySelector('#res-refresh')?.addEventListener('click', () => void load());
    container.querySelector('#res-q')?.addEventListener('change', (e) => { s.q = e.target.value; s.page = 1; void load(); });
    container.querySelector('#res-test')?.addEventListener('change', (e) => { s.testId = e.target.value; s.page = 1; void load(); });
    container.querySelector('#res-from')?.addEventListener('change', (e) => { s.from = e.target.value; s.page = 1; void load(); });
    container.querySelector('#res-to')?.addEventListener('change', (e) => { s.to = e.target.value; s.page = 1; void load(); });
    container.querySelector('#res-min')?.addEventListener('change', (e) => { s.minPct = e.target.value; s.page = 1; void load(); });
    container.querySelector('#res-max')?.addEventListener('change', (e) => { s.maxPct = e.target.value; s.page = 1; void load(); });
    container.querySelectorAll('[data-page]').forEach((b) => b.addEventListener('click', () => { s.page = Number(b.dataset.page); void load(); }));
    container.querySelectorAll('[data-det]').forEach((b) => {
      b.addEventListener('click', async () => {
        try {
          const res = await gasCall('admin/results', { op: 'detail', submissionId: b.dataset.det }, { token });
          const d = res.data;
          const cats = Object.entries(d.submission.categoryBreakdown || {});
          openModal({
            title: `Submission ${d.submission.submissionId}`,
            wide: true,
            bodyHtml: `<div class="stack-sm">
              <div class="summary-box grid-3 text-xs">
                <div><div class="text-muted">Student</div><div class="fw-600 mt-1">${esc(d.submission.studentName)} (${esc(d.submission.rollNumber)})</div></div>
                <div><div class="text-muted">Score</div><div class="mono fw-600 tabular mt-1">${d.submission.score}/${d.submission.totalMarks} (${d.submission.percentage}%)</div></div>
                <div><div class="text-muted">Time Taken</div><div class="mono tabular mt-1">${formatDurationSeconds(d.submission.timeTaken)}</div></div>
                <div><div class="text-muted">Counts</div><div class="mono tabular mt-1">${d.submission.correctCount}✓ / ${d.submission.incorrectCount}✗ / ${d.submission.unansweredCount}—</div></div>
                <div><div class="text-muted">Grading / Verification</div><div class="mono mt-1">${esc(d.submission.gradingSource)} / ${esc(d.submission.verificationStatus)}</div></div>
                <div><div class="text-muted">Publication Commit</div><div class="mono mt-1">${esc(d.publication?.commitSha?.slice(0, 7) || '—')}</div></div>
              </div>
              ${cats.length ? `<div><h3 class="text-sm fw-600">Category breakdown</h3><ul class="list-simple mt-2">${cats.map(([k, v]) => `<li><span>${esc(k)}</span><span class="mono fw-600 tabular">${v.correct}/${v.total}</span></li>`).join('')}</ul></div>` : ''}
              ${bannerHtml('info', esc(d.note))}
            </div>`,
          });
        } catch (err) {
          s.error = err instanceof Error ? err.message : 'Could not load submission detail.';
          paint();
        }
      });
    });
  }

  gasCall('admin/tests', { op: 'list' }, { token }).then((r) => { s.tests = r.data.tests || []; paint(); }).catch(() => {});
  void load();
}

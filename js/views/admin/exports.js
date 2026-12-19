import { gasCall } from '../../gas-client.js';
import { ICONS } from '../../icons.js';
import { bannerHtml, pageHeaderHtml } from '../../ui.js';
import { esc, triggerCsvDownload } from '../../utils.js';

export function mountExports(container, { token }) {
  const s = { tests: [], testId: '', from: '', to: '', busy: null, error: null, notice: null };

  async function runExport(kind) {
    s.busy = kind; s.error = null; s.notice = null; paint();
    try {
      const payload = { kind };
      if (kind === 'results') {
        if (s.testId) payload.testId = s.testId;
        if (s.from) payload.from = s.from;
        if (s.to) payload.to = s.to;
      }
      const res = await gasCall('admin/exports', payload, { token });
      triggerCsvDownload(res.data.filename, res.data.content, res.data.mimeType);
      s.notice = `Downloaded ${res.data.filename} (${res.data.rows} rows).`;
    } catch (err) {
      s.error = err instanceof Error ? err.message : 'Export failed.';
    } finally {
      s.busy = null; paint();
    }
  }

  function paint() {
    const header = pageHeaderHtml({
      title: 'Export Centre',
      description: 'Generate Excel-safe UTF-8 CSV exports with formula-injection protection directly from the backend.',
    });

    container.innerHTML = `
      <div class="stack">
        ${header}
        ${s.error ? bannerHtml('error', esc(s.error)) : ''}
        ${s.notice ? bannerHtml('success', esc(s.notice)) : ''}
        <div class="grid-2">
          <section class="card card-pad stack-sm">
            <div>
              <h2 style="font-size:16px;">Results CSV</h2>
              <p class="text-sm text-muted mt-1">Exports submission ledger rows including gradingSource and verificationStatus columns.</p>
            </div>
            <div>
              <label class="field-label-sm">Test filter</label>
              <select class="select select-sm" id="exp-test">
                <option value="">All examinations</option>
                ${s.tests.map((t) => `<option value="${esc(t.testId)}" ${t.testId === s.testId ? 'selected' : ''}>${esc(t.title)}</option>`).join('')}
              </select>
            </div>
            <div class="grid-2">
              <div><label class="field-label-sm">From date</label><input type="date" class="input input-sm" id="exp-from" value="${esc(s.from)}" /></div>
              <div><label class="field-label-sm">To date</label><input type="date" class="input input-sm" id="exp-to" value="${esc(s.to)}" /></div>
            </div>
            <div>
              <button type="button" class="btn btn-primary" id="exp-results" ${s.busy ? 'disabled' : ''}>${ICONS.download()} ${s.busy === 'results' ? 'Exporting…' : 'Download Results CSV'}</button>
            </div>
          </section>

          <section class="card card-pad flex" style="flex-direction:column;justify-content:space-between;gap:20px;">
            <div>
              <h2 style="font-size:16px;">Student Roster CSV</h2>
              <p class="text-sm text-muted mt-1">Exports non-secret student metadata (studentId, rollNumber, name, contactEmail, active status, createdAt, lastLoginAt). Password hashes are never exported.</p>
            </div>
            <div>
              <button type="button" class="btn btn-secondary" id="exp-students" ${s.busy ? 'disabled' : ''}>${ICONS.download()} ${s.busy === 'students' ? 'Exporting…' : 'Download Students CSV'}</button>
            </div>
          </section>
        </div>

        <section class="card card-pad flex flex-wrap items-center justify-between gap-4">
          <div style="max-width:560px;">
            <h2 style="font-size:16px;">Linked Gmail Directory CSV</h2>
            <p class="text-sm text-muted mt-1">Exports all server-synced student Gmail mappings (rollNumber, studentName, email, verified, addedBy, addedAt) via <code>Code.gs v1.3.0</code>.</p>
          </div>
          <button type="button" class="btn btn-secondary" id="exp-emails" ${s.busy ? 'disabled' : ''}>${ICONS.download()} ${s.busy === 'emails' ? 'Exporting…' : 'Download Gmails CSV'}</button>
        </section>
      </div>
    `;

    container.querySelector('#exp-test')?.addEventListener('change', (e) => { s.testId = e.target.value; });
    container.querySelector('#exp-from')?.addEventListener('change', (e) => { s.from = e.target.value; });
    container.querySelector('#exp-to')?.addEventListener('change', (e) => { s.to = e.target.value; });
    container.querySelector('#exp-results')?.addEventListener('click', () => void runExport('results'));
    container.querySelector('#exp-students')?.addEventListener('click', () => void runExport('students'));
    container.querySelector('#exp-emails')?.addEventListener('click', () => void runExport('emails'));
  }

  paint();
  gasCall('admin/tests', { op: 'list' }, { token }).then((r) => { s.tests = r.data.tests || []; paint(); }).catch(() => {});
}

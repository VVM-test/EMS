import { CONFIG } from '../../config.js';
import { gasCall } from '../../gas-client.js';
import { ICONS } from '../../icons.js';
import { bannerHtml, emptyStateHtml, loadingRowsHtml, pageHeaderHtml } from '../../ui.js';
import { esc, formatIstDateTime, statusClass } from '../../utils.js';

export function mountPublishing(container, { token }) {
  const s = { publications: [], current: null, loading: true, verifying: null, error: null, notice: null };

  async function load() {
    s.loading = true; s.error = null; paint();
    try {
      const res = await gasCall('admin/tests/publish', { op: 'history' }, { token });
      s.publications = res.data.publications || [];
      s.current = res.data.current || null;
    } catch (err) {
      s.error = err instanceof Error ? err.message : 'Failed to load publishing status.';
    } finally {
      s.loading = false; paint();
    }
  }

  async function verify(pubId) {
    s.verifying = pubId; s.error = null; s.notice = null; paint();
    try {
      const res = await gasCall('admin/tests/publish', { op: 'verify', publicationId: pubId }, { token });
      s.notice = `${pubId}: ${res.data.visible ? 'Visible on public CDN.' : 'Not yet propagated.'} ${res.data.note}`;
      void load();
    } catch (err) {
      s.error = err instanceof Error ? err.message : 'Visibility check failed.';
    } finally {
      s.verifying = null; paint();
    }
  }

  function paint() {
    const header = pageHeaderHtml({
      title: 'Repository Publishing',
      description: 'Atomic two-file commits (questions.txt and answers.txt only) to VVM-test/DB-en and CDN visibility checks.',
      actionsHtml: `<button type="button" class="btn btn-secondary btn-xs" id="pub-refresh">${ICONS.refresh(s.loading ? 'icon-sm spin' : 'icon-sm')} Refresh</button>`,
    });

    const curCard = s.current
      ? `<section class="card card-pad">
          <div class="flex flex-wrap items-start justify-between gap-4">
            <div>
              <p class="text-xs text-muted">Latest published pair · <span class="${s.current.visible ? 'st-ok' : 'st-warn'} fw-600">${s.current.visible ? 'Visible on Pages CDN' : 'Pending CDN propagation'}</span></p>
              <h2 style="font-size:20px;margin-top:4px;">${esc(s.current.title)}</h2>
              <p class="mono text-xs text-muted mt-1">${esc(s.current.publicationId)} · Commit ${esc(s.current.commitSha?.slice(0, 7) || '—')} · ${s.current.questionCount} questions</p>
            </div>
            <div class="flex flex-wrap items-center gap-2 shrink-0">
              <a class="btn btn-secondary btn-xs" href="${esc(CONFIG.DB_REPO_URL)}" target="_blank" rel="noreferrer">Open DB-en ${ICONS.external('icon-sm')}</a>
              <button type="button" class="btn btn-primary btn-xs" data-verify="${esc(s.current.publicationId)}" ${s.verifying === s.current.publicationId ? 'disabled' : ''}>${ICONS.checkCircle('icon-sm')} ${s.verifying === s.current.publicationId ? 'Checking…' : 'Verify Visibility'}</button>
            </div>
          </div>
          <div class="grid-2 mt-4 text-xs" style="padding-top:16px;border-top:1px solid var(--border);">
            <div><div class="text-muted">questions.txt SHA-256</div><div class="mono break-all mt-1">${esc(s.current.questionsSha256)}</div></div>
            <div><div class="text-muted">answers.txt SHA-256</div><div class="mono break-all mt-1">${esc(s.current.answersSha256)}</div></div>
          </div>
        </section>`
      : '';

    let table = '';
    if (s.loading) table = loadingRowsHtml(4);
    else if (s.publications.length === 0) {
      table = emptyStateHtml('No publications yet', 'Publish a validated test from the Test Workspace or allow a scheduled window to publish automatically.');
    } else {
      table = `<div class="table-wrap"><div class="table-scroll"><table class="data-table">
        <thead><tr><th>Publication</th><th>Status</th><th>Commit</th><th>Public visibility</th><th>Started</th><th class="text-right">Action</th></tr></thead>
        <tbody>
          ${s.publications
            .map(
              (p) => `<tr>
                <td><div class="fw-500">${esc(p.title)}</div><div class="mono text-xs text-muted">${esc(p.publicationId)}</div>${p.error ? `<div class="text-xs st-err mt-1">${esc(p.error)}</div>` : ''}</td>
                <td class="text-xs fw-600 ${statusClass(p.status)}">${esc(p.status)}</td>
                <td class="mono text-xs">${esc(p.commitSha ? p.commitSha.slice(0, 7) : '—')}</td>
                <td class="text-xs ${p.visible ? 'st-ok fw-600' : 'text-muted'}">${p.visible ? 'Verified' : 'Pending'}</td>
                <td class="text-xs text-muted tabular" style="white-space:nowrap;">${esc(formatIstDateTime(p.startedAt))}</td>
                <td class="text-right">${p.status === 'PUBLISHED' ? `<button type="button" class="btn-link" data-verify="${esc(p.publicationId)}" ${s.verifying === p.publicationId ? 'disabled' : ''}>${s.verifying === p.publicationId ? 'Checking…' : 'Check CDN'}</button>` : ''}</td>
              </tr>`,
            )
            .join('')}
        </tbody>
      </table></div></div>`;
    }

    container.innerHTML = `<div class="stack">${header}${s.error ? bannerHtml('error', esc(s.error)) : ''}${s.notice ? bannerHtml('info', esc(s.notice)) : ''}${curCard}${table}</div>`;
    container.querySelector('#pub-refresh')?.addEventListener('click', () => void load());
    container.querySelectorAll('[data-verify]').forEach((btn) => {
      btn.addEventListener('click', () => void verify(btn.dataset.verify));
    });
  }

  void load();
}

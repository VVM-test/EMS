import { listAuthAuditLogs } from '../../firebase-auth-db.js';
import { gasCall } from '../../gas-client.js';
import { ICONS } from '../../icons.js';
import { bannerHtml, emptyStateHtml, loadingRowsHtml, pageHeaderHtml } from '../../ui.js';
import { esc, formatIstDateTime, statusClass } from '../../utils.js';

export function mountAuditLogs(container, { token, isSuperAdmin, currentAdminUid }) {
  const s = {
    entries: [],
    scope: isSuperAdmin ? 'all' : 'own',
    limit: 100,
    filter: '',
    loading: true,
    error: null,
  };

  async function load() {
    s.loading = true;
    s.error = null;
    paint();
    try {
      const [fbLogs, gasRes] = await Promise.all([
        listAuthAuditLogs({
          limitCount: s.limit,
          onlyOwn: !isSuperAdmin,
          actorUid: currentAdminUid,
        }).catch(() => []),
        token
          ? gasCall('admin/audit-logs', { limit: s.limit }, { token, skipAuthHandler: true }).catch(() => null)
          : Promise.resolve(null),
      ]);

      const merged = [
        ...(fbLogs || []).map((e) => ({ ...e, source: 'Firebase' })),
        ...((gasRes?.data?.entries || []).map((e) => ({ ...e, source: 'GAS' }))),
      ].sort((a, b) => String(b.timestamp || '').localeCompare(String(a.timestamp || '')));

      s.entries = merged.slice(0, s.limit);
      s.scope = gasRes?.data?.scope || (isSuperAdmin ? 'all' : 'own');
    } catch (err) {
      s.error = err instanceof Error ? err.message : 'Failed to load audit logs.';
    } finally {
      s.loading = false;
      paint();
    }
  }

  function paint() {
    const q = s.filter.trim().toLowerCase();
    const visible = q
      ? s.entries.filter(
          (e) =>
            String(e.action || '').toLowerCase().includes(q) ||
            String(e.actorId || '').toLowerCase().includes(q) ||
            String(e.target || '').toLowerCase().includes(q) ||
            String(e.detail || '').toLowerCase().includes(q),
        )
      : s.entries;

    const header = pageHeaderHtml({
      title: 'Audit Logs',
      description:
        s.scope === 'all'
          ? 'Showing Firebase authentication/account events and system audit records (Super Admin view).'
          : 'Showing your own account audit records (Admin scope).',
      actionsHtml: `
        <select class="select select-sm" id="aud-limit" style="width:auto;">
          ${[50, 100, 250, 500].map((n) => `<option value="${n}" ${s.limit === n ? 'selected' : ''}>Latest ${n}</option>`).join('')}
        </select>
        <button type="button" class="btn btn-secondary btn-xs" id="aud-refresh">${ICONS.refresh(s.loading ? 'icon-sm spin' : 'icon-sm')} Refresh</button>
      `,
    });

    const search = `<div class="search-wrap" style="max-width:340px;">${ICONS.search()}<input type="search" class="input input-sm" id="aud-filter" value="${esc(s.filter)}" placeholder="Filter action, actor, or target…" /></div>`;

    let table = '';
    if (s.loading) table = loadingRowsHtml(6);
    else if (!visible.length) table = emptyStateHtml('No audit entries found', 'Authentication and operational actions will be recorded here automatically.');
    else {
      table = `<div class="table-wrap"><div class="table-scroll"><table class="data-table compact">
        <thead><tr><th>Timestamp (IST)</th><th>Actor</th><th>Action</th><th>Target</th><th>Outcome</th><th>Detail</th></tr></thead>
        <tbody>
          ${visible
            .map(
              (e) => `<tr>
                <td class="text-muted tabular" style="white-space:nowrap;">${esc(formatIstDateTime(e.timestamp))}</td>
                <td class="mono" style="white-space:nowrap;">${esc(e.actorType)}: ${esc(e.actorId)}</td>
                <td class="mono fw-500">${esc(e.action)} <span class="text-xs text-muted">(${esc(e.source)})</span></td>
                <td>${esc(e.target || '—')}</td>
                <td class="fw-600 ${statusClass(e.outcome)}">${esc(e.outcome)}</td>
                <td class="text-muted truncate" style="max-width:260px;">${esc(e.detail || '—')}</td>
              </tr>`,
            )
            .join('')}
        </tbody>
      </table></div></div>`;
    }

    container.innerHTML = `<div class="stack">${header}${s.error ? bannerHtml('error', esc(s.error)) : ''}${search}${table}</div>`;
    container.querySelector('#aud-limit')?.addEventListener('change', (e) => { s.limit = Number(e.target.value); void load(); });
    container.querySelector('#aud-refresh')?.addEventListener('click', () => void load());
    container.querySelector('#aud-filter')?.addEventListener('input', (e) => { s.filter = e.target.value; paint(); });
  }

  void load();
}

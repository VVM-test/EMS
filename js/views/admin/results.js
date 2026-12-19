import { deleteLocalIntegrity, formatSneakLogEntry, getLocalIntegrity, getUserContactEmail } from '../../extras.js';
import { gasCall } from '../../gas-client.js';
import { ICONS } from '../../icons.js';
import { bannerHtml, emptyStateHtml, loadingRowsHtml, openModal, pageHeaderHtml, paginationHtml } from '../../ui.js';
import { esc, formatDurationSeconds, formatIstDateTime, statusClass } from '../../utils.js';

export function mountResults(container, { token, isSuperAdmin }) {
  const s = {
    data: { items: [], total: 0, page: 1, pageSize: 25 },
    tests: [],
    q: '', testId: '', from: '', to: '', minPct: '', maxPct: '',
    page: 1, loading: true, error: null, notice: null,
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

    let summaryHtml = '';
    let table = '';
    if (s.loading) table = loadingRowsHtml(6);
    else if (!s.data.items.length) {
      table = emptyStateHtml('No submissions match these filters', 'Adjust your search criteria or wait for students to submit examinations.');
    } else {
      let withSneaks = 0;
      let autoSub = 0;
      let withEmail = 0;
      s.data.items.forEach((r) => {
        const hasServerSneak = r.sneakOuts !== null && r.sneakOuts !== undefined && r.sneakOuts !== '';
        const local = getLocalIntegrity(r.submissionId, r.rollNumber, r.testId);
        const usedS = hasServerSneak ? Number(r.sneakOuts) || 0 : local ? Number(local.sneakOuts) || 0 : 0;
        if (usedS > 0) withSneaks += 1;
        const reason = String(r.autoSubmitReason || local?.autoSubmitReason || 'MANUAL');
        if (reason !== 'MANUAL') autoSub += 1;
        const savedEmail = getUserContactEmail('STUDENT', r.rollNumber);
        if (r.contactEmail || local?.contactEmail || savedEmail?.email) withEmail += 1;
      });
      summaryHtml = `
        <div class="grid-4">
          <div class="card card-pad-sm"><div class="text-xs text-muted">Shown / Total</div><div class="mono fw-700 tabular mt-1" style="font-size:18px;">${s.data.items.length} / ${s.data.total}</div></div>
          <div class="card card-pad-sm"><div class="text-xs text-muted">With Sneak-Outs</div><div class="mono fw-700 tabular mt-1 ${withSneaks > 0 ? 'st-warn' : ''}" style="font-size:18px;">${withSneaks}</div></div>
          <div class="card card-pad-sm"><div class="text-xs text-muted">Auto-Submitted</div><div class="mono fw-700 tabular mt-1 ${autoSub > 0 ? 'st-err' : ''}" style="font-size:18px;">${autoSub}</div></div>
          <div class="card card-pad-sm"><div class="text-xs text-muted">With Verified Email</div><div class="mono fw-700 tabular mt-1 st-ok" style="font-size:18px;">${withEmail}</div></div>
        </div>
      `;
      const anyLocalFallback = s.data.items.some((r) => r.sneakOuts === null || r.sneakOuts === undefined || r.sneakOuts === '' || !r.contactEmail);
      table = `<div class="table-wrap"><div class="table-scroll"><table class="data-table">
        <thead><tr><th>Student</th><th>Test ID</th><th class="text-right">Score</th><th class="text-right">%</th><th class="text-right">Sneak-Outs</th><th>Status &amp; Verification</th><th>Submitted (IST)</th><th class="text-right">Detail</th></tr></thead>
        <tbody>
          ${s.data.items
            .map((r) => {
              const hasServerSneak = r.sneakOuts !== null && r.sneakOuts !== undefined && r.sneakOuts !== '';
              const local = getLocalIntegrity(r.submissionId, r.rollNumber, r.testId);
              const savedEmail = getUserContactEmail('STUDENT', r.rollNumber);
              const contactEmail = r.contactEmail || local?.contactEmail || savedEmail?.email || '';
              const emailLocal = !r.contactEmail && Boolean(contactEmail);
              const maxS = hasServerSneak ? (Number(r.maxSneakOuts) || 3) : local ? (Number(local.maxSneakOuts) || 3) : 3;
              const usedS = hasServerSneak ? (Number(r.sneakOuts) || 0) : local ? (Number(local.sneakOuts) || 0) : null;
              const leftS = usedS !== null ? Math.max(0, maxS - usedS) : null;
              const sneakCls = usedS === null ? 'text-muted' : leftS === 0 ? 'st-err fw-600' : usedS > 0 ? 'st-warn fw-600' : 'text-muted';
              const sneakText = usedS === null ? '—' : `${usedS}/${maxS} (${leftS} left)${!hasServerSneak && local ? '*' : ''}`;
              return `<tr>
                <td>
                  <div class="fw-500">${esc(r.studentName)}</div>
                  <div class="mono text-xs text-muted">${esc(r.rollNumber)}</div>
                  ${contactEmail ? `<div class="text-xs text-muted truncate" style="max-width:220px;" title="${esc(contactEmail)}">${esc(contactEmail)}${emailLocal ? '*' : ''}</div>` : ''}
                </td>
                <td class="mono text-xs">${esc(r.testId)}</td>
                <td class="text-right mono tabular">${r.score}/${r.totalMarks}</td>
                <td class="text-right mono fw-600 tabular">${Number(r.percentage).toFixed(1)}%</td>
                <td class="text-right mono text-xs tabular ${sneakCls}" title="${!hasServerSneak && local ? 'Recorded in this browser' : hasServerSneak ? 'Synced from backend' : 'No sneak-out telemetry stored on current Code.gs'}">${esc(sneakText)}</td>
                <td class="text-xs"><span class="fw-600 ${statusClass(r.submissionStatus)}">${esc(r.submissionStatus)}</span> · <span class="mono text-muted">${esc(r.gradingSource)} / ${esc(r.verificationStatus)}</span></td>
                <td class="text-xs text-muted tabular" style="white-space:nowrap;">${esc(formatIstDateTime(r.submittedAt))}</td>
                <td class="text-right"><button type="button" class="btn-link" data-det="${esc(r.submissionId)}">Inspect</button></td>
              </tr>`;
            })
            .join('')}
        </tbody>
      </table></div>${paginationHtml(s.data.page, s.data.pageSize, s.data.total)}</div>
      ${anyLocalFallback ? bannerHtml('info', 'Entries marked <strong>*</strong> show contact emails, sneak-out counts, or telemetry recorded on this browser only. Deploy <code>Code.gs v1.3.0</code> to persist these fields across all devices.') : ''}`;
    }

    container.innerHTML = `<div class="stack">${header}${s.error ? bannerHtml('error', esc(s.error)) : ''}${s.notice ? bannerHtml('success', esc(s.notice)) : ''}${filters}${summaryHtml}${table}</div>`;
    container.querySelector('#res-refresh')?.addEventListener('click', () => { s.notice = null; void load(); });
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
          const hasServerSneak = d.submission.sneakOuts !== null && d.submission.sneakOuts !== undefined && d.submission.sneakOuts !== '';
          const local = getLocalIntegrity(d.submission.submissionId, d.submission.rollNumber, d.submission.testId);
          const savedEmail = getUserContactEmail('STUDENT', d.submission.rollNumber);
          const contactEmail = d.submission.contactEmail || local?.contactEmail || savedEmail?.email || '';
          const effSneak = hasServerSneak ? Number(d.submission.sneakOuts) || 0 : local ? Number(local.sneakOuts) || 0 : null;
          const effMax = hasServerSneak ? (Number(d.submission.maxSneakOuts) || 3) : local ? (Number(local.maxSneakOuts) || 3) : 3;
          const effReason = d.submission.autoSubmitReason || local?.autoSubmitReason || 'MANUAL';
          const effDevice = d.submission.device || local?.device || '';
          const diag = local?.diagnostics || null;
          const net = d.submission.network || local?.network || null;
          const sneakLog = Array.isArray(d.submission.sneakLog) && d.submission.sneakLog.length
            ? d.submission.sneakLog
            : Array.isArray(local?.sneakLog) ? local.sneakLog : [];
          const hasServerNet = Boolean(d.submission.network);
          const hasServerLog = Array.isArray(d.submission.sneakLog) && d.submission.sneakLog.length > 0;
          const adminNoteText = d.submission.adminNote || '';
          const flaggedCleared = Boolean(d.submission.flaggedCleared);
          openModal({
            title: `Submission ${d.submission.submissionId}`,
            wide: true,
            bodyHtml: `<div class="stack-sm">
              <div class="summary-box grid-3 text-xs">
                <div><div class="text-muted">Student</div><div class="fw-600 mt-1">${esc(d.submission.studentName)} (${esc(d.submission.rollNumber)})</div></div>
                <div><div class="text-muted">Contact Email${!d.submission.contactEmail && contactEmail ? ' (this browser)' : ''}</div><div class="mono mt-1 truncate" title="${esc(contactEmail || '—')}">${esc(contactEmail || '—')}</div></div>
                <div><div class="text-muted">Score</div><div class="mono fw-600 tabular mt-1">${d.submission.score}/${d.submission.totalMarks} (${d.submission.percentage}%)</div></div>
                <div><div class="text-muted">Time Taken</div><div class="mono tabular mt-1">${formatDurationSeconds(d.submission.timeTaken)}</div></div>
                <div><div class="text-muted">Counts</div><div class="mono tabular mt-1">${d.submission.correctCount}✓ / ${d.submission.incorrectCount}✗ / ${d.submission.unansweredCount}—</div></div>
                <div><div class="text-muted">Sneak-Outs${!hasServerSneak && local ? ' (this browser)' : ''}</div><div class="mono fw-600 tabular mt-1 ${effSneak != null && effMax - effSneak <= 0 ? 'st-err' : effSneak > 0 ? 'st-warn' : ''}">${effSneak != null ? `${effSneak}/${effMax} (${Math.max(0, effMax - effSneak)} left)` : '—'}${flaggedCleared ? ' · <span class="st-ok">Cleared</span>' : ''}</div></div>
                <div><div class="text-muted">Submitted Via</div><div class="mono mt-1">${esc(effReason)}</div></div>
                <div><div class="text-muted">Grading / Verification</div><div class="mono mt-1">${esc(d.submission.gradingSource)} / ${esc(d.submission.verificationStatus)}</div></div>
                <div><div class="text-muted">Publication Commit</div><div class="mono mt-1">${esc(d.publication?.commitSha?.slice(0, 7) || 'Drive')}</div></div>
                ${effDevice ? `<div><div class="text-muted">Device</div><div class="mono mt-1">${esc(effDevice)}</div></div>` : ''}
              </div>
              ${
                net
                  ? `<div>
                      <h3 class="text-sm fw-600">Network Telemetry${hasServerNet ? '' : ' (this browser)'}</h3>
                      <div class="summary-box grid-3 text-xs mt-2">
                        <div><div class="text-muted">IP Address</div><div class="mono mt-1">${esc(net.ip || '—')}</div></div>
                        <div><div class="text-muted">Location</div><div class="mono mt-1">${esc(net.location || '—')}${net.zip && net.zip !== 'N/A' ? ` (${esc(net.zip)})` : ''}</div></div>
                        <div><div class="text-muted">ISP / Org</div><div class="mono mt-1 truncate" title="${esc(net.isp || '—')}">${esc(net.isp || '—')}</div></div>
                        <div><div class="text-muted">Coordinates</div><div class="mono mt-1">${esc(net.coords || '—')}</div></div>
                        <div><div class="text-muted">ASN</div><div class="mono mt-1">${esc(net.as || '—')}</div></div>
                        <div><div class="text-muted">Provider</div><div class="mono mt-1">${esc(net.provider || '—')}</div></div>
                      </div>
                    </div>`
                  : ''
              }
              ${
                diag
                  ? `<div>
                      <h3 class="text-sm fw-600">Device &amp; Display Diagnostics (this browser)</h3>
                      <div class="summary-box grid-3 text-xs mt-2">
                        <div><div class="text-muted">Screen / Viewport</div><div class="mono mt-1">${esc(diag.screen)} / ${esc(diag.viewport)}</div></div>
                        <div><div class="text-muted">CPU / Memory</div><div class="mono mt-1">${esc(String(diag.cores))} cores · ${esc(diag.memoryGb)}</div></div>
                        <div><div class="text-muted">Connection</div><div class="mono mt-1">${esc(diag.connection)}</div></div>
                        <div><div class="text-muted">Platform / Touch</div><div class="mono mt-1">${esc(diag.platform)} · ${esc(String(diag.touchPoints))} pts</div></div>
                        <div><div class="text-muted">Timezone / Lang</div><div class="mono mt-1">${esc(diag.timezone)} · ${esc(diag.language)}</div></div>
                        <div><div class="text-muted">GPU Renderer</div><div class="mono mt-1 truncate" title="${esc(diag.gpu)}">${esc(diag.gpu)}</div></div>
                      </div>
                    </div>`
                  : ''
              }
              ${sneakLog.length ? `<div><h3 class="text-sm fw-600">Sneak-Out Event Log${hasServerLog ? '' : ' (this browser)'}</h3><ol class="sneak-log">${sneakLog.map((t) => `<li class="mono">${esc(formatSneakLogEntry(t))}</li>`).join('')}</ol></div>` : ''}
              ${cats.length ? `<div><h3 class="text-sm fw-600">Category breakdown</h3><ul class="list-simple mt-2">${cats.map(([k, v]) => `<li><span>${esc(k)}</span><span class="mono fw-600 tabular">${v.correct}/${v.total}</span></li>`).join('')}</ul></div>` : ''}
              ${
                isSuperAdmin
                  ? `<form id="res-annotate-form" class="summary-box stack-xs">
                      <div class="text-xs fw-600">Super Admin Note &amp; Flag Status</div>
                      <textarea class="textarea" rows="2" name="note" maxlength="600" placeholder="Add an administrative remark (never alters the score row)…">${esc(adminNoteText)}</textarea>
                      <label class="remember-cookie-row">
                        <input type="checkbox" name="flaggedCleared" ${flaggedCleared ? 'checked' : ''} />
                        <span>Mark sneak-out / integrity flag as reviewed &amp; cleared</span>
                      </label>
                      <div class="flex justify-end">
                        <button type="submit" class="btn btn-primary btn-xs">${ICONS.save('icon-sm')} Save Note</button>
                      </div>
                    </form>`
                  : adminNoteText || flaggedCleared
                    ? bannerHtml('info', `${flaggedCleared ? '<strong>Flag reviewed &amp; cleared.</strong> ' : ''}${esc(adminNoteText)}`, { title: 'Administrative note' })
                    : ''
              }
              ${bannerHtml('info', esc(d.note))}
              <div class="modal-foot" style="justify-content:space-between;">
                ${
                  isSuperAdmin && local
                    ? `<button type="button" class="btn btn-secondary btn-xs" id="res-clear-local">Clear Local Integrity Note</button>`
                    : `<span class="text-xs text-muted">${isSuperAdmin ? 'No local telemetry cached for this entry.' : ''}</span>`
                }
                <button type="button" class="btn btn-secondary btn-xs" data-res-close>Close</button>
              </div>
            </div>`,
            onMount(mRoot, close) {
              mRoot.querySelector('[data-res-close]')?.addEventListener('click', close);
              mRoot.querySelector('#res-annotate-form')?.addEventListener('submit', async (ev) => {
                ev.preventDefault();
                const fd = new FormData(ev.target);
                const note = String(fd.get('note') || '').trim();
                const cleared = fd.get('flaggedCleared') === 'on';
                try {
                  await gasCall(
                    'admin/results',
                    { op: 'annotate', submissionId: d.submission.submissionId, note, flaggedCleared: cleared },
                    { token },
                  );
                  s.notice = `Saved administrative note for ${d.submission.submissionId}.`;
                } catch (err) {
                  s.error = err?.code === 'BAD_OP'
                    ? 'Deploy Code.gs v1.3.0 to save administrative notes on results.'
                    : err instanceof Error ? err.message : 'Failed to save note.';
                }
                close();
                void load();
              });
              mRoot.querySelector('#res-clear-local')?.addEventListener('click', () => {
                deleteLocalIntegrity(d.submission.submissionId, d.submission.rollNumber, d.submission.testId);
                s.notice = `Cleared browser-local integrity note for ${d.submission.submissionId}. Google Sheets ledger remains unchanged.`;
                close();
                paint();
              });
            },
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

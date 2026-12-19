import { getPortalSettings } from '../../config.js';
import { gasCall } from '../../gas-client.js';
import { ICONS } from '../../icons.js';
import { bannerHtml, emptyStateHtml, loadingRowsHtml, openModal, pageHeaderHtml } from '../../ui.js';
import { esc, statusClass, toIstDatetimeLocal } from '../../utils.js';

export function mountSchedules(container, { token, isSuperAdmin }) {
  const s = { schedules: [], allTests: [], validatedTests: [], draftTests: [], draftCount: 0, view: 'upcoming', loading: true, busy: null, error: null, notice: null };

  async function load() {
    s.loading = true; s.error = null; paint();
    try {
      const [sr, tr] = await Promise.all([
        gasCall('admin/schedules', { op: 'list', view: s.view }, { token }),
        gasCall('admin/tests', { op: 'list' }, { token }),
      ]);
      const allTests = Array.isArray(tr.data?.tests) ? tr.data.tests : [];
      const norm = (st) => String(st || '').trim().toUpperCase();
      s.allTests = allTests;
      s.schedules = Array.isArray(sr.data?.schedules) ? sr.data.schedules : [];
      s.validatedTests = allTests.filter((t) => norm(t.status) === 'VALIDATED');
      s.draftTests = allTests.filter((t) => norm(t.status) === 'DRAFT');
      s.draftCount = s.draftTests.length;
    } catch (err) {
      s.error = err instanceof Error ? err.message : 'Failed to load schedules.';
    } finally {
      s.loading = false; paint();
    }
  }

  function openForm(target = null) {
    const defTest = target?.testId || s.validatedTests[0]?.testId || '';
    const defDur = target?.durationMin || s.validatedTests[0]?.validation?.summary?.durationMin || 60;
    const defMaxSneak = Number(target?.maxSneakOuts) || getPortalSettings().maxSneakOuts;
    const nowIso = new Date().toISOString();
    const twoHrsIso = new Date(Date.now() + 2 * 3600000).toISOString();
    const defOpen = target ? toIstDatetimeLocal(target.opensAt) : toIstDatetimeLocal(nowIso);
    const defClose = target ? toIstDatetimeLocal(target.closesAt) : toIstDatetimeLocal(twoHrsIso);

    openModal({
      title: target ? `Reschedule ${target.scheduleId}` : 'Schedule Examination',
      description: 'Times are interpreted in Asia/Kolkata (IST).',
      bodyHtml: `
        <form id="sch-form" class="stack-sm">
          ${
            !target
              ? `<div><label class="field-label">Validated test</label>
                  <select class="select" name="testId" required ${s.validatedTests.length === 0 ? 'disabled' : ''}>
                    <option value="">${s.validatedTests.length === 0 ? 'No validated tests available' : 'Select a validated test…'}</option>
                    ${s.validatedTests.map((t) => `<option value="${esc(t.testId)}" ${t.testId === defTest ? 'selected' : ''}>${esc(t.title)} (${esc(t.testId)})</option>`).join('')}
                  </select>
                  ${
                    s.validatedTests.length === 0
                      ? `<p class="text-xs st-warn mt-2">${s.draftCount > 0 ? `You have ${s.draftCount} DRAFT test(s) that are not validated yet.` : 'No validated tests exist yet.'} Open <strong>Test Workspace</strong> and click <strong>Validate</strong> so the test passes with 0 errors before scheduling.</p>`
                      : s.draftCount > 0
                        ? `<p class="text-xs text-muted mt-1">${s.draftCount} DRAFT test(s) are hidden until validated in Test Workspace.</p>`
                        : ''
                  }
                </div>`
              : ''
          }
          <div class="grid-2">
            <div><label class="field-label">Opens at (IST)</label><input class="input" type="datetime-local" name="opensAt" value="${esc(defOpen)}" required /></div>
            <div><label class="field-label">Closes at (IST)</label><input class="input" type="datetime-local" name="closesAt" value="${esc(defClose)}" required /></div>
          </div>
          <div class="grid-2">
            <div><label class="field-label">Duration (minutes)</label><input class="input tabular" type="number" min="1" max="300" name="durationMin" value="${defDur}" required /></div>
            <div><label class="field-label">Max Sneak-Outs (1–20)</label><input class="input tabular" type="number" min="1" max="20" name="maxSneakOuts" value="${defMaxSneak}" required /></div>
          </div>
          ${!target ? `<label class="flex items-center gap-2 text-sm"><input type="checkbox" name="enabled" checked /> Enable automatic publishing and student access</label>` : ''}
          <div class="modal-foot">
            <button type="button" class="btn btn-secondary" data-cancel-sch>Cancel</button>
            <button type="submit" class="btn btn-primary" ${!target && s.validatedTests.length === 0 ? 'disabled' : ''}>${target ? 'Save Changes' : 'Create Schedule'}</button>
          </div>
        </form>
      `,
      onMount(mRoot, close) {
        mRoot.querySelector('[data-cancel-sch]')?.addEventListener('click', close);
        mRoot.querySelector('#sch-form')?.addEventListener('submit', async (e) => {
          e.preventDefault();
          const fd = new FormData(e.target);
          s.error = null; s.notice = null;
          try {
            const maxSneakOuts = Math.min(20, Math.max(1, Number(fd.get('maxSneakOuts')) || getPortalSettings().maxSneakOuts));
            if (target) {
              await gasCall('admin/schedules', { op: 'reschedule', scheduleId: target.scheduleId, opensAt: fd.get('opensAt'), closesAt: fd.get('closesAt'), durationMin: Number(fd.get('durationMin')), maxSneakOuts }, { token });
              s.notice = `Updated ${target.scheduleId}.`;
            } else {
              await gasCall('admin/schedules', { op: 'create', testId: fd.get('testId'), opensAt: fd.get('opensAt'), closesAt: fd.get('closesAt'), durationMin: Number(fd.get('durationMin')), maxSneakOuts, enabled: fd.get('enabled') === 'on' }, { token });
              s.notice = 'Examination schedule created.';
            }
            close();
            await syncNow(true);
            void load();
          } catch (err) {
            s.error = err instanceof Error ? err.message : 'Could not save schedule.';
            close();
            paint();
          }
        });
      },
    });
  }

  async function syncNow(silent = false) {
    if (!silent) { s.busy = 'sync'; s.error = null; s.notice = null; paint(); }
    try {
      await gasCall('admin/schedules', { op: 'sync' }, { token });
      if (!silent) {
        s.notice = 'Scheduler synced — due exams are published, linked, and checked for student visibility.';
        await load();
      }
    } catch (err) {
      const isBadOp = err && err.code === 'BAD_OP';
      if (!silent) {
        s.error = isBadOp
          ? 'Automatic sync requires the small Code.gs update (add op: "sync" to Schedules.handle). For now, run triggerTick() in Apps Script.'
          : err instanceof Error ? err.message : 'Sync failed.';
      }
    } finally {
      if (!silent) { s.busy = null; paint(); }
    }
  }

  async function runOp(scheduleId, op, extra = {}) {
    s.busy = scheduleId; s.error = null; s.notice = null; paint();
    try {
      await gasCall('admin/schedules', { op, scheduleId, ...extra }, { token });
      s.notice = `Updated schedule ${scheduleId}.`;
      if (op === 'setEnabled' && extra.enabled) await syncNow(true);
      void load();
    } catch (err) {
      s.error = err instanceof Error ? err.message : 'Schedule update failed.';
    } finally {
      s.busy = null; paint();
    }
  }

  async function validateDraft(testId) {
    s.busy = `val-${testId}`; s.error = null; s.notice = null; paint();
    try {
      const res = await gasCall('admin/tests/validate', { testId }, { token });
      if (res.data?.ok) {
        s.notice = `Test ${testId} validated and is now ready to schedule! Click "Schedule Exam" above.`;
        await load();
      } else {
        const errs = res.data?.errors || [];
        const detail = errs.slice(0, 3).map((e) => `${e.code}${e.question ? ` (Q${e.question})` : ''}: ${e.message}`).join(' | ');
        s.error = `Validation failed for ${testId} (${errs.length} error(s))${detail ? ` — ${detail}` : ''}`;
      }
    } catch (err) {
      s.error = err instanceof Error ? err.message : 'Validation failed.';
    } finally {
      s.busy = null; paint();
    }
  }

  function paint() {
    const header = pageHeaderHtml({
      title: 'Examination Scheduler',
      description: 'Schedule any validated test at any time (IST). Multiple tests can run simultaneously with no one-test-per-day limit.',
      actionsHtml: `
        <button type="button" class="btn btn-secondary btn-xs" id="sch-sync" ${s.busy ? 'disabled' : ''}>${ICONS.checkCircle('icon-sm')} ${s.busy === 'sync' ? 'Syncing…' : 'Sync & Publish Now'}</button>
        <button type="button" class="btn btn-secondary btn-xs" id="sch-refresh">${ICONS.refresh(s.loading ? 'icon-sm spin' : 'icon-sm')} Refresh</button>
        <button type="button" class="btn btn-primary btn-xs" id="sch-new">${ICONS.plus('icon-sm')} Schedule Exam</button>
      `,
    });

    const tabs = `<div class="segmented">
      ${[
        ['upcoming', 'Upcoming / Active'],
        ['all', 'All'],
        ['past', 'Past / Closed'],
      ]
        .map(([v, lbl]) => `<button type="button" class="seg-btn ${s.view === v ? 'active' : ''}" data-view="${v}">${lbl}</button>`)
        .join('')}
    </div>`;

    let table = '';
    if (s.loading) table = loadingRowsHtml(4);
    else if (s.schedules.length === 0) {
      table = emptyStateHtml(
        'No schedules in this view',
        s.validatedTests.length === 0 && s.draftCount > 0
          ? `You have ${s.draftCount} DRAFT test(s) in Test Workspace. Validate a test with 0 errors so it appears in the Scheduler.`
          : 'Schedule any validated test for any time window — multiple tests can run concurrently.',
      );
    } else {
      table = `<div class="table-wrap"><div class="table-scroll"><table class="data-table">
        <thead><tr><th>Examination</th><th>Window (IST)</th><th class="text-right">Duration</th><th>Status</th><th class="text-right">Actions</th></tr></thead>
        <tbody>
          ${s.schedules
            .map(
              (x) => `<tr>
                <td>
                  <div class="fw-500">${esc(x.testTitle)}</div>
                  <div class="mono text-xs text-muted">${esc(x.scheduleId)} · ${x.enabled ? 'Enabled' : 'Disabled'}${x.publicationId ? ` · ${esc(x.publicationId)}` : ''}</div>
                  ${x.lastError ? `<div class="text-xs st-err mt-1">${esc(x.lastError)}</div>` : ''}
                </td>
                <td class="text-xs tabular" style="white-space:nowrap;"><div>${esc(x.opensAtIst)}</div><div class="text-muted">to ${esc(x.closesAtIst)}</div></td>
                <td class="text-right mono tabular">
                  <div>${x.durationMin}m</div>
                  <div class="text-xs text-muted">${Number(x.maxSneakOuts) || getPortalSettings().maxSneakOuts} max switches</div>
                </td>
                <td class="text-xs fw-600 ${statusClass(x.status)}">${esc(x.status)}</td>
                <td class="text-right" style="white-space:nowrap;">
                  <div class="inline-flex items-center gap-3">
                    ${['SCHEDULED', 'PUBLISH_FAILED', 'PUBLISHED'].includes(x.status) ? `<button type="button" class="btn-link ok" data-op="publishNow" data-id="${esc(x.scheduleId)}">Publish Now</button>` : ''}
                    ${['SCHEDULED', 'PUBLISH_FAILED', 'PUBLISHED'].includes(x.status) || (isSuperAdmin && x.status === 'AVAILABLE') ? `<button type="button" class="btn-link" data-edit="${esc(x.scheduleId)}">Edit</button>` : ''}
                    ${['SCHEDULED', 'PUBLISHED', 'AVAILABLE'].includes(x.status) ? `<button type="button" class="btn-link muted" data-toggle="${esc(x.scheduleId)}" data-en="${!x.enabled}">${x.enabled ? 'Disable' : 'Enable'}</button>` : ''}
                    ${x.status === 'AVAILABLE' ? `<button type="button" class="btn-link warn" data-op="closeNow" data-id="${esc(x.scheduleId)}">Close Now</button>` : ''}
                    ${['SCHEDULED', 'PUBLISH_FAILED', 'PUBLISHED'].includes(x.status) ? `<button type="button" class="btn-link err" data-op="cancel" data-id="${esc(x.scheduleId)}">Cancel</button>` : ''}
                    ${['CLOSED', 'CANCELLED'].includes(x.status) ? `<button type="button" class="btn-link muted" data-op="archive" data-id="${esc(x.scheduleId)}">Archive</button>` : ''}
                  </div>
                </td>
              </tr>`,
            )
            .join('')}
        </tbody>
      </table></div></div>`;
    }

    const normStatus = (st) => String(st || '').trim().toUpperCase();
    const readyHint = s.loading
      ? ''
      : s.validatedTests.length > 0
        ? bannerHtml(
            'info',
            `<strong>${s.validatedTests.length} validated test(s)</strong> ready to schedule — click <strong>Schedule Exam</strong> above to pick one and set its time window.${s.draftCount > 0 ? ` (${s.draftCount} draft(s) hidden until validated.)` : ''}`,
          )
        : s.allTests.length === 0
          ? bannerHtml(
              'warning',
              `The backend returned <strong>0 tests</strong>. Open <strong>Test Workspace</strong>, create and save a test, then validate it with 0 errors.`,
            )
          : bannerHtml(
              'warning',
              `<strong>0 validated tests</strong> found (${s.allTests.length} total test(s) on server). Only tests with status <strong>VALIDATED</strong> can be scheduled:<ul class="issue-list warn mt-2">${s.allTests
                .map(
                  (t) => `<li><strong>${esc(t.title)}</strong> <span class="mono text-xs">(${esc(t.testId)})</span> — status: <span class="fw-600">${esc(t.status || 'UNKNOWN')}</span>${normStatus(t.status) === 'DRAFT' ? ` <button type="button" class="btn-link ok" data-val-now="${esc(t.testId)}" ${s.busy ? 'disabled' : ''}>${s.busy === `val-${t.testId}` ? 'Validating…' : 'Validate Now'}</button>` : ''}</li>`,
                )
                .join('')}</ul>`,
            );

    container.innerHTML = `<div class="stack">${header}${s.error ? bannerHtml('error', esc(s.error)) : ''}${s.notice ? bannerHtml('success', esc(s.notice)) : ''}${readyHint}<div class="stack-sm">${tabs}${table}</div></div>`;
    container.querySelector('#sch-sync')?.addEventListener('click', () => void syncNow(false));
    container.querySelector('#sch-refresh')?.addEventListener('click', () => void load());
    container.querySelector('#sch-new')?.addEventListener('click', () => openForm(null));
    container.querySelectorAll('[data-view]').forEach((b) => b.addEventListener('click', () => { s.view = b.dataset.view; void load(); }));
    container.querySelectorAll('[data-edit]').forEach((b) => b.addEventListener('click', () => openForm(s.schedules.find((x) => x.scheduleId === b.dataset.edit))));
    container.querySelectorAll('[data-toggle]').forEach((b) => b.addEventListener('click', () => void runOp(b.dataset.toggle, 'setEnabled', { enabled: b.dataset.en === 'true' })));
    container.querySelectorAll('[data-op]').forEach((b) => b.addEventListener('click', () => void runOp(b.dataset.id, b.dataset.op)));
    container.querySelectorAll('[data-val-now]').forEach((b) => b.addEventListener('click', () => void validateDraft(b.dataset.valNow)));
  }

  void load();
}

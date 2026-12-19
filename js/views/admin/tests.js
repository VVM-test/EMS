import { bindDropZone } from '../../extras.js';
import { gasCall } from '../../gas-client.js';
import { ICONS } from '../../icons.js';
import { bannerHtml, emptyStateHtml, loadingRowsHtml, openModal, pageHeaderHtml } from '../../ui.js';
import { esc, formatIstDateTime, statusClass } from '../../utils.js';

export function mountTests(container, { token, isSuperAdmin, navigate }) {
  const s = {
    tests: [],
    statusFilter: '',
    loading: true,
    error: null,
    notice: null,
    editorOpen: false,
    editingId: null,
    editingStatus: null,
    expectedVersion: undefined,
    title: '',
    instructions: '',
    questionsText: '',
    answersText: '',
    locked: false,
    dirty: false,
    editorTab: 'questions',
    validation: null,
    busy: null,
  };

  async function load() {
    s.loading = true;
    s.error = null;
    paint();
    try {
      const payload = { op: 'list' };
      if (s.statusFilter) payload.status = s.statusFilter;
      const res = await gasCall('admin/tests', payload, { token });
      s.tests = res.data.tests || [];
    } catch (err) {
      s.error = err instanceof Error ? err.message : 'Failed to load tests.';
    } finally {
      s.loading = false;
      paint();
    }
  }

  function renderValidation() {
    const v = s.validation;
    if (!v) return '';
    return `
      <div class="mt-4" style="padding-top:16px;border-top:1px solid var(--border);">
        <p class="text-sm fw-600 ${v.ok ? 'st-ok' : 'st-err'}">${v.ok ? 'Validation passed' : 'Validation failed'} · ${v.errors.length} error(s) · ${v.warnings.length} warning(s)</p>
        ${v.summary ? `<p class="text-xs text-muted tabular mt-1">${esc(v.summary.title)} · ${v.summary.questionCount} questions (${v.summary.types.mcq} MCQ, ${v.summary.types.fillup} Fill-up) · ${v.summary.durationMin ?? 'No'} min duration</p>` : ''}
        ${v.errors.length ? `<ul class="issue-list err">${v.errors.map((e) => `<li><span class="mono fw-600">${esc(e.code)}</span>${e.question ? ` (Q${e.question})` : ''}: ${esc(e.message)}</li>`).join('')}</ul>` : ''}
        ${v.warnings.length ? `<ul class="issue-list warn">${v.warnings.map((w) => `<li><span class="mono fw-600">${esc(w.code)}</span>${w.question ? ` (Q${w.question})` : ''}: ${esc(w.message)}</li>`).join('')}</ul>` : ''}
      </div>
    `;
  }

  function paint() {
    const header = pageHeaderHtml({
      title: 'Test Workspace',
      description: 'Author, upload, validate, preview, and publish paired questions.txt and answers.txt sets.',
      actionsHtml: `
        <button type="button" class="btn btn-secondary btn-xs" id="t-refresh">${ICONS.refresh(s.loading ? 'icon-sm spin' : 'icon-sm')} Refresh</button>
        <button type="button" class="btn btn-primary btn-xs" id="t-new">${ICONS.plus('icon-sm')} New Test Draft</button>
      `,
    });

    let body = '';
    if (s.editorOpen) {
      body = `
        <section class="card">
          <div class="card-header">
            <div>
              <h2 class="text-sm fw-600" style="font-size:16px;">${s.editingId ? `Editing ${esc(s.editingId)} (v${s.expectedVersion})${s.editingStatus ? ` · <span class="${statusClass(s.editingStatus)}">${esc(s.editingStatus)}</span>` : ''}` : 'New Test Draft'}</h2>
              ${s.locked ? `<p class="text-xs st-warn mt-1">${isSuperAdmin ? 'Attached to an active schedule — Super Admin override enabled.' : 'Attached to an active schedule — content is locked until closed or cancelled.'}</p>` : ''}
            </div>
            <div class="flex flex-wrap items-center gap-2">
              <button type="button" class="btn btn-secondary btn-xs" id="t-exp-q" ${!s.questionsText.trim() ? 'disabled' : ''}>${ICONS.download('icon-sm')} Export Q</button>
              <button type="button" class="btn btn-secondary btn-xs" id="t-exp-a" ${!s.answersText.trim() ? 'disabled' : ''}>${ICONS.download('icon-sm')} Export A</button>
              <button type="button" class="btn btn-secondary btn-xs" id="t-preview" ${s.busy ? 'disabled' : ''}>${ICONS.eye('icon-sm')} Preview</button>
              <button type="button" class="btn btn-secondary btn-xs" id="t-save" ${s.busy ? 'disabled' : ''}>${ICONS.save('icon-sm')} ${s.busy === 'save' ? 'Saving…' : 'Save Draft'}</button>
              <button type="button" class="btn btn-primary btn-xs" id="t-validate" ${s.busy ? 'disabled' : ''}>${ICONS.checkCircle('icon-sm')} ${s.busy === 'validate' ? 'Validating…' : 'Validate'}</button>
              <button type="button" class="modal-close" id="t-close-ed" aria-label="Close editor">${ICONS.x()}</button>
            </div>
          </div>

          <div class="card-pad stack-sm">
            <div class="flex flex-wrap items-center justify-between gap-3">
              <div class="segmented">
                ${[
                  ['questions', 'questions.txt'],
                  ['answers', 'answers.txt'],
                  ['meta', 'Title & Instructions'],
                ]
                  .map(([k, lbl]) => `<button type="button" class="seg-btn ${s.editorTab === k ? 'active' : ''}" data-ed-tab="${k}">${lbl}</button>`)
                  .join('')}
              </div>
              ${
                s.editorTab === 'questions' || s.editorTab === 'answers'
                  ? `<div class="drop-zone w-full" id="t-drop-zone">
                      <span>${ICONS.upload('icon-sm')} Drag &amp; drop <strong>${s.editorTab}.txt</strong> here, or choose a file</span>
                      <label class="btn btn-secondary btn-xs" style="cursor:pointer;">Browse ${s.editorTab}.txt<input type="file" accept=".txt,text/plain" hidden id="t-upload" /></label>
                    </div>`
                  : ''
              }
            </div>

            ${
              s.editorTab === 'questions'
                ? `<textarea rows="16" class="textarea textarea-code" id="t-q-text" placeholder="Paste questions.txt content here…">${esc(s.questionsText)}</textarea>`
                : s.editorTab === 'answers'
                  ? `<textarea rows="16" class="textarea textarea-code" id="t-a-text" placeholder="Paste answers.txt content here…\n\nExample:\n1 => a\n2 => c">${esc(s.answersText)}</textarea>`
                  : `<div class="stack-sm">
                      <div>
                        <label class="field-label">Test Title (optional override)</label>
                        <input class="input" id="t-title" type="text" value="${esc(s.title)}" placeholder="Defaults to first non-empty line of questions.txt" />
                      </div>
                      <div>
                        <label class="field-label">Student Instructions</label>
                        <textarea class="textarea" rows="5" id="t-instr" placeholder="Shown to students in the pre-exam lobby before starting.">${esc(s.instructions)}</textarea>
                      </div>
                    </div>`
            }

            ${renderValidation()}
          </div>
        </section>
      `;
    } else {
      const filters = `
        <div class="segmented">
          ${[
            ['', 'All'],
            ['DRAFT', 'Draft'],
            ['VALIDATED', 'Validated'],
            ['ARCHIVED', 'Archived'],
          ]
            .map(([v, lbl]) => `<button type="button" class="seg-btn ${s.statusFilter === v ? 'active' : ''}" data-st="${v}">${lbl}</button>`)
            .join('')}
        </div>
      `;

      let table = '';
      if (s.loading) table = loadingRowsHtml(5);
      else if (s.tests.length === 0) {
        table = emptyStateHtml(
          'No tests found',
          'Create a new test draft by pasting or uploading a paired questions.txt and answers.txt.',
          `<button type="button" class="btn btn-primary" id="t-empty-new">Create First Draft</button>`,
        );
      } else {
        table = `<div class="table-wrap"><div class="table-scroll">
          <table class="data-table">
            <thead>
              <tr>
                <th>Test</th>
                <th>Status</th>
                <th class="text-right">Questions</th>
                <th class="text-right">Duration</th>
                <th>Updated</th>
                <th class="text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              ${s.tests
                .map(
                  (t) => `<tr>
                    <td>
                      <div class="fw-500">${esc(t.title)}</div>
                      <div class="mono text-xs text-muted">${esc(t.testId)} · v${t.version}${t.locked ? ' · Locked' : ''}</div>
                    </td>
                    <td class="text-xs fw-600 ${statusClass(t.status)}">${esc(t.status)}</td>
                    <td class="text-right mono tabular">${t.validation?.summary?.questionCount ?? '—'}</td>
                    <td class="text-right mono tabular">${t.validation?.summary?.durationMin ? `${t.validation.summary.durationMin}m` : '—'}</td>
                    <td class="text-xs text-muted tabular" style="white-space:nowrap;">${esc(formatIstDateTime(t.updatedAt))}</td>
                    <td class="text-right" style="white-space:nowrap;">
                      <div class="inline-flex items-center gap-3">
                        <button type="button" class="btn-link" data-edit="${esc(t.testId)}">Edit</button>
                        <button type="button" class="btn-link muted" data-clone="${esc(t.testId)}" ${s.busy ? 'disabled' : ''}>Clone</button>
                        ${t.status === 'DRAFT' ? `<button type="button" class="btn-link ok" data-val="${esc(t.testId)}" ${s.busy ? 'disabled' : ''}>${s.busy === `val-${t.testId}` ? 'Validating…' : 'Validate'}</button>` : ''}
                        ${t.status === 'VALIDATED' && navigate ? `<button type="button" class="btn-link" data-sch="${esc(t.testId)}">Schedule</button>` : ''}
                        ${t.status === 'VALIDATED' ? `<button type="button" class="btn-link ok" data-pub="${esc(t.testId)}" ${s.busy ? 'disabled' : ''}>${s.busy === `pub-${t.testId}` ? 'Publishing…' : 'Publish'}</button>` : ''}
                        ${t.status !== 'ARCHIVED' && !t.locked ? `<button type="button" class="btn-link muted" data-arch="${esc(t.testId)}" ${s.busy ? 'disabled' : ''}>Archive</button>` : ''}
                      </div>
                    </td>
                  </tr>`,
                )
                .join('')}
            </tbody>
          </table>
        </div></div>`;
      }
      body = `<div class="stack-sm">${filters}${table}</div>`;
    }

    container.innerHTML = `<div class="stack">${header}${s.error ? bannerHtml('error', esc(s.error), { dismissId: 't-err' }) : ''}${s.notice ? bannerHtml('success', esc(s.notice), { dismissId: 't-ok' }) : ''}${body}</div>`;

    container.querySelector('[data-dismiss="t-err"]')?.addEventListener('click', () => { s.error = null; paint(); });
    container.querySelector('[data-dismiss="t-ok"]')?.addEventListener('click', () => { s.notice = null; paint(); });
    container.querySelector('#t-refresh')?.addEventListener('click', () => void load());

    const openNew = () => {
      s.editingId = null;
      s.editingStatus = null;
      s.expectedVersion = undefined;
      s.title = '';
      s.instructions = '';
      s.questionsText = '';
      s.answersText = '';
      s.locked = false;
      s.dirty = false;
      s.validation = null;
      s.editorTab = 'questions';
      s.editorOpen = true;
      s.error = null;
      s.notice = null;
      paint();
    };
    container.querySelector('#t-new')?.addEventListener('click', openNew);
    container.querySelector('#t-empty-new')?.addEventListener('click', openNew);
    container.querySelector('#t-close-ed')?.addEventListener('click', () => { s.editorOpen = false; paint(); });

    container.querySelectorAll('[data-st]').forEach((btn) => {
      btn.addEventListener('click', () => { s.statusFilter = btn.dataset.st; void load(); });
    });
    container.querySelectorAll('[data-ed-tab]').forEach((btn) => {
      btn.addEventListener('click', () => { s.editorTab = btn.dataset.edTab; paint(); });
    });

    const downloadTxt = (filename, content) => {
      const blob = new Blob([String(content || '')], { type: 'text/plain;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    };
    const slug = (s.title || s.editingId || 'test').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'test';
    container.querySelector('#t-exp-q')?.addEventListener('click', () => downloadTxt(`${slug}-questions.txt`, s.questionsText));
    container.querySelector('#t-exp-a')?.addEventListener('click', () => downloadTxt(`${slug}-answers.txt`, s.answersText));

    container.querySelector('#t-q-text')?.addEventListener('input', (e) => { s.questionsText = e.target.value; s.dirty = true; s.validation = null; });
    container.querySelector('#t-a-text')?.addEventListener('input', (e) => { s.answersText = e.target.value; s.dirty = true; s.validation = null; });
    container.querySelector('#t-title')?.addEventListener('input', (e) => { s.title = e.target.value; s.dirty = true; });
    container.querySelector('#t-instr')?.addEventListener('input', (e) => { s.instructions = e.target.value; s.dirty = true; });

    bindDropZone(container.querySelector('#t-drop-zone'), container.querySelector('#t-upload'), {
      acceptExtensions: ['.txt'],
      onLoaded(text) {
        if (s.editorTab === 'questions') s.questionsText = text;
        else s.answersText = text;
        s.dirty = true;
        s.validation = null;
        s.notice = `Loaded ${s.editorTab}.txt — click Validate when ready.`;
        paint();
      },
      onError(msg) {
        s.error = msg;
        paint();
      },
    });

    container.querySelector('#t-save')?.addEventListener('click', async () => {
      s.busy = 'save'; s.error = null; s.notice = null; paint();
      try {
        const payload = { op: 'save', title: s.title, instructions: s.instructions, questionsText: s.questionsText, answersText: s.answersText };
        if (s.editingId) { payload.testId = s.editingId; payload.expectedVersion = s.expectedVersion; }
        const res = await gasCall('admin/tests', payload, { token });
        s.editingId = res.data.testId;
        s.editingStatus = res.data.status;
        s.expectedVersion = res.data.version;
        s.title = res.data.title;
        s.dirty = false;
        s.notice = `Saved draft "${res.data.title}" (v${res.data.version}). Status is ${res.data.status}${res.data.status === 'DRAFT' ? ' — click Validate to make it available in the Scheduler.' : '.'}`;
        void load();
      } catch (err) {
        s.error = err instanceof Error ? err.message : 'Failed to save draft.';
      } finally {
        s.busy = null; paint();
      }
    });

    container.querySelector('#t-validate')?.addEventListener('click', async () => {
      s.busy = 'validate'; s.error = null; s.notice = null; paint();
      try {
        if ((!s.editingId || s.dirty) && (!s.locked || isSuperAdmin)) {
          if (!s.questionsText.trim() || !s.answersText.trim()) {
            throw new Error('Paste or upload both questions.txt and answers.txt before validating.');
          }
          const savePayload = { op: 'save', title: s.title, instructions: s.instructions, questionsText: s.questionsText, answersText: s.answersText };
          if (s.editingId) { savePayload.testId = s.editingId; savePayload.expectedVersion = s.expectedVersion; }
          const saved = await gasCall('admin/tests', savePayload, { token });
          s.editingId = saved.data.testId;
          s.editingStatus = saved.data.status;
          s.expectedVersion = saved.data.version;
          s.title = saved.data.title;
          s.dirty = false;
        }
        const payload = s.editingId ? { testId: s.editingId } : { questionsText: s.questionsText, answersText: s.answersText };
        const res = await gasCall('admin/tests/validate', payload, { token });
        s.validation = res.data;
        if (s.editingId) {
          s.editingStatus = res.data.ok ? 'VALIDATED' : 'DRAFT';
          s.notice = res.data.ok
            ? 'Validation passed (status is now VALIDATED). This test is available in the Scheduler and ready to publish.'
            : `Draft saved, but validation found ${res.data.errors.length} error(s). Status remains DRAFT.`;
          void load();
        }
      } catch (err) {
        s.error = err instanceof Error ? err.message : 'Validation failed.';
      } finally {
        s.busy = null; paint();
      }
    });

    container.querySelector('#t-preview')?.addEventListener('click', async () => {
      s.busy = 'preview'; s.error = null; paint();
      try {
        const payload = s.editingId && !s.questionsText ? { op: 'preview', testId: s.editingId } : { op: 'preview', questionsText: s.questionsText };
        const res = await gasCall('admin/tests', payload, { token });
        const qs = res.data.questions || [];
        openModal({
          title: `Student preview (${qs.length} questions)`,
          description: 'Shows cleaned question text only. Answer keys and source hints are stripped.',
          wide: true,
          bodyHtml: qs.length
            ? qs
                .map(
                  (q) => `<div style="padding-bottom:14px;margin-bottom:14px;border-bottom:1px solid #f1f5f9;">
                    <div class="text-xs text-muted">Q${q.number} · ${esc(q.category)} · ${esc(q.type)}</div>
                    <div class="text-sm fw-500 mt-1">${esc(q.stem)}</div>
                    ${
                      Object.keys(q.options || {}).length
                        ? `<div class="grid-2 mt-2 text-xs" style="color:var(--text-secondary);">${Object.entries(q.options)
                            .sort(([a], [b]) => a.localeCompare(b))
                            .map(([k, v]) => `<div><span class="mono fw-600" style="text-transform:uppercase;">${esc(k)})</span> ${esc(v)}</div>`)
                            .join('')}</div>`
                        : ''
                    }
                  </div>`,
                )
                .join('')
            : '<p class="text-sm text-muted">No questions parsed.</p>',
        });
      } catch (err) {
        s.error = err instanceof Error ? err.message : 'Preview failed.';
      } finally {
        s.busy = null; paint();
      }
    });

    container.querySelectorAll('[data-edit]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        s.busy = btn.dataset.edit; s.error = null; s.notice = null; paint();
        try {
          const res = await gasCall('admin/tests', { op: 'get', testId: btn.dataset.edit }, { token });
          s.editingId = res.data.testId;
          s.editingStatus = res.data.status;
          s.expectedVersion = res.data.version;
          s.title = res.data.title || '';
          s.instructions = res.data.instructions || '';
          s.questionsText = res.data.questionsText || '';
          s.answersText = res.data.answersText || '';
          s.locked = Boolean(res.data.locked);
          s.dirty = false;
          s.validation = res.data.validation || null;
          s.editorTab = 'questions';
          s.editorOpen = true;
        } catch (err) {
          s.error = err instanceof Error ? err.message : 'Could not load test draft.';
        } finally {
          s.busy = null; paint();
        }
      });
    });

    container.querySelectorAll('[data-clone]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        s.busy = `clone-${btn.dataset.clone}`; s.error = null; s.notice = null; paint();
        try {
          const res = await gasCall('admin/tests', { op: 'get', testId: btn.dataset.clone }, { token });
          s.editingId = null;
          s.editingStatus = null;
          s.expectedVersion = undefined;
          s.title = `${res.data.title || btn.dataset.clone} (Copy)`;
          s.instructions = res.data.instructions || '';
          s.questionsText = res.data.questionsText || '';
          s.answersText = res.data.answersText || '';
          s.locked = false;
          s.dirty = true;
          s.validation = null;
          s.editorTab = 'meta';
          s.editorOpen = true;
          s.notice = `Cloned "${res.data.title || btn.dataset.clone}" into a new editable draft. Click Save Draft or Validate to create it.`;
        } catch (err) {
          s.error = err instanceof Error ? err.message : 'Could not clone test.';
        } finally {
          s.busy = null; paint();
        }
      });
    });

    container.querySelectorAll('[data-val]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.dataset.val;
        s.busy = `val-${id}`; s.error = null; s.notice = null; paint();
        try {
          const res = await gasCall('admin/tests/validate', { testId: id }, { token });
          if (res.data.ok) {
            s.notice = `Test ${id} validated and is now ready to schedule or publish.`;
          } else {
            const firstErr = res.data.errors?.[0];
            s.error = `Validation failed for ${id} (${res.data.errors.length} error(s))${firstErr ? `: ${firstErr.message}` : ''}. Click Edit to inspect and fix.`;
          }
          void load();
        } catch (err) {
          s.error = err instanceof Error ? err.message : 'Validation failed.';
        } finally {
          s.busy = null; paint();
        }
      });
    });

    container.querySelectorAll('[data-sch]').forEach((btn) => {
      btn.addEventListener('click', () => navigate?.('schedules'));
    });

    container.querySelectorAll('[data-pub]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.dataset.pub;
        s.busy = `pub-${id}`; s.error = null; s.notice = null; paint();
        try {
          const res = await gasCall('admin/tests/publish', { op: 'publish', testId: id }, { token });
          try { await gasCall('admin/schedules', { op: 'sync' }, { token }); } catch { /* ignore if backend predates op:'sync' */ }
          s.notice = `Published ${res.data.publication.publicationId} (commit ${res.data.publication.commitSha?.slice(0, 7) || 'verified'}). ${res.data.note}`;
          void load();
        } catch (err) {
          s.error = err instanceof Error ? err.message : 'Publish failed.';
        } finally {
          s.busy = null; paint();
        }
      });
    });

    container.querySelectorAll('[data-arch]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.dataset.arch;
        s.busy = `arch-${id}`; s.error = null; s.notice = null; paint();
        try {
          await gasCall('admin/tests', { op: 'archive', testId: id }, { token });
          s.notice = `Archived test ${id}.`;
          void load();
        } catch (err) {
          s.error = err instanceof Error ? err.message : 'Archive failed.';
        } finally {
          s.busy = null; paint();
        }
      });
    });
  }

  void load();
}

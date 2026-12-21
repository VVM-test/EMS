import { ICONS } from './icons.js';
import { esc } from './utils.js';

export function bannerHtml(tone, messageHtml, { title = '', dismissId = '' } = {}) {
  const icon =
    tone === 'success' ? ICONS.checkCircle() : tone === 'info' ? ICONS.info() : ICONS.alertCircle();
  return `
    <div class="banner banner-${tone}" role="${tone === 'error' ? 'alert' : 'status'}">
      ${icon}
      <div class="flex-1">
        ${title ? `<div class="banner-title">${esc(title)}</div>` : ''}
        <div>${messageHtml}</div>
      </div>
      ${dismissId ? `<button type="button" class="banner-dismiss" data-dismiss="${esc(dismissId)}">Dismiss</button>` : ''}
    </div>
  `;
}

export function loadingRowsHtml(count = 5) {
  return `<div class="stack-sm" style="padding:12px 0;" aria-label="Loading">${Array.from({ length: count })
    .map(() => '<div class="skeleton-row"></div>')
    .join('')}</div>`;
}

export function emptyStateHtml(title, description, actionHtml = '') {
  return `
    <div class="empty-state">
      <div class="empty-icon-box" aria-hidden="true">${ICONS.fileText()}</div>
      <div class="empty-title">${esc(title)}</div>
      <div class="empty-desc">${esc(description)}</div>
      ${actionHtml ? `<div class="mt-4">${actionHtml}</div>` : ''}
    </div>
  `;
}

export function pageHeaderHtml({ kicker = '', title, description = '', actionsHtml = '' }) {
  return `
    <div class="page-header">
      <div class="min-w-0">
        ${kicker ? `<div class="page-kicker">${esc(kicker)}</div>` : ''}
        <h1 class="page-title">${esc(title)}</h1>
        ${description ? `<p class="page-desc">${esc(description)}</p>` : ''}
      </div>
      ${actionsHtml ? `<div class="flex flex-wrap items-center gap-2 shrink-0">${actionsHtml}</div>` : ''}
    </div>
  `;
}

export function paginationHtml(page, pageSize, total) {
  if (!total) return '';
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const start = (page - 1) * pageSize + 1;
  const end = Math.min(total, page * pageSize);
  return `
    <div class="pagination-bar">
      <span class="tabular">Showing <strong style="color:var(--text)">${start}–${end}</strong> of <strong style="color:var(--text)">${total}</strong></span>
      <div class="flex items-center gap-2">
        <button type="button" class="btn btn-secondary btn-xs" data-page="${page - 1}" ${page <= 1 ? 'disabled' : ''}>${ICONS.chevronLeft('icon-sm')} Previous</button>
        <span class="mono text-xs tabular" style="padding:0 4px;">${page} / ${totalPages}</span>
        <button type="button" class="btn btn-secondary btn-xs" data-page="${page + 1}" ${page >= totalPages ? 'disabled' : ''}>Next ${ICONS.chevronRight('icon-sm')}</button>
      </div>
    </div>
  `;
}

export function openModal({ title, description = '', bodyHtml, wide = false, onMount = null }) {
  const root = document.getElementById('modal-root');
  if (!root) return () => {};

  const close = () => {
    root.innerHTML = '';
    window.removeEventListener('keydown', onKey);
  };

  const onKey = (e) => {
    if (e.key === 'Escape') close();
  };

  root.innerHTML = `
    <div class="modal-backdrop" role="dialog" aria-modal="true">
      <div class="modal-box ${wide ? 'wide' : ''}">
        <div class="modal-head">
          <div>
            <h2 class="modal-title">${esc(title)}</h2>
            ${description ? `<p class="modal-desc">${esc(description)}</p>` : ''}
          </div>
          <button type="button" class="modal-close" data-modal-close aria-label="Close dialog">${ICONS.x()}</button>
        </div>
        <div class="modal-body">${bodyHtml}</div>
      </div>
    </div>
  `;

  const backdrop = root.querySelector('.modal-backdrop');
  backdrop.addEventListener('mousedown', (e) => {
    if (e.target === backdrop) close();
  });
  root.querySelector('[data-modal-close]')?.addEventListener('click', close);
  window.addEventListener('keydown', onKey);

  if (typeof onMount === 'function') {
    onMount(root, close);
  }
  return close;
}

export function closeModal() {
  const root = document.getElementById('modal-root');
  if (root) root.innerHTML = '';
}

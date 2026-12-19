import { gasCall } from '../../gas-client.js';
import { ICONS } from '../../icons.js';
import { bannerHtml, emptyStateHtml, loadingRowsHtml, pageHeaderHtml } from '../../ui.js';
import { esc } from '../../utils.js';

function renderBarChartSvg(buckets) {
  const maxVal = Math.max(1, ...buckets.map((b) => b.count));
  const w = 520;
  const h = 210;
  const padL = 32;
  const padB = 34;
  const padT = 14;
  const plotW = w - padL - 12;
  const plotH = h - padT - padB;
  const step = plotW / buckets.length;
  const barW = Math.max(14, step * 0.62);

  return `<svg class="chart-svg" viewBox="0 0 ${w} ${h}" role="img" aria-label="Score distribution chart">
    ${[0, 0.5, 1]
      .map((f) => {
        const y = padT + plotH * (1 - f);
        return `<line x1="${padL}" y1="${y}" x2="${w - 12}" y2="${y}" stroke="#e2e8f0" stroke-dasharray="3 3" />
          <text x="${padL - 6}" y="${y + 4}" text-anchor="end" font-size="10" fill="#64748b">${Math.round(maxVal * f)}</text>`;
      })
      .join('')}
    ${buckets
      .map((b, i) => {
        const bh = (b.count / maxVal) * plotH;
        const x = padL + i * step + (step - barW) / 2;
        const y = padT + plotH - bh;
        return `<rect x="${x}" y="${y}" width="${barW}" height="${bh}" rx="3" fill="#1e3a5f">
            <title>${esc(b.label)}: ${b.count}</title>
          </rect>
          <text x="${x + barW / 2}" y="${h - 14}" text-anchor="middle" font-size="9.5" fill="#64748b">${esc(b.short)}</text>`;
      })
      .join('')}
  </svg>`;
}

function renderTrendLineSvg(trend) {
  if (!trend.length) return '<p class="text-xs text-muted" style="padding:40px 0;">No trend data yet.</p>';
  const maxVal = Math.max(1, ...trend.map((t) => t.submissions));
  const w = 520;
  const h = 210;
  const padL = 32;
  const padB = 34;
  const padT = 14;
  const plotW = w - padL - 18;
  const plotH = h - padT - padB;
  const pts = trend.map((t, i) => {
    const x = trend.length === 1 ? padL + plotW / 2 : padL + (i / (trend.length - 1)) * plotW;
    const y = padT + plotH - (t.submissions / maxVal) * plotH;
    return { x, y, ...t };
  });
  const d = pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');

  return `<svg class="chart-svg" viewBox="0 0 ${w} ${h}" role="img" aria-label="Daily submission trend">
    ${[0, 0.5, 1]
      .map((f) => {
        const y = padT + plotH * (1 - f);
        return `<line x1="${padL}" y1="${y}" x2="${w - 18}" y2="${y}" stroke="#e2e8f0" stroke-dasharray="3 3" />
          <text x="${padL - 6}" y="${y + 4}" text-anchor="end" font-size="10" fill="#64748b">${Math.round(maxVal * f)}</text>`;
      })
      .join('')}
    <path d="${d}" fill="none" stroke="#1e3a5f" stroke-width="2" />
    ${pts
      .map(
        (p) => `<circle cx="${p.x}" cy="${p.y}" r="3.5" fill="#1e3a5f"><title>${esc(p.date)}: ${p.submissions}</title></circle>`,
      )
      .join('')}
    <text x="${pts[0].x}" y="${h - 14}" text-anchor="start" font-size="9.5" fill="#64748b">${esc(pts[0].date)}</text>
    ${pts.length > 1 ? `<text x="${pts[pts.length - 1].x}" y="${h - 14}" text-anchor="end" font-size="9.5" fill="#64748b">${esc(pts[pts.length - 1].date)}</text>` : ''}
  </svg>`;
}

export function mountAnalytics(container, { token }) {
  const s = { data: null, tests: [], testId: '', loading: true, error: null };

  async function load() {
    s.loading = true; s.error = null; paint();
    try {
      const res = await gasCall('admin/analytics', s.testId ? { testId: s.testId } : {}, { token });
      s.data = res.data;
    } catch (err) {
      s.error = err instanceof Error ? err.message : 'Failed to load analytics.';
    } finally {
      s.loading = false; paint();
    }
  }

  function paint() {
    const header = pageHeaderHtml({
      title: 'Analytics',
      description: 'Aggregated score distributions, category accuracy, and submission trends computed from ledger rows.',
      actionsHtml: `
        <select class="select select-sm" id="an-test" style="width:auto;">
          <option value="">All tests</option>
          ${s.tests.map((t) => `<option value="${esc(t.testId)}" ${t.testId === s.testId ? 'selected' : ''}>${esc(t.title)}</option>`).join('')}
        </select>
        <button type="button" class="btn btn-secondary btn-xs" id="an-refresh">${ICONS.refresh(s.loading ? 'icon-sm spin' : 'icon-sm')} Refresh</button>
      `,
    });

    let body = '';
    if (s.loading && !s.data) body = loadingRowsHtml(6);
    else if (!s.data || s.data.totalSubmissions === 0) {
      body = emptyStateHtml('No submission data yet', 'Charts and participation metrics populate automatically once students submit examinations.');
    } else {
      const buckets = Array.from({ length: 10 }, (_, i) => ({
        label: `${i * 10}–${i === 9 ? 100 : i * 10 + 9}%`,
        short: `${i * 10}`,
        count: s.data.tests.reduce((acc, t) => acc + (t.distribution[i] || 0), 0),
      }));

      body = `
        <div class="grid-3">
          <div class="kpi-card"><div class="kpi-label">Total submissions</div><div class="kpi-value">${s.data.totalSubmissions}</div></div>
          <div class="kpi-card"><div class="kpi-label">Active students</div><div class="kpi-value">${s.data.activeStudents}</div></div>
          <div class="kpi-card"><div class="kpi-label">Tests represented</div><div class="kpi-value">${s.data.tests.length}</div></div>
        </div>

        <div class="grid-2">
          <section class="card card-pad"><h2 class="text-sm fw-600">Score distribution (%)</h2><div class="mt-4">${renderBarChartSvg(buckets)}</div></section>
          <section class="card card-pad"><h2 class="text-sm fw-600">Daily submission trend</h2><div class="mt-4">${renderTrendLineSvg(s.data.trend || [])}</div></section>
        </div>

        ${
          s.data.categories.length
            ? `<section class="card card-pad">
                <h2 class="text-sm fw-600">Category accuracy</h2>
                <div class="stack-sm mt-4">
                  ${s.data.categories
                    .map(
                      (c) => `<div>
                        <div class="flex justify-between text-xs mb-1" style="margin-bottom:4px;">
                          <span class="fw-500">${esc(c.category)}</span>
                          <span class="mono text-muted tabular">${c.correct}/${c.total} (${Number(c.accuracy).toFixed(1)}%)</span>
                        </div>
                        <div class="bar-track"><div class="bar-fill" style="width:${Math.min(100, c.accuracy)}%"></div></div>
                      </div>`,
                    )
                    .join('')}
                </div>
              </section>`
            : ''
        }

        <div class="table-wrap"><div class="table-scroll"><table class="data-table">
          <thead><tr><th>Test</th><th class="text-right">Submissions</th><th class="text-right">Average</th><th class="text-right">Min / Max</th><th class="text-right">Participation</th><th class="text-right">Completion</th></tr></thead>
          <tbody>
            ${s.data.tests
              .map(
                (t) => `<tr>
                  <td class="fw-500">${esc(t.title)}</td>
                  <td class="text-right mono tabular">${t.submissions}</td>
                  <td class="text-right mono fw-600 tabular">${Number(t.averagePercentage).toFixed(1)}%</td>
                  <td class="text-right mono text-xs text-muted tabular">${Number(t.minPercentage).toFixed(1)}% / ${Number(t.maxPercentage).toFixed(1)}%</td>
                  <td class="text-right mono text-xs tabular">${t.participationRate !== null ? `${Number(t.participationRate).toFixed(1)}%` : '—'}</td>
                  <td class="text-right mono text-xs tabular">${t.submissionRate !== null ? `${Number(t.submissionRate).toFixed(1)}%` : '—'}</td>
                </tr>`,
              )
              .join('')}
          </tbody>
        </table></div></div>
        ${bannerHtml('info', esc(s.data.note))}
      `;
    }

    container.innerHTML = `<div class="stack">${header}${s.error ? bannerHtml('error', esc(s.error)) : ''}${body}</div>`;
    container.querySelector('#an-refresh')?.addEventListener('click', () => void load());
    container.querySelector('#an-test')?.addEventListener('change', (e) => { s.testId = e.target.value; void load(); });
  }

  gasCall('admin/tests', { op: 'list' }, { token }).then((r) => { s.tests = r.data.tests || []; paint(); }).catch(() => {});
  void load();
}

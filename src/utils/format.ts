import { ENV } from '../config/env';

export function formatIstDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return String(iso);
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: ENV.TIMEZONE,
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(new Date(ms));
}

export function formatIstDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return String(iso);
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: ENV.TIMEZONE,
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(new Date(ms));
}

export function formatDurationSeconds(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  if (hrs > 0) {
    return `${hrs}h ${String(mins).padStart(2, '0')}m ${String(secs).padStart(2, '0')}s`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function toIstDatetimeLocal(iso: string): string {
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return '';
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: ENV.TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(new Date(ms));
  const map: Record<string, string> = {};
  for (const p of parts) map[p.type] = p.value;
  return `${map.year}-${map.month}-${map.day}T${map.hour}:${map.minute}`;
}

export function triggerCsvDownload(filename: string, content: string, mimeType = 'text/csv;charset=utf-8') {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Simple CSV line parser supporting quoted fields and escaped double quotes.
 * Used client-side for admin bulk student CSV import.
 */
export function parseStudentCsv(raw: string): Array<{ rollNumber: string; name: string; password: string }> {
  const text = raw.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const lines = text.split('\n').filter((l) => l.trim().length > 0);
  if (lines.length === 0) return [];

  const splitLine = (line: string): string[] => {
    const cells: string[] = [];
    let cur = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (inQuotes) {
        if (ch === '"' && line[i + 1] === '"') {
          cur += '"';
          i++;
        } else if (ch === '"') {
          inQuotes = false;
        } else {
          cur += ch;
        }
      } else if (ch === '"') {
        inQuotes = true;
      } else if (ch === ',') {
        cells.push(cur.trim());
        cur = '';
      } else {
        cur += ch;
      }
    }
    cells.push(cur.trim());
    return cells;
  };

  const first = splitLine(lines[0]).map((h) => h.toLowerCase().replace(/[^a-z0-9]/g, ''));
  const hasHeader =
    first.some((h) => h.includes('roll')) ||
    first.some((h) => h.includes('name')) ||
    first.some((h) => h.includes('pass'));

  const startIdx = hasHeader ? 1 : 0;
  const rollIdx = hasHeader ? Math.max(0, first.findIndex((h) => h.includes('roll'))) : 0;
  const nameIdx = hasHeader ? Math.max(1, first.findIndex((h) => h.includes('name'))) : 1;
  const pwIdx = hasHeader ? Math.max(2, first.findIndex((h) => h.includes('pass'))) : 2;

  return lines.slice(startIdx).map((line) => {
    const cols = splitLine(line);
    return {
      rollNumber: (cols[rollIdx] || '').trim(),
      name: (cols[nameIdx] || '').trim(),
      password: (cols[pwIdx] || '').trim(),
    };
  });
}

export function statusColorClass(status: string): string {
  const s = String(status || '').toUpperCase();
  if (['AVAILABLE', 'PUBLISHED', 'VALIDATED', 'SUBMITTED', 'ACCEPTED', 'OK', 'DELIVERED', 'ACTIVE'].includes(s)) {
    return 'text-emerald-700';
  }
  if (['SCHEDULED', 'PUBLISHING', 'IN_PROGRESS', 'PREPARING', 'LATE', 'PENDING', 'DRAFT'].includes(s)) {
    return 'text-amber-700';
  }
  if (['PUBLISH_FAILED', 'FAILED', 'CANCELLED', 'FAIL', 'INVALID', 'ERROR', 'EXPIRED'].includes(s)) {
    return 'text-red-700';
  }
  return 'text-slate-600';
}

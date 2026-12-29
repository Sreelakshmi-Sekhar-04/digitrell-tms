import type { Response } from 'express';

/**
 * CSV with a header row; values quoted when needed. Text a spreadsheet would run as a formula
 * (it can come from another company, e.g. a name) is prefixed with a quote; numbers are left alone.
 */
export function sendCsv(res: Response, filename: string, rows: (string | number | null)[][]) {
  const esc = (v: string | number | null) => {
    const raw = v == null ? '' : String(v);
    const s = typeof v === 'string' && /^[=+\-@\t\r]./.test(v) ? `'${raw}` : raw;
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.send('﻿' + rows.map((r) => r.map(esc).join(',')).join('\r\n'));
}

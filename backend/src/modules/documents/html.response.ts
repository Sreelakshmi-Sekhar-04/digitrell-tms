import type { Response } from 'express';

/** Send a printable document page: typed as HTML and never sniffed into anything else. */
export function sendHtml(res: Response, html: string) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.type('html').send(html);
}

/**
 * First element in the head of every printable page. The page is opened from a blob URL, which runs with the app's
 * origin, so it may load nothing but its own inline style and images (data, blob or same origin); no script, frame or fetch.
 */
export const DOC_CSP = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data: blob: 'self'">`;

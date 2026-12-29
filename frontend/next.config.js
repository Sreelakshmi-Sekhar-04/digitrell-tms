/** @type {import('next').NextConfig} */
const forTests = !!process.env.NEXT_DIST_DIR;
const isDev = process.env.NODE_ENV !== 'production';

// Staff console (/admin, docs/admin): tight Content-Security-Policy. Scripts and styles still need 'unsafe-inline'
// because Next.js inlines its boot scripts (a nonce needs middleware); the dev server also needs 'unsafe-eval' and ws:.
const apiOrigin = (() => {
  try {
    return new URL(process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/api').origin;
  } catch {
    return '';
  }
})();
const adminCsp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ''}`,
  `style-src 'self' 'unsafe-inline'${isDev ? ' https://fonts.googleapis.com' : ''}`,
  "img-src 'self' data: blob:",
  `font-src 'self'${isDev ? ' https://fonts.gstatic.com' : ''}`,
  `connect-src 'self' ${apiOrigin}${isDev ? ' ws: wss:' : ''}`,
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');
const adminHeaders = [
  { key: 'Content-Security-Policy', value: adminCsp },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Referrer-Policy', value: 'no-referrer' },
  { key: 'X-Robots-Tag', value: 'noindex, nofollow' },
];

module.exports = {
  reactStrictMode: true,
  // Playwright runs its own dev server in a separate build folder so it never clashes with `npm run dev`.
  distDir: process.env.NEXT_DIST_DIR || '.next',
  // In the test server, keep compiled pages in memory for the whole run. By default the dev server
  // drops pages after ~60 s / 5 pages, and recompiling one mid-test can exceed Playwright's timeouts.
  async headers() {
    return [
      { source: '/admin', headers: adminHeaders },
      { source: '/admin/:path*', headers: adminHeaders },
    ];
  },
  // Old names for the Shipment record keep working.
  async redirects() {
    return [
      { source: '/trips', destination: '/shipments', permanent: true },
      { source: '/trips/:id', destination: '/shipments/:id', permanent: true },
      { source: '/bookings/new', destination: '/shipments/new', permanent: true },
      { source: '/carrier/loads', destination: '/carrier/shipments', permanent: true },
      { source: '/carrier/loads/:id', destination: '/carrier/shipments/:id', permanent: true },
    ];
  },
  ...(forTests ? { onDemandEntries: { maxInactiveAge: 60 * 60 * 1000, pagesBufferLength: 100 } } : {}),
};

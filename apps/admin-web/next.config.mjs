import path from 'node:path';
import { fileURLToPath } from 'node:url';

const appDir = path.dirname(fileURLToPath(import.meta.url));

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // Workspace packages ship TypeScript source.
  transpilePackages: ['@opurnota/feature-flags', '@opurnota/shared-core'],
  // Type safety is enforced by `npm run typecheck` (TypeScript 7) at the repo root and in CI.
  typescript: { ignoreBuildErrors: true },
  // Admin panel must never load inside another site's frame (clickjacking) or leak its URLs.
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'Content-Security-Policy', value: "frame-ancestors 'none'" },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'no-referrer' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
          { key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains' },
        ],
      },
    ];
  },
  turbopack: {
    // Monorepo root, so workspace packages resolve.
    root: path.join(appDir, '..', '..'),
  },
};

export default nextConfig;

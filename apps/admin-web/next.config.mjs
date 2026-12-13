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
  turbopack: {
    // Monorepo root, so workspace packages resolve.
    root: path.join(appDir, '..', '..'),
  },
};

export default nextConfig;

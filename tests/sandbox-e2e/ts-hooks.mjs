// Lets Node load the repo's TypeScript sources directly (no build, no root npm install):
// maps the @opurnota/* workspace packages to their src/index.ts and adds the .ts extension
// to the extensionless relative imports the packages use.
import fs from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

const packages = new URL('../../packages/', import.meta.url);
const workspace = {
  '@opurnota/shared-core': new URL('shared-core/src/index.ts', packages),
  '@opurnota/feature-flags': new URL('feature-flags/src/index.ts', packages),
};

// The app packages have no "type": "module"; tell Node their .ts/.tsx files are ES modules.
const asModule = (url) => ({ url, format: 'module-typescript', shortCircuit: true });

export async function resolve(specifier, context, next) {
  if (workspace[specifier]) return asModule(workspace[specifier].href);
  if ((specifier.startsWith('./') || specifier.startsWith('../')) && context.parentURL?.endsWith('.ts') && !/\.[cm]?[jt]sx?$/.test(specifier)) {
    for (const candidate of [`${specifier}.ts`, `${specifier}.tsx`, `${specifier}/index.ts`]) {
      const url = new URL(candidate, context.parentURL);
      if (fs.existsSync(fileURLToPath(url))) return asModule(pathToFileURL(fileURLToPath(url)).href);
    }
  }
  return next(specifier, context);
}

export async function load(url, context, next) {
  if (url.startsWith(packages.href) && url.endsWith('.ts')) return next(url, { ...context, format: 'module-typescript' });
  return next(url, context);
}

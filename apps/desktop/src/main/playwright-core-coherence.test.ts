import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * Guard against the playwright / playwright-core version skew that Dependabot's
 * `playwright` group can silently introduce.
 *
 * `playwright@X` declares an EXACT dependency on `playwright-core@X` — the
 * wrapper and the engine are released in lockstep and are version-coupled. This
 * repo additionally pins `playwright-core` in two places (an `apps/desktop`
 * devDependency and a root `pnpm.overrides` entry). When Dependabot bumps
 * `playwright`/`@playwright/test` but leaves those `playwright-core` pins
 * frozen, the lockfile resolves `playwright@X -> playwright-core@Y` (X != Y),
 * an upstream-unsupported configuration that breaks `require('@playwright/test')`
 * with "Package subpath './lib/coreBundle' is not defined by exports" — yet
 * Linux unit CI stays green because it never launches Playwright.
 *
 * This test makes that skew fail RED in the normal `pnpm test` run.
 */
describe('playwright / playwright-core version coherence', () => {
  const desktopRoot = dirname(fileURLToPath(import.meta.url)).replace(/\/src\/main$/, '');
  const repoRoot = resolve(desktopRoot, '../..');

  function pkgVersion(name: string): string {
    // Resolve the package.json the workspace would actually load.
    const p = execFileSync(
      process.execPath,
      ['-e', `process.stdout.write(require('${name}/package.json').version)`],
      { cwd: desktopRoot, encoding: 'utf8' },
    );
    return p.trim();
  }

  it('playwright resolves the exact playwright-core version it depends on', () => {
    const playwrightVersion = pkgVersion('playwright');
    const coreDep = execFileSync(
      process.execPath,
      [
        '-e',
        "process.stdout.write(require('playwright/package.json').dependencies['playwright-core'])",
      ],
      { cwd: desktopRoot, encoding: 'utf8' },
    ).trim();
    const installedCore = pkgVersion('playwright-core');

    // playwright pins playwright-core to an exact version (no range prefix).
    expect(coreDep).toBe(playwrightVersion);
    // The installed engine must be exactly that version — not a frozen pin.
    expect(installedCore).toBe(coreDep);
  });

  it('the root pnpm.overrides playwright-core pin matches the playwright version', () => {
    const rootPkg = JSON.parse(readFileSync(resolve(repoRoot, 'package.json'), 'utf8'));
    const override = rootPkg?.pnpm?.overrides?.['playwright-core'];
    if (!override) return; // No override → nothing to keep in sync.
    const playwrightVersion = pkgVersion('playwright');
    expect(override).toBe(playwrightVersion);
  });

  it('the apps/desktop playwright-core devDependency pin matches the playwright pin', () => {
    const desktopPkg = JSON.parse(readFileSync(resolve(desktopRoot, 'package.json'), 'utf8'));
    const dd = desktopPkg.devDependencies ?? {};
    const corePin = dd['playwright-core'];
    if (!corePin) return; // Not directly pinned → covered by the resolution test.
    const playwrightPin = dd.playwright;
    expect(corePin).toBe(playwrightPin);
  });
});

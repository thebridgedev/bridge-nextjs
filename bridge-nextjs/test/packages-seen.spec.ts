import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { AUTH_CORE_VERSION, VERSION } from '../src/version.js';
import { packagesSeen } from './support/packages-seen.js';

const pkg = JSON.parse(readFileSync(join(__dirname, '..', 'package.json'), 'utf8')) as { version: string; dependencies: Record<string, string> };

describe('versions', () => {
  it('VERSION is the package.json version', () => expect(VERSION).toBe(pkg.version));
  it('AUTH_CORE_VERSION is the exact auth-core the package depends on', () => expect(AUTH_CORE_VERSION).toBe(pkg.dependencies['@nebulr-group/bridge-auth-core']));

  // auth-core loads once in an app (TBP-784): bridge-react pins auth-core exactly, so this package pins the same
  // version and npm installs one copy (`npm ls` shows it deduped; the fixture app checks the page too).
  it('pins the same auth-core as the bridge-react it depends on, so one copy installs', () => {
    const react = JSON.parse(readFileSync(createRequire(import.meta.url).resolve('@nebulr-group/bridge-react/package.json'), 'utf8')) as { version: string; dependencies: Record<string, string> };
    expect(react.version).toBe(pkg.dependencies['@nebulr-group/bridge-react']);
    expect(react.dependencies['@nebulr-group/bridge-auth-core']).toBe(pkg.dependencies['@nebulr-group/bridge-auth-core']);
  });
});

packagesSeen('on Node');

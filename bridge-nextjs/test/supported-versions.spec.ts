import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Supported versions (TBP-825): what the READMEs say bridge-nextjs supports is what its peer and engine ranges allow.
 * CI installs, builds and tests the oldest and newest Next.js major from the packed package, with a real app started
 * and smoke-tested in Chromium, before a publish (supported-versions.yml).
 */
const PACKAGE = join(__dirname, '..');
const pkg = JSON.parse(readFileSync(join(PACKAGE, 'package.json'), 'utf8')) as {
  peerDependencies: Record<string, string>;
  engines: { node: string };
};

/** The majors a caret range allows: `^15.0.0 || ^16.0.0` -> [15, 16]. */
export function majorsOf(range: string): number[] {
  return range.split('||').map((part) => {
    const match = /^\^(\d+)\.\d+\.\d+$/.exec(part.trim());
    if (match === null) throw new Error(`"${part.trim()}" is not a caret range; say in the README what it allows and teach this test`);
    return Number(match[1]);
  });
}

const spoken = (majors: number[]) => (majors.length === 1 ? String(majors[0]) : `${majors.slice(0, -1).join(', ')} and ${majors.at(-1)}`);

/** The line the READMEs must carry, worked out from package.json. */
export function supportedLine(peers: Record<string, string>, node: string): string {
  const next = peers['next'];
  const react = peers['react'];
  const reactDom = peers['react-dom'];
  if (next === undefined || react === undefined || reactDom === undefined) throw new Error('bridge-nextjs peers on next, react and react-dom');
  const minimum = /^>=(\d+)\.(\d+)\.0$/.exec(node);
  if (minimum === null) throw new Error(`engines.node "${node}" is not ">=x.y.0"; teach this test`);
  return (
    `**Supported versions:** Next.js ${spoken(majorsOf(next))} (App Router) with React ${spoken(majorsOf(react))}, on Node ${minimum[1]}.${minimum[2]} or later ` +
    `(peer ranges \`next ${next}\`, \`react ${react}\`, \`react-dom ${reactDom}\`; \`engines.node ${node}\`).`
  );
}

describe('supported versions', () => {
  it('works the line out from the ranges', () => {
    expect(supportedLine({ next: '^15.0.0 || ^16.0.0', react: '^19.0.0', 'react-dom': '^19.0.0' }, '>=20.19.0')).toBe(
      '**Supported versions:** Next.js 15 and 16 (App Router) with React 19, on Node 20.19 or later (peer ranges `next ^15.0.0 || ^16.0.0`, `react ^19.0.0`, `react-dom ^19.0.0`; `engines.node >=20.19.0`).',
    );
    expect(() => majorsOf('>=15')).toThrow(/not a caret range/);
  });

  it('supports the current Next.js major and the one before (15 and 16), with React 19', () => {
    expect(majorsOf(pkg.peerDependencies['next'] as string)).toEqual(expect.arrayContaining([15, 16]));
    expect(majorsOf(pkg.peerDependencies['react'] as string)).toEqual([19]);
    expect(pkg.peerDependencies['react-dom']).toBe(pkg.peerDependencies['react']);
  });

  it.each([['README.md', join(PACKAGE, 'README.md')], ['the repo README', join(PACKAGE, '..', 'README.md')]])('%s states the range package.json allows', (_name, path) => {
    expect(readFileSync(path, 'utf8')).toContain(supportedLine(pkg.peerDependencies, pkg.engines.node));
  });
});

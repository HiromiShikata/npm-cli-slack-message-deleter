import path from 'path';
import fs from 'fs';

type LockfilePackages = Record<string, { version?: string }>;

const isAtLeast = (
  installedVersion: string,
  minimumVersion: string,
): boolean => {
  const toParts = (version: string): number[] =>
    version.split('.').map((part) => parseInt(part, 10));
  const installed = toParts(installedVersion);
  const minimum = toParts(minimumVersion);
  for (let partIndex = 0; partIndex < minimum.length; partIndex++) {
    if (installed[partIndex] !== minimum[partIndex]) {
      return installed[partIndex] > minimum[partIndex];
    }
  }
  return true;
};

describe('cross-spawn patched dependency version (GHSA-w3gc-668g-rf8f)', () => {
  test('every cross-spawn entry in package-lock.json is >= 7.1.1', () => {
    const lockfile: { packages: LockfilePackages } = JSON.parse(
      fs.readFileSync(path.join(__dirname, 'package-lock.json'), 'utf8'),
    );
    const versions = Object.entries(lockfile.packages)
      .filter(
        ([packagePath]) =>
          packagePath === 'node_modules/cross-spawn' ||
          packagePath.endsWith('/node_modules/cross-spawn'),
      )
      .map(([, entry]) => entry.version ?? '');

    expect(versions.length).toBeGreaterThan(0);
    for (const version of versions) {
      expect(isAtLeast(version, '7.1.1')).toBe(true);
    }
  });
});

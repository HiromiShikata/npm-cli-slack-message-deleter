import path from 'path';
import fs from 'fs';

type LockfilePackages = Record<string, { version?: string }>;

const toParts = (version: string): number[] =>
  version.split('.').map((part) => parseInt(part, 10));

const isAtLeast = (
  installedVersion: string,
  minimumVersion: string,
): boolean => {
  const installed = toParts(installedVersion);
  const minimum = toParts(minimumVersion);
  for (let partIndex = 0; partIndex < minimum.length; partIndex++) {
    if (installed[partIndex] !== minimum[partIndex]) {
      return installed[partIndex] > minimum[partIndex];
    }
  }
  return true;
};

describe('minimatch patched dependency version (GHSA-3924-r96c-gp9w)', () => {
  test('every major-11 minimatch entry in package-lock.json is >= 11.0.10', () => {
    const lockfile: { packages: LockfilePackages } = JSON.parse(
      fs.readFileSync(path.join(__dirname, 'package-lock.json'), 'utf8'),
    );
    const majorElevenVersions = Object.entries(lockfile.packages)
      .filter(
        ([packagePath]) =>
          packagePath === 'node_modules/minimatch' ||
          packagePath.endsWith('/node_modules/minimatch'),
      )
      .map(([, entry]) => entry.version ?? '')
      .filter((version) => toParts(version)[0] === 11);

    expect(majorElevenVersions.length).toBeGreaterThan(0);
    for (const version of majorElevenVersions) {
      expect(isAtLeast(version, '11.0.10')).toBe(true);
    }
  });
});

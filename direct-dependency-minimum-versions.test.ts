type MinimumVersion = {
  name: string;
  minimum: [number, number, number];
};

const parseVersion = (version: string): [number, number, number] => {
  const [major, minor, patch] = version
    .split('.')
    .map((part) => parseInt(part, 10));
  return [major, minor, patch];
};

const isAtLeast = (
  installed: [number, number, number],
  minimum: [number, number, number],
): boolean => {
  for (let index = 0; index < 3; index++) {
    if (installed[index] !== minimum[index]) {
      return installed[index] > minimum[index];
    }
  }
  return true;
};

describe('direct dependency minimum versions', () => {
  const cases: MinimumVersion[] = [
    { name: '@slack/web-api', minimum: [8, 5, 0] },
    { name: '@babel/core', minimum: [8, 1, 3] },
    { name: 'semantic-release', minimum: [26, 0, 1] },
  ];

  test.each(cases)(
    'installed $name is at least $minimum',
    ({ name, minimum }) => {
      const installedVersion: string = require(`${name}/package.json`).version;
      expect(isAtLeast(parseVersion(installedVersion), minimum)).toBe(true);
    },
  );
});

import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawnSync } from 'child_process';

jest.setTimeout(30000);

const scriptPath = path.resolve(__dirname, 'release-commit-push.sh');

const gitEnvironment: NodeJS.ProcessEnv = {
  ...process.env,
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_AUTHOR_NAME: 'Test Author',
  GIT_AUTHOR_EMAIL: 'test-author@example.com',
  GIT_COMMITTER_NAME: 'Test Author',
  GIT_COMMITTER_EMAIL: 'test-author@example.com',
  GIT_TERMINAL_PROMPT: '0',
};

const runGit = (workingDirectory: string, args: string[]): string => {
  const result = spawnSync('git', args, {
    cwd: workingDirectory,
    env: gitEnvironment,
    encoding: 'utf8',
  });
  if (result.status !== 0) {
    throw new Error(`git ${args.join(' ')} failed: ${result.stderr}`);
  }
  return result.stdout.trim();
};

type ScriptResult = {
  status: number | null;
  output: string;
};

type Fixture = {
  remoteDirectory: string;
  seedSha: string;
  cloneRepository: (name: string) => string;
  runScript: (
    cloneDirectory: string,
    environmentOverrides?: Record<string, string | undefined>,
  ) => ScriptResult;
  remoteMainSha: () => string;
  remoteMainMessage: () => string;
  remoteMainParentSha: () => string;
  remoteFileContent: (filePath: string) => string;
  remoteLogMessages: () => string[];
  isAncestorOfRemoteMain: (sha: string) => boolean;
  pushCommitFromClone: (
    cloneDirectory: string,
    fileName: string,
    content: string,
    message: string,
  ) => string;
};

const temporaryDirectories: string[] = [];

const createFixture = (): Fixture => {
  const rootDirectory = fs.mkdtempSync(
    path.join(os.tmpdir(), 'release-commit-push-'),
  );
  temporaryDirectories.push(rootDirectory);
  const remoteDirectory = path.join(rootDirectory, 'remote.git');
  fs.mkdirSync(remoteDirectory);
  runGit(remoteDirectory, ['init', '--bare', '-b', 'main']);

  const cloneRepository = (name: string): string => {
    const cloneDirectory = path.join(rootDirectory, name);
    runGit(rootDirectory, ['clone', remoteDirectory, name]);
    runGit(cloneDirectory, ['config', 'user.name', 'Test Author']);
    runGit(cloneDirectory, ['config', 'user.email', 'test-author@example.com']);
    return cloneDirectory;
  };

  const seedDirectory = path.join(rootDirectory, 'seed');
  fs.mkdirSync(seedDirectory);
  runGit(seedDirectory, ['init', '-b', 'main']);
  runGit(seedDirectory, ['config', 'user.name', 'Test Author']);
  runGit(seedDirectory, ['config', 'user.email', 'test-author@example.com']);
  fs.writeFileSync(path.join(seedDirectory, 'CHANGELOG.md'), '# Changelog\n');
  fs.writeFileSync(
    path.join(seedDirectory, 'package.json'),
    '{"version":"1.0.0"}\n',
  );
  fs.writeFileSync(path.join(seedDirectory, 'shared.txt'), 'original line\n');
  runGit(seedDirectory, ['add', '-A']);
  runGit(seedDirectory, ['commit', '-m', 'seed']);
  runGit(seedDirectory, ['remote', 'add', 'origin', remoteDirectory]);
  runGit(seedDirectory, ['push', 'origin', 'main']);
  const seedSha = runGit(seedDirectory, ['rev-parse', 'HEAD']);

  const runScript = (
    cloneDirectory: string,
    environmentOverrides: Record<string, string | undefined> = {
      DEFAULT_BRANCH: 'main',
    },
  ): ScriptResult => {
    const environment: NodeJS.ProcessEnv = { ...gitEnvironment };
    delete environment.DEFAULT_BRANCH;
    for (const [key, value] of Object.entries(environmentOverrides)) {
      if (value !== undefined) {
        environment[key] = value;
      }
    }
    const result = spawnSync('bash', [scriptPath], {
      cwd: cloneDirectory,
      env: environment,
      encoding: 'utf8',
    });
    return {
      status: result.status,
      output: `${result.stdout}${result.stderr}`,
    };
  };

  const remoteMainSha = (): string =>
    runGit(remoteDirectory, ['rev-parse', 'refs/heads/main']);

  return {
    remoteDirectory,
    seedSha,
    cloneRepository,
    runScript,
    remoteMainSha,
    remoteMainMessage: () =>
      runGit(remoteDirectory, ['log', '-1', '--format=%s', 'refs/heads/main']),
    remoteMainParentSha: () =>
      runGit(remoteDirectory, ['rev-parse', 'refs/heads/main^']),
    remoteFileContent: (filePath: string) =>
      runGit(remoteDirectory, ['show', `refs/heads/main:${filePath}`]),
    remoteLogMessages: () =>
      runGit(remoteDirectory, ['log', '--format=%s', 'refs/heads/main'])
        .split('\n')
        .filter((line) => line !== ''),
    isAncestorOfRemoteMain: (sha: string) =>
      spawnSync(
        'git',
        ['merge-base', '--is-ancestor', sha, 'refs/heads/main'],
        {
          cwd: remoteDirectory,
          env: gitEnvironment,
        },
      ).status === 0,
    pushCommitFromClone: (cloneDirectory, fileName, content, message) => {
      fs.writeFileSync(path.join(cloneDirectory, fileName), content);
      runGit(cloneDirectory, ['add', '-A']);
      runGit(cloneDirectory, ['commit', '-m', message]);
      runGit(cloneDirectory, ['push', 'origin', 'main']);
      return runGit(cloneDirectory, ['rev-parse', 'HEAD']);
    },
  };
};

const writeReleaseChanges = (releaseDirectory: string): void => {
  fs.writeFileSync(
    path.join(releaseDirectory, 'CHANGELOG.md'),
    '# Changelog\n\n## 1.0.1\n',
  );
  fs.writeFileSync(
    path.join(releaseDirectory, 'package.json'),
    '{"version":"1.0.1"}\n',
  );
  fs.writeFileSync(path.join(releaseDirectory, 'new-file.txt'), 'brand new\n');
};

const rebaseInProgress = (cloneDirectory: string): boolean =>
  fs.existsSync(path.join(cloneDirectory, '.git', 'rebase-merge')) ||
  fs.existsSync(path.join(cloneDirectory, '.git', 'rebase-apply'));

afterEach(() => {
  while (temporaryDirectories.length > 0) {
    const directory = temporaryDirectories.pop();
    if (directory !== undefined) {
      fs.rmSync(directory, { recursive: true, force: true });
    }
  }
});

describe('release-commit-push.sh', () => {
  it('commits and pushes the release changes on top of the seed commit when nothing raced', () => {
    const fixture = createFixture();
    const releaseDirectory = fixture.cloneRepository('release');
    writeReleaseChanges(releaseDirectory);

    const result = fixture.runScript(releaseDirectory);

    expect(result.status).toBe(0);
    expect(fixture.remoteMainMessage()).toBe('autogen: release');
    expect(fixture.remoteMainParentSha()).toBe(fixture.seedSha);
    expect(fixture.remoteFileContent('CHANGELOG.md')).toBe(
      '# Changelog\n\n## 1.0.1',
    );
    expect(fixture.remoteFileContent('package.json')).toBe(
      '{"version":"1.0.1"}',
    );
    expect(fixture.remoteFileContent('new-file.txt')).toBe('brand new');
  });

  it('records the release on top of a commit that reached main during the release', () => {
    const fixture = createFixture();
    const releaseDirectory = fixture.cloneRepository('release');
    const otherDirectory = fixture.cloneRepository('other');
    writeReleaseChanges(releaseDirectory);
    const otherSha = fixture.pushCommitFromClone(
      otherDirectory,
      'other.txt',
      'other content\n',
      'feat: other change',
    );

    const result = fixture.runScript(releaseDirectory);

    expect(result.status).toBe(0);
    expect(fixture.remoteLogMessages()).toEqual([
      'autogen: release',
      'feat: other change',
      'seed',
    ]);
    expect(fixture.remoteMainParentSha()).toBe(otherSha);
    expect(fixture.isAncestorOfRemoteMain(otherSha)).toBe(true);
    expect(fixture.isAncestorOfRemoteMain(fixture.seedSha)).toBe(true);
    expect(fixture.remoteFileContent('other.txt')).toBe('other content');
    expect(fixture.remoteFileContent('CHANGELOG.md')).toBe(
      '# Changelog\n\n## 1.0.1',
    );
    expect(fixture.remoteFileContent('new-file.txt')).toBe('brand new');
  });

  it('succeeds against a remote that rejects non fast forward updates', () => {
    const fixture = createFixture();
    runGit(fixture.remoteDirectory, [
      'config',
      'receive.denyNonFastForwards',
      'true',
    ]);
    runGit(fixture.remoteDirectory, ['config', 'receive.denyDeletes', 'true']);
    const releaseDirectory = fixture.cloneRepository('release');
    const otherDirectory = fixture.cloneRepository('other');
    writeReleaseChanges(releaseDirectory);
    const otherSha = fixture.pushCommitFromClone(
      otherDirectory,
      'other.txt',
      'other content\n',
      'feat: other change',
    );

    const result = fixture.runScript(releaseDirectory);

    expect(result.status).toBe(0);
    expect(fixture.remoteMainMessage()).toBe('autogen: release');
    expect(fixture.isAncestorOfRemoteMain(otherSha)).toBe(true);
    expect(fixture.remoteFileContent('package.json')).toBe(
      '{"version":"1.0.1"}',
    );
  });

  it('reports no changes and leaves the remote untouched when nothing changed', () => {
    const fixture = createFixture();
    const releaseDirectory = fixture.cloneRepository('release');
    const tipBefore = fixture.remoteMainSha();

    const result = fixture.runScript(releaseDirectory);

    expect(result.status).toBe(0);
    expect(result.output).toContain('No changes to commit');
    expect(fixture.remoteMainSha()).toBe(tipBefore);
    expect(fixture.remoteLogMessages()).toEqual(['seed']);
  });

  it('fails with an error and leaves no rebase in progress when every attempt conflicts', () => {
    const fixture = createFixture();
    const releaseDirectory = fixture.cloneRepository('release');
    const otherDirectory = fixture.cloneRepository('other');
    fs.writeFileSync(
      path.join(releaseDirectory, 'shared.txt'),
      'release version of the line\n',
    );
    const otherSha = fixture.pushCommitFromClone(
      otherDirectory,
      'shared.txt',
      'other version of the line\n',
      'feat: conflicting change',
    );

    const result = fixture.runScript(releaseDirectory);

    expect(result.status).not.toBe(0);
    expect(result.output).toContain('::error::');
    expect(fixture.remoteMainSha()).toBe(otherSha);
    expect(fixture.remoteFileContent('shared.txt')).toBe(
      'other version of the line',
    );
    expect(rebaseInProgress(releaseDirectory)).toBe(false);
  });

  it('fails with an error and leaves the remote unchanged when DEFAULT_BRANCH is unset', () => {
    const fixture = createFixture();
    const releaseDirectory = fixture.cloneRepository('release');
    writeReleaseChanges(releaseDirectory);
    const tipBefore = fixture.remoteMainSha();

    const result = fixture.runScript(releaseDirectory, {});

    expect(result.status).not.toBe(0);
    expect(result.output).toContain('::error::');
    expect(fixture.remoteMainSha()).toBe(tipBefore);
  });

  it('fails with an error and leaves the remote unchanged when DEFAULT_BRANCH is empty', () => {
    const fixture = createFixture();
    const releaseDirectory = fixture.cloneRepository('release');
    writeReleaseChanges(releaseDirectory);
    const tipBefore = fixture.remoteMainSha();

    const result = fixture.runScript(releaseDirectory, { DEFAULT_BRANCH: '' });

    expect(result.status).not.toBe(0);
    expect(result.output).toContain('::error::');
    expect(fixture.remoteMainSha()).toBe(tipBefore);
  });
});

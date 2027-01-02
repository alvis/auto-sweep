import { execFile } from 'node:child_process';
import { lstatSync } from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';

import { resolveExecutable, run } from '../host/process';

const execute = promisify(execFile);
const EXECUTABLE_BITS = 0o111;
/** marks a path whose bytes are not valid UTF-8 */
const REPLACEMENT_CHARACTER = '\u{FFFD}';

/**
 * verifies entries Git status may skip without clearing flags in the real index
 * @param path linked Git worktree
 * @returns whether an entry is changed or cannot be verified
 */
export async function hasHiddenChanges(path: string): Promise<boolean> {
  const entries = await run(
    path,
    'git',
    '--no-optional-locks',
    'ls-files',
    '--stage',
    '-v',
    '-z',
  );
  const missing: string[] = [];
  for (const entry of entries.split('\0')) {
    if (!entry || entry.startsWith('H ')) {
      continue;
    }
    const match = /^([hSs]) (100644|100755) ([a-f0-9]+) 0\t([\s\S]+)$/.exec(
      entry,
    );
    if (!match || entry.includes(REPLACEMENT_CHARACTER)) {
      return true;
    }
    const name = match[4]!;
    const file = join(path, name);
    const stat = lstatSync(file, { throwIfNoEntry: false });
    if (!stat && match[1] === 'S') {
      missing.push(name);
      continue;
    }
    if (
      !stat?.isFile() ||
      Boolean(stat.mode & EXECUTABLE_BITS) !== (match[2] === '100755') ||
      (await run(path, 'git', 'hash-object', '--no-filters', '--', file)) !==
        match[3]
    ) {
      return true;
    }
  }

  return missing.length > 0 && !(await excludedBySparseRules(path, missing));
}

/**
 * accepts missing skip-worktree files only when the active sparse rules exclude them
 * @param path worktree directory
 * @param names absent entries relative to the worktree root
 * @returns whether every missing file is intentionally outside the sparse checkout
 */
async function excludedBySparseRules(
  path: string,
  names: string[],
): Promise<boolean> {
  if (
    (await run(
      path,
      'git',
      'config',
      '--bool',
      // git fails for an absent setting without a default
      '--default',
      'false',
      '--get',
      'core.sparseCheckout',
    )) !== 'true'
  ) {
    return false;
  }
  const check = execute(
    resolveExecutable('git'),
    ['sparse-checkout', 'check-rules', '-z'],
    { cwd: path, timeout: 60_000 },
  );
  const failures = new Set<Error>();
  check.child.stdin?.on('error', (error) => failures.add(error));
  check.child.stdin?.end(names.join('\0') + '\0');
  const { stdout, stderr } = await check;

  return failures.size === 0 && !stdout && !stderr;
}

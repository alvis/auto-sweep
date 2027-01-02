import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import type { TestProject } from 'vitest/node';

declare module 'vitest' {
  /** values this setup provides to every end-to-end spec */
  export interface ProvidedContext {
    /** root of the package unpacked from this checkout's tarball */
    packageRoot: string;
  }
}

const PROJECT_ROOT = fileURLToPath(new URL('.', import.meta.url));
// inside node_modules, so the unpacked package resolves this checkout's dependencies
const CACHE = join(PROJECT_ROOT, 'node_modules', '.cache');
const run = promisify(execFile);

/**
 * packs this checkout as it is published, since its import aliases reach the compiled code only then
 * @param project end-to-end project receiving the package location
 * @returns teardown removing the unpacked package
 */
export async function setup(
  project: TestProject,
): Promise<() => Promise<void>> {
  await mkdir(CACHE, { recursive: true });
  const directory = await mkdtemp(join(CACHE, 'auto-sweep-'));
  const remove = async (): Promise<void> =>
    rm(directory, { recursive: true, force: true });
  try {
    const tarball = join(directory, 'package.tgz');
    await run('pnpm', ['run', 'build'], { cwd: PROJECT_ROOT });
    await run('pnpm', ['pack', '--out', tarball], { cwd: PROJECT_ROOT });
    await run('tar', ['-xzf', tarball, '-C', directory]);
    project.provide('packageRoot', join(directory, 'package'));

    return remove;
  } catch (error) {
    await remove();
    throw error;
  }
}

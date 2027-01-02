import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it, vi } from 'vitest';

import { createFolder } from '../../fixtures/repository';

import type { TestContext } from 'vitest';

import type { View } from '#domain/events';

const view: View = {
  rows: [],
  activity: [],
  repos: 2,
  streams: 1,
  errors: 0,
  paused: false,
  dryRun: true,
  service: true,
};

const setup = async (
  context: TestContext,
): Promise<{
  folder: string;
  session: typeof import('#adapters/host/session');
}> => {
  const dir = createFolder(context);
  vi.stubEnv('XDG_CONFIG_HOME', dir);
  // the folder is resolved once, when the module loads
  vi.resetModules();

  return {
    folder: join(dir, 'auto-sweep'),
    session: await import('#adapters/host/session'),
  };
};

describe('published session', () => {
  it('should reach a reader whole while its process runs', async (context) => {
    const { folder, session } = await setup(context);

    expect(session.readSession()).toBeUndefined();

    session.publish({ ...view, repos: 1 });
    session.publish(view);

    expect(session.readSession()).toMatchObject({
      pid: process.pid,
      view: { ...view, stale: false },
    });
    expect(readdirSync(folder)).toEqual(['session.json']);
  });

  it('should count as stale once its process has ended', async (context) => {
    const { folder, session } = await setup(context);
    session.publish(view);
    const file = join(folder, 'session.json');
    const { pid } = spawnSync(process.execPath, ['--eval', '']);
    writeFileSync(
      file,
      JSON.stringify({ ...JSON.parse(readFileSync(file, 'utf8')), pid }),
    );

    expect(session.readSession()?.view.stale).toBe(true);
  });
});

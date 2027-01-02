import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it, vi } from 'vitest';

import type { TestContext } from 'vitest';

interface Setup {
  dir: string;
  code: string;
  config: typeof import('#adapters/host/config');
}

const setup = async (context: TestContext): Promise<Setup> => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'auto-sweep-int-')));
  context.onTestFinished(() => {
    vi.unstubAllEnvs();
    rmSync(dir, { recursive: true, force: true });
  });
  const code = join(dir, 'code');
  mkdirSync(code);
  vi.stubEnv('XDG_CONFIG_HOME', join(dir, 'settings'));
  // the folder is resolved once, when the module loads
  vi.resetModules();

  return { dir, code, config: await import('#adapters/host/config') };
};

describe('saved folders', () => {
  it('should read back each real folder once, following links', async (context) => {
    const { dir, code, config } = await setup(context);
    const link = join(dir, 'link');
    symlinkSync(code, link, 'junction');

    config.saveRoots([link, code]);

    expect(config.readRoots()).toEqual([code]);
  });

  it('should keep the earlier list when a new path is not a folder', async (context) => {
    const { dir, code, config } = await setup(context);
    const file = join(dir, 'file');
    writeFileSync(file, '');
    config.saveRoots([code]);

    expect(() => config.saveRoots([code, file])).toThrow('is not a folder');
    expect(() => config.saveRoots([join(dir, 'missing')])).toThrow(
      'Cannot open folder',
    );
    expect(config.readRoots()).toEqual([code]);
  });

  it('should explain the setup before any folder is saved', async (context) => {
    const { config } = await setup(context);

    expect(config.readRoots).toThrow(/isn't set up yet/);
  });
});

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { expect, it, vi } from 'vitest';

import { createFinishedCheckout } from '../fixtures/finished';

it('should save the trusted folders, then preview what cleaning them would remove', async (context) => {
  const { dir, path } = createFinishedCheckout(context);
  vi.stubEnv('HOME', dir);
  vi.stubEnv('USERPROFILE', dir);
  vi.stubEnv('XDG_CONFIG_HOME', join(dir, 'settings'));
  // the settings folder is resolved once, when the module loads
  vi.resetModules();
  const { run } = await import('#cli/application');
  const output = vi.spyOn(process.stdout, 'write').mockReturnValue(true);

  await run(['init', dir]);
  await run(['clean', '--dry-run', '--jsonl']);

  const printed = output.mock.calls.map(([chunk]) => String(chunk)).join('');
  output.mockRestore();
  expect(
    JSON.parse(
      readFileSync(join(dir, 'settings', 'auto-sweep', 'roots.json'), 'utf8'),
    ),
  ).toEqual([dir]);
  expect(
    printed
      .split('\n')
      .filter((line) => line.startsWith('{'))
      .map((line) => JSON.parse(line).event),
  ).toEqual([
    'watch.started',
    'checkout.would_remove',
    'scan.finished',
    'watch.stopped',
  ]);
  expect(existsSync(path)).toBe(true);
});

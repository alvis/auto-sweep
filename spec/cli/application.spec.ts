import { describe, expect, it, onTestFinished, vi } from 'vitest';

import { run } from '#cli/index';
import { UserError } from '#kernel/errors';

import type * as Config from '#adapters/host/config';
import type * as SessionFile from '#adapters/host/session';
import type * as SettingsFile from '#adapters/service/settings';
import type * as Service from '#application/service';

const { saveRoots } = vi.hoisted(() => ({
  saveRoots: vi.fn<typeof Config.saveRoots>(),
}));

vi.mock(
  '#adapters/host/config',
  () => ({ saveRoots }) satisfies Partial<typeof Config>,
);
vi.mock(
  '#adapters/host/session',
  () =>
    ({ readSession: () => undefined }) satisfies Partial<typeof SessionFile>,
);
vi.mock(
  '#adapters/service/settings',
  () =>
    ({ readSettings: () => undefined }) satisfies Partial<typeof SettingsFile>,
);
vi.mock('#application/service', () => ({}) satisfies Partial<typeof Service>);

/**
 * runs a failing command and collects what the user would read
 * @param error failure raised by the command
 * @returns error output
 */
async function explain(error: Error): Promise<string> {
  const write = vi
    .spyOn(process.stderr, 'write')
    .mockImplementation(() => true);
  onTestFinished(() => {
    process.exitCode = undefined;
  });
  saveRoots.mockImplementation(() => {
    throw error;
  });

  await run(['init', '/folder']);

  expect(process.exitCode).not.toBe(0);

  return write.mock.calls.map(([text]) => String(text)).join('');
}

describe('fn:run', () => {
  it('should explain an expected failure without a stack trace', async () => {
    const output = await explain(new UserError('Cannot open folder'));

    expect(output).toContain('Cannot open folder');
    expect(output).not.toMatch(/\n {4}at /);
  });

  it('should keep the stack trace of an unexpected failure', async () => {
    const output = await explain(new Error('broken'));

    expect(output).toMatch(/broken\n {4}at /);
  });
});

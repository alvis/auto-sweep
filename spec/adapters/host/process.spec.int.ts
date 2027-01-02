import { describe, expect, it } from 'vitest';

import { run, runToCompletion } from '#adapters/host/process';

// Node.js is the one executable that every supported system has here
const node = process.execPath;
const sleep = (seconds: number): string =>
  `setTimeout(() => {}, ${seconds * 1000})`;

// both wait out the real limit, so they wait together
describe.concurrent('command time limit', { timeout: 120_000 }, () => {
  it('should stop an ordinary command at the limit', async () => {
    await expect(
      run(process.cwd(), node, '--eval', sleep(90)),
    ).rejects.toMatchObject({ killed: true });
  });

  it('should let a deletion outlast the limit', async () => {
    await expect(
      runToCompletion(process.cwd(), node, '--eval', sleep(62)),
    ).resolves.toBeUndefined();
  });
});

describe('fn:run', () => {
  it('should pass arguments literally and drop only the final line ending', async () => {
    const script = 'console.log(process.argv[1] + "\\n")';

    const output = await run(process.cwd(), node, '--eval', script, '$HOME *');

    expect(output).toBe('$HOME *\n');
  });

  it('should keep tools on github.com and away from prompts', async () => {
    const script =
      'const { GH_HOST, GH_PROMPT_DISABLED, GIT_TERMINAL_PROMPT } = process.env; console.log(GH_HOST, GH_PROMPT_DISABLED, GIT_TERMINAL_PROMPT)';

    expect(await run(process.cwd(), node, '--eval', script)).toBe(
      'github.com 1 0',
    );
  });
});

describe('fn:runToCompletion', () => {
  it('should report what a failed deletion printed', async () => {
    const script = 'console.error("in use"); process.exitCode = 3';

    await expect(
      runToCompletion(process.cwd(), node, '--eval', script),
    ).rejects.toMatchObject({ stderr: expect.stringContaining('in use') });
  });
});

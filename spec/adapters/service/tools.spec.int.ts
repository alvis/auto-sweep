import { execFileSync } from 'node:child_process';
import { isAbsolute } from 'node:path';

import { describe, expect, it, vi } from 'vitest';

import { findTools, requireLogin } from '#adapters/service/tools';
import { UserError } from '#kernel/errors';

import { createFolder } from '../../fixtures/repository';

describe('fn:findTools', () => {
  it('should find the installed tools at paths that work without PATH', () => {
    const tools = findTools();

    expect(tools.every((tool) => isAbsolute(tool))).toBe(true);
    expect(
      tools.map((tool) =>
        execFileSync(tool, ['--version'], { encoding: 'utf8' }).split(' ', 1),
      ),
    ).toEqual([['git'], ['gh'], ['jj']]);
  });
});

describe('fn:requireLogin', () => {
  it('should not accept a shell token, which a login job never sees', (context) => {
    // an empty folder holds no stored account
    vi.stubEnv('GH_CONFIG_DIR', createFolder(context));
    vi.stubEnv('GH_TOKEN', 'from-the-shell');

    expect(() => requireLogin(findTools()[1]!)).toThrow(UserError);
  });
});

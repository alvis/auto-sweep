import { describe, expect, it, vi } from 'vitest';

import { print } from '#cli/output';

describe('fn:print', () => {
  it('should write one line to standard output', () => {
    const write = vi
      .spyOn(process.stdout, 'write')
      .mockImplementation(() => true);

    print('hello');

    expect(write.mock.calls.map(([line]) => line)).toStrictEqual(['hello\n']);
  });

  it('should tolerate a reader that has closed the pipe', () => {
    vi.spyOn(process.stdout, 'write').mockImplementation(() => {
      throw Object.assign(new Error('write EPIPE'), { code: 'EPIPE' });
    });

    expect(() => print('hello')).not.toThrow();
  });
});

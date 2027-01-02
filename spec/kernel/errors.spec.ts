import { describe, expect, it } from 'vitest';

import { UserError } from '#kernel/errors';

describe('cl:UserError', () => {
  it('should stay distinguishable from unexpected errors and keep its cause', () => {
    const cause = new Error('low level');

    const error = new UserError('fix this', { cause });

    expect(error).toBeInstanceOf(Error);
    expect({ name: error.name, cause: error.cause }).toEqual({
      name: 'UserError',
      cause,
    });
  });
});

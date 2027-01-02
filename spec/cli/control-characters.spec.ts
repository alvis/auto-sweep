import { describe, expect, it } from 'vitest';

import { replaceControls } from '#cli/control-characters';

const ESCAPE = '\u{1B}';
const BELL = '\u{7}';

describe('fn:replaceControls', () => {
  it('should strip escape sequences and substitute remaining control characters', () => {
    expect(replaceControls(`${ESCAPE}[2Ja\r\nb${BELL}`, ' ')).toBe('a  b ');
  });

  it('should drop control characters by default', () => {
    expect(replaceControls('a\nb')).toBe('ab');
  });
});

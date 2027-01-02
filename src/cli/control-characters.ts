import { stripVTControlCharacters } from 'node:util';

/**
 * keeps local names and GitHub text from moving the cursor or restyling the screen
 * @param text untrusted display text
 * @param replacement visible stand-in for each control character
 * @returns text that is safe to print
 */
export function replaceControls(text: string, replacement = ''): string {
  return stripVTControlCharacters(text).replace(/\p{Cc}/gu, () => replacement);
}

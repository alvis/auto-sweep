import { Console } from 'node:console';

// unlike raw stdout writes, a console ignores errors from a closed pipe
const terminal = new Console(process.stdout, process.stderr);

/**
 * prints a line for people, tolerating a reader that stops early such as `head`
 * @param line finished text
 */
export function print(line: string): void {
  terminal.log(line);
}

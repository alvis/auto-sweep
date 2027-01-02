import { execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import { basename } from 'node:path';
import { promisify } from 'node:util';

const execute = promisify(execFile);
const COMMAND_TIMEOUT = 60_000;
const OUTPUT_LIMIT = 33_554_432;

const executables = new Map<string, string>();

/**
 * pins each service tool independently of PATH ordering
 * @param paths executable locations verified during registration
 */
export function setExecutables(paths: string[]): void {
  for (const path of paths) {
    executables.set(basename(path).replace(/\.exe$/i, ''), path);
  }
}

/**
 * resolves the registered executable, using PATH for foreground invocations
 * @param command short tool name
 * @returns executable to launch
 */
export function resolveExecutable(command: string): string {
  return executables.get(command) ?? command;
}

/**
 * runs a noninteractive tool without shell interpolation
 * @param cwd repository directory
 * @param command executable name
 * @param args literal arguments
 * @returns output without the final line ending
 */
export async function run(
  cwd: string,
  command: string,
  ...args: string[]
): Promise<string> {
  const { stdout } = await execute(resolveExecutable(command), args, {
    cwd,
    timeout: COMMAND_TIMEOUT,
    maxBuffer: OUTPUT_LIMIT,
    env: createEnvironment(),
  });

  return stdout.replace(/\r?\n$/, '');
}

/**
 * runs a deletion that neither a time limit nor Ctrl+C may stop halfway
 * @param cwd repository directory
 * @param command executable name
 * @param args literal arguments
 */
export async function runToCompletion(
  cwd: string,
  command: string,
  ...args: string[]
): Promise<void> {
  const child = spawn(resolveExecutable(command), args, {
    cwd,
    env: createEnvironment(),
    // a terminal signals its whole process group, so leave that group
    detached: true,
    windowsHide: true,
    stdio: ['ignore', 'ignore', 'pipe'],
  });
  let stderr = '';
  child.stderr.setEncoding('utf8').on('data', (chunk: string) => {
    stderr += chunk;
  });
  const [code] = await once(child, 'close');
  if (code !== 0) {
    throw Object.assign(new Error('Command failed: ' + command), { stderr });
  }
}

/**
 * limits tools to github.com and disables their prompts
 * @returns environment for child processes
 */
function createEnvironment(): NodeJS.ProcessEnv {
  return {
    ...process.env,
    GH_HOST: 'github.com',
    GH_PROMPT_DISABLED: '1',
    GIT_TERMINAL_PROMPT: '0',
  };
}

import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { expect, it } from 'vitest';

import { renderRegistration } from '#adapters/service/registration';

import { createFolder } from '../../fixtures/repository';

// PowerShell reports syntax errors without running the script
const PARSE = `$errors = $null
[void][System.Management.Automation.Language.Parser]::ParseFile($args[0], [ref]$null, [ref]$errors)
if ($errors) { $errors | Out-String | Write-Error; exit 1 }`;

it('should render a registration that this system accepts', (context) => {
  const dir = createFolder(context);
  const registration = renderRegistration(process.platform, {
    node: process.execPath,
    worker: join(dir, "it's 100% & <done>", 'worker.js'),
    settings: join(dir, 'service.json'),
  });
  const save = (name: string): string => {
    const file = join(dir, name);
    writeFileSync(file, registration);

    return file;
  };
  const checks: Partial<Record<NodeJS.Platform, () => string[]>> = {
    darwin: () => ['plutil', '-lint', save('agent.plist')],
    linux: () => ['systemd-analyze', '--user', 'verify', save('agent.service')],
    win32: () => {
      const script = join(dir, 'parse.ps1');
      writeFileSync(script, PARSE);

      return [
        'powershell.exe',
        '-NoProfile',
        '-NonInteractive',
        '-ExecutionPolicy',
        'Bypass',
        '-File',
        script,
        save('task.ps1'),
      ];
    },
  };
  const [command, ...args] = checks[process.platform]!();

  expect(() => execFileSync(command!, args, { stdio: 'pipe' })).not.toThrow();
});

import { dirname, join } from 'node:path';

import { describe, expect, it, vi } from 'vitest';

import { manage } from '#adapters/service/manager';
import { LABEL, renderRegistration } from '#adapters/service/registration';

import type { Action } from '#adapters/service/manager';

const { run, fs } = vi.hoisted(() => ({
  run: vi.fn<
    (cwd: string, command: string, ...args: string[]) => Promise<string>
  >(),
  fs: {
    existsSync: vi.fn<(path: string) => boolean>(),
    mkdirSync: vi.fn(),
    readFileSync: vi.fn<(path: string) => string>(),
    rmSync: vi.fn<(path: string) => void>(),
    unlinkSync: vi.fn<(path: string) => void>(),
    writeFileSync:
      vi.fn<(path: string, data: string, options: { flag: string }) => void>(),
  },
}));

vi.mock('node:fs', () => fs);
vi.mock('node:os', () => ({ homedir: () => '/home/alex' }));
vi.mock('#adapters/host/process', () => ({ run }));

const launch = {
  node: '/bin/node',
  worker: '/app/worker.js',
  settings: join('/home/alex', '.config', 'auto-sweep', 'service.json'),
};
const agent = join('/home/alex', 'Library', 'LaunchAgents', LABEL + '.plist');
const unit = join(
  dirname(launch.settings),
  '..',
  'systemd',
  'user',
  'auto-sweep.service',
);
const domain = 'gui/501';
const target = domain + '/' + LABEL;

const host = (platform: NodeJS.Platform): Map<string, string> => {
  // windows has no getuid, so the stub supplies one for the launchd cases
  vi.stubGlobal(
    'process',
    Object.create(process, {
      platform: { value: platform },
      getuid: { value: () => 501 },
    }),
  );
  const files = new Map<string, string>();
  fs.existsSync.mockImplementation((path) => files.has(path));
  fs.readFileSync.mockImplementation((path) => files.get(path)!);
  fs.unlinkSync.mockImplementation((path) => {
    files.delete(path);
  });
  fs.rmSync.mockImplementation((path) => {
    files.delete(path);
  });
  fs.writeFileSync.mockImplementation((path, data, { flag }) => {
    if (flag === 'wx' && files.has(path)) {
      throw Object.assign(new Error('exists'), { code: 'EEXIST' });
    }
    files.set(path, data);
  });

  return files;
};

const commands = (): string[][] =>
  run.mock.calls.map(([, command, ...args]) => [command, ...args]);

const fail = (verb: string, message: string): void => {
  run.mockImplementation(async (_cwd, _command, ...args) => {
    if (args.includes(verb)) {
      throw new Error(message);
    }

    return '';
  });
};

describe('fn:manage on macOS', () => {
  it.each<[Action, string[][]]>([
    [
      'start',
      [
        ['launchctl', 'enable', target],
        ['launchctl', 'bootstrap', domain, agent],
      ],
    ],
    ['restart', [['launchctl', 'kickstart', '-k', target]]],
    [
      'stop',
      [
        ['launchctl', 'print', target],
        ['launchctl', 'bootout', target],
      ],
    ],
  ])('should %s the agent', async (action, expected) => {
    host('darwin');

    await manage(action, launch);

    expect(commands()).toEqual(expected);
  });

  it('should write the agent before loading it and refuse a second install', async () => {
    const files = host('darwin');

    await manage('install', launch);

    await expect(manage('install', launch)).rejects.toThrow(/exists/);
    expect(files).toEqual(
      new Map([[agent, renderRegistration('darwin', launch)]]),
    );
    expect(commands()).toEqual([
      ['launchctl', 'enable', target],
      ['launchctl', 'bootstrap', domain, agent],
    ]);
  });

  it('should remove its own file when loading fails', async () => {
    const files = host('darwin');
    fail('bootstrap', 'denied');

    await expect(manage('install', launch)).rejects.toThrow(/denied/);

    expect(files.size).toBe(0);
  });

  it('should keep a file that changed while loading failed', async () => {
    const files = host('darwin');
    run.mockImplementation(async () => {
      files.set(agent, 'edited');
      throw new Error('denied');
    });

    await expect(manage('install', launch)).rejects.toThrow(/denied/);

    expect(files.get(agent)).toBe('edited');
  });

  it('should load an unloaded agent on restart', async () => {
    host('darwin');
    fail('kickstart', 'Could not find service');

    await manage('restart', launch);

    expect(commands()).toEqual([
      ['launchctl', 'kickstart', '-k', target],
      ['launchctl', 'bootstrap', domain, agent],
    ]);
  });

  it('should uninstall an agent that is not loaded', async () => {
    const files = host('darwin').set(agent, 'plist');
    fail('print', 'No such process');

    await manage('uninstall', launch);

    expect(files.size).toBe(0);
    expect(commands()).toEqual([['launchctl', 'print', target]]);
  });

  it('should keep the file when launchd cannot be queried', async () => {
    const files = host('darwin').set(agent, 'plist');
    fail('print', 'permission denied');

    await expect(manage('uninstall', launch)).rejects.toThrow(
      /permission denied/,
    );

    expect(files.has(agent)).toBe(true);
  });
});

describe('fn:manage on Linux', () => {
  const systemctl = (...args: string[]): string[] => [
    'systemctl',
    '--user',
    ...args,
  ];

  it('should reload and enable a newly written unit', async () => {
    const files = host('linux');

    await manage('install', launch);

    expect(files.get(unit)).toBe(renderRegistration('linux', launch));
    expect(commands()).toEqual([
      systemctl('daemon-reload'),
      systemctl('enable', '--now', 'auto-sweep.service'),
    ]);
  });

  it('should disable before removing the unit on uninstall', async () => {
    const files = host('linux').set(unit, 'unit');

    await manage('uninstall', launch);

    expect(files.size).toBe(0);
    expect(commands()).toEqual([
      systemctl('disable', '--now', 'auto-sweep.service'),
      systemctl('daemon-reload'),
    ]);
  });

  it('should keep the unit when it cannot be disabled', async () => {
    const files = host('linux').set(unit, 'unit');
    fail('disable', 'busy');

    await expect(manage('uninstall', launch)).rejects.toThrow(/busy/);

    expect(files.has(unit)).toBe(true);
  });

  it.each<Action>(['start', 'stop', 'restart'])(
    'should pass %s to systemd',
    async (action) => {
      host('linux');

      await manage(action, launch);

      expect(commands()).toEqual([systemctl(action, 'auto-sweep.service')]);
    },
  );
});

describe('fn:manage on Windows', () => {
  const script = (): string =>
    Buffer.from(run.mock.lastCall?.at(-1) ?? '', 'base64').toString('utf16le');

  it.each<[Action, string[]]>([
    ['install', ['Register-ScheduledTask', 'Start-ScheduledTask']],
    ['start', ['Start-ScheduledTask']],
    ['stop', ['Stop-ScheduledTask']],
    ['restart', ['Stop-ScheduledTask', 'Start-ScheduledTask']],
    ['uninstall', ['Stop-ScheduledTask', 'Unregister-ScheduledTask']],
  ])(
    'should %s the task of the signed-in user only',
    async (action, cmdlets) => {
      host('win32');

      await manage(action, launch);

      expect(script()).toMatch(/\$name = 'auto-sweep-' \+ .*User\.Value/);
      expect(script().match(/\b\w+-ScheduledTask\b(?= -TaskName)/g)).toEqual(
        cmdlets,
      );
      expect(fs.writeFileSync).not.toHaveBeenCalled();
    },
  );
});

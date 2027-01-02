import { expect, it } from 'vitest';

import { renderRegistration } from '#adapters/service/registration';

const launch = {
  node: '/opt/Node Bin/node',
  worker: '/opt/My & Tools/worker.js',
  settings: '/home/user/$var%/service.json',
};
it('should escape launchd XML and systemd expansion while preserving argument boundaries', () => {
  const plist = renderRegistration('darwin', launch);
  expect(plist).toMatch(/My &amp; Tools/);
  expect(plist).toMatch(/<key>RunAtLoad<\/key><true\/>/);
  const unit = renderRegistration('linux', launch);
  expect(
    unit.includes(
      'ExecStart="/opt/Node Bin/node" "/opt/My & Tools/worker.js" "/home/user/$$var%%/service.json"',
    ),
  ).toBe(true);
  expect(unit).toMatch(/WantedBy=default.target/);
  expect(unit).toMatch(/KillMode=mixed\nTimeoutStopSec=infinity/);
  expect(() =>
    renderRegistration('linux', { ...launch, node: 'bad\npath' }),
  ).toThrow();
});
it('should register a limited interactive Windows task at user logon without an execution time limit', () => {
  const script = renderRegistration('win32', {
    ...launch,
    worker: "C:\\User's Files\\worker.js",
  });
  expect(script).toMatch(/AtLogOn -User \$user/);
  expect(script).toMatch(/RunLevel Limited/);
  expect(script).toMatch(/User''s Files/);
  expect(script).toMatch(/TimeSpan\]::Zero/);
  expect(() => renderRegistration('aix', launch)).toThrow();
});

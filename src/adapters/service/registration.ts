/** describes a user-level login job without inheriting shell credentials */
export interface Launch {
  node: string;
  worker: string;
  settings: string;
}

/** names the job to launchd */
export const LABEL = 'com.github.alvis.auto-sweep';

const xml = (value: string): string =>
  value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
const quote = (value: string): string =>
  '"' +
  value
    .replaceAll('\\', '\\\\')
    .replaceAll('"', '\\"')
    .replaceAll('%', '%%')
    .replaceAll('$', '$$$$') +
  '"';

/**
 * builds a launchd agent or systemd user unit with literal arguments
 *
 * systemd signals only the watcher, which exits once a removal in progress has finished
 * @param platform host operating system
 * @param launch absolute executable and argument paths
 * @returns registration text
 */
export function renderRegistration(
  platform: NodeJS.Platform,
  launch: Launch,
): string {
  const args = [launch.node, launch.worker, launch.settings];
  if (args.some((arg) => /[\r\n]/.test(arg))) {
    throw Error('Service paths cannot contain line breaks');
  }
  if (platform === 'darwin') {
    return `<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
<key>Label</key><string>${LABEL}</string>
<key>ProgramArguments</key><array>${args.map((arg) => '<string>' + xml(arg) + '</string>').join('')}</array>
<key>RunAtLoad</key><true/>
<key>KeepAlive</key><dict><key>SuccessfulExit</key><false/></dict>
<key>ThrottleInterval</key><integer>30</integer>
</dict></plist>\n`;
  }
  if (platform === 'linux') {
    return `[Unit]
Description=Auto-sweep checkout watcher
[Service]
ExecStart=${args.map(quote).join(' ')}
Restart=on-failure
RestartSec=30
KillMode=mixed
TimeoutStopSec=infinity
[Install]
WantedBy=default.target
`;
  }
  if (platform === 'win32') {
    return [
      "$ErrorActionPreference = 'Stop'",
      '$user = [System.Security.Principal.WindowsIdentity]::GetCurrent().Name',
      "$action = New-ScheduledTaskAction -Execute '" +
        launch.node.replaceAll("'", "''") +
        "' -Argument '" +
        args
          .slice(1)
          .map((arg) => '"' + arg.replaceAll("'", "''") + '"')
          .join(' ') +
        "'",
      '$trigger = New-ScheduledTaskTrigger -AtLogOn -User $user',
      '$principal = New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Limited',
      '$settings = New-ScheduledTaskSettingsSet -ExecutionTimeLimit ([TimeSpan]::Zero) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1) -MultipleInstances IgnoreNew',
      'Register-ScheduledTask -TaskName $name -Action $action -Trigger $trigger -Principal $principal -Settings $settings | Out-Null',
      'Start-ScheduledTask -TaskName $name',
    ].join('\n');
  }
  throw Error('Unsupported service platform');
}

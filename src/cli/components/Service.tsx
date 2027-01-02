import { Text } from 'ink';

import type { FC } from 'react';

/** tells an owned watcher apart from a service under observation */
export type ServiceProps = { service: boolean; attached: boolean };

/**
 * explains who runs the watcher and how to manage it
 * @param root0 service props
 * @param root0.service whether a login job runs the watcher
 * @param root0.attached whether another process owns the watcher
 */
export const Service: FC<ServiceProps> = ({ service, attached }) => (
  <Text>
    {service ? 'Background service' : 'Foreground watcher'}
    {'\n'}
    {attached
      ? 'Read-only. Quitting leaves the service running.'
      : 'Install at login: auto-sweep service install --dry-run'}
    {'\n'}auto-sweep service status | logs | stop | uninstall
  </Text>
);

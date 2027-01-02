import {
  buildApplication,
  run as runApplication,
  text_en,
} from '@stricli/core';

import { UserError } from '#kernel/errors';

import { commandRoutes } from './commands';

const application = buildApplication(commandRoutes, {
  name: 'auto-sweep',
  scanner: { caseStyle: 'allow-kebab-for-camel' },
  localization: {
    text: {
      ...text_en,
      // keep the stack trace for unexpected failures only.
      exceptionWhileRunningCommand: (error, ansiColor) =>
        error instanceof UserError
          ? error.message
          : text_en.exceptionWhileRunningCommand(error, ansiColor),
    },
  },
});

/**
 * runs one command line and leaves its outcome in the process exit code
 * @param argv command-line arguments after the executable name
 */
export async function run(argv: string[]): Promise<void> {
  await runApplication(application, argv, { process });
}

import { readFileSync } from 'node:fs';
import { dirname, delimiter } from 'node:path';

import { setExecutables } from '#adapters/host/process';

import type { Settings } from '#adapters/service/settings';

const settings = process.argv[2];
if (!settings) {
  throw Error('Missing service settings');
}
const config: Settings = JSON.parse(readFileSync(settings, 'utf8'));
if (typeof config.dryRun !== 'boolean') {
  throw Error('Invalid service mode');
}
setExecutables(config.tools);
process.env.XDG_CONFIG_HOME = dirname(dirname(settings));
process.env.PATH = [
  ...config.tools.map((tool) => dirname(tool)),
  process.env.PATH,
].join(delimiter);
if (config.ghConfig) {
  process.env.GH_CONFIG_DIR = config.ghConfig;
}
// configuration paths are resolved at module initialization, after restoring the login environment
const { watchRoots } = await import('#cli/watch');
await watchRoots({ service: true, jsonl: true, dryRun: config.dryRun });

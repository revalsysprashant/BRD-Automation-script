import yargs from 'yargs';
import { hideBin } from 'yargs/helpers';
import type { CliOverrides } from './config.js';

export interface ParsedCli extends CliOverrides {
  dryRun: boolean;
}

/**
 * Shared CLI flags for the download runner.
 */
export function parseDownloadCli(argv = process.argv): ParsedCli {
  const args = yargs(hideBin(argv))
    .scriptName('download')
    .usage('$0 [options]')
    .option('client', {
      type: 'string',
      describe: 'Only process this client (overrides CLIENT_ALLOWLIST)',
    })
    .option('project', {
      type: 'string',
      describe: 'Only process this project (overrides PROJECT_ALLOWLIST)',
    })
    .option('dry-run', {
      type: 'boolean',
      default: false,
      describe: 'List planned downloads without saving files',
    })
    .option('headed', {
      type: 'boolean',
      default: false,
      describe: 'Run browser headed (overrides HEADLESS=true)',
    })
    .option('status', {
      type: 'string',
      describe:
        'Override status filter (default Approved — not prompted interactively)',
      default: undefined,
    })
    .option('from-date', {
      type: 'string',
      describe: 'From Date YYYY-MM-DD (skips interactive prompt when set)',
    })
    .option('to-date', {
      type: 'string',
      describe: 'To Date YYYY-MM-DD (skips interactive prompt when set)',
    })
    .option('output-dir', {
      type: 'string',
      describe:
        'Local root folder for Client/Project downloads (skips interactive prompt)',
    })
    .help()
    .alias('h', 'help')
    .strict()
    .parseSync();

  return {
    client: args.client,
    project: args.project,
    dryRun: Boolean(args['dry-run']),
    headed: Boolean(args.headed),
    status: args.status,
    fromDate: args['from-date'],
    toDate: args['to-date'],
    outputDir: args['output-dir'],
  };
}

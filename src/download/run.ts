import {
  applyCliOverrides,
  assertConfigForDownload,
  config,
  setDateRange,
  setOutputDir,
} from '../config.js';
import { parseDownloadCli } from '../cli.js';
import { rootLogger } from '../logger.js';
import { DownloadService } from '../services/DownloadService.js';
import { assertIsoDate, promptOutputDir } from '../utils/prompt.js';

async function main(): Promise<void> {
  const cli = parseDownloadCli();
  applyCliOverrides(cli);
  assertConfigForDownload();

  // Local storage folder (Client/Project tree is created under this)
  if (!cli.outputDir) {
    const folder = await promptOutputDir(config.outputDir);
    setOutputDir(folder);
  }

  // Date filters are optional and only applied when passed on the CLI.
  // Interactive From/To prompts are skipped by default.
  if (cli.fromDate !== undefined || cli.toDate !== undefined) {
    const fromDate = cli.fromDate ?? '';
    const toDate = cli.toDate ?? '';
    assertIsoDate('From Date', fromDate);
    assertIsoDate('To Date', toDate);
    if (fromDate && toDate && fromDate > toDate) {
      throw new Error(
        `From Date (${fromDate}) cannot be after To Date (${toDate})`,
      );
    }
    setDateRange(fromDate, toDate);
  } else {
    setDateRange('', '');
  }

  rootLogger.info(
    {
      baseUrl: config.baseUrl,
      outputDir: config.outputDir,
      headless: config.headless,
      concurrency: config.concurrency,
      statusFilter: config.statusFilter,
      downloadTrigger: config.downloadTrigger,
      dryRun: cli.dryRun,
      fromDate: config.fromDate || '(none)',
      toDate: config.toDate || '(none)',
      clientAllowlist: config.clientAllowlist,
      projectAllowlist: config.projectAllowlist,
    },
    'Starting BRD download run',
  );

  // Status is always Approved by default — never prompted.
  if (!config.statusFilter) {
    (config as { statusFilter: string }).statusFilter = 'Approved';
  }

  const clientScope = config.clientAllowlist.length
    ? config.clientAllowlist.join(', ')
    : 'ALL clients (auto)';
  const projectScope = config.projectAllowlist.length
    ? config.projectAllowlist.join(', ')
    : 'ALL projects per client (auto)';

  console.log(`\nStatus filter: ${config.statusFilter} (automatic, not asked)`);
  console.log(`Clients:  ${clientScope}`);
  console.log(`Projects: ${projectScope}`);
  console.log(
    `Folders:  ${config.outputDir}\\<ClientName>\\<ProjectName>\\<BRD_ID>_<BRD_Name>.pdf`,
  );
  console.log(
    'Flow: discover Client → Project → clear User → Status=Approved → Search → BRD ID → Generate PDF\n',
  );

  const service = new DownloadService(rootLogger.child({ script: 'download' }));
  await service.run({ dryRun: cli.dryRun });
}

main().catch((error) => {
  const message = error instanceof Error ? error.message : String(error);
  rootLogger.error({ err: message }, 'Download run failed');
  console.error(`\nERROR: ${message}\n`);
  process.exitCode = 1;
});

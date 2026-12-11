import http from 'node:http';
import { URL } from 'node:url';
import { config } from '../config.js';
import { rootLogger } from '../logger.js';
import { runInteractiveLogin } from '../auth/runInteractiveLogin.js';
import { readAuthSessionStatus } from '../auth/sessionStatus.js';
import {
  discoverClients,
  discoverProjectsForClients,
} from '../discovery/discoverCatalog.js';
import { pickFolderViaUi } from '../utils/folderPicker.js';
import { runDownloadJob } from './runDownloadJob.js';
import { fetchAiDocuments } from '../services/aiWorkspace.js';

const log = rootLogger.child({ script: 'web-api' });
const PORT = Number(process.env.WEB_API_PORT ?? 8787);

let loginInFlight: Promise<unknown> | null = null;
let discoverInFlight = false;
let downloadInFlight = false;

function sendJson(
  res: http.ServerResponse,
  status: number,
  body: unknown,
): void {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(payload),
    'Cache-Control': 'no-store',
  });
  res.end(payload);
}

function notFound(res: http.ServerResponse, pathname: string, method: string): void {
  sendJson(res, 404, {
    error: `No route for ${method} ${pathname}`,
    routes: [
      'GET /api/health',
      'GET /api/session',
      'POST /api/login',
      'POST /api/clients/discover',
      'POST /api/projects/discover',
      'POST /api/pick-folder',
      'POST /api/download/start',
      'GET /api/ai/documents',
    ],
  });
}

async function readJsonBody(req: http.IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  if (!chunks.length) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new Error('Invalid JSON body');
  }
}

async function handleLogin(res: http.ServerResponse): Promise<void> {
  if (loginInFlight) {
    sendJson(res, 409, {
      error: 'Login already in progress — finish sign-in in the open browser.',
      active: false,
    });
    return;
  }

  loginInFlight = runInteractiveLogin()
    .then((result) => {
      sendJson(res, 200, {
        active: true,
        listUrl: result.listUrl,
        authStatePath: result.authStatePath,
      });
    })
    .catch((error) => {
      const message = error instanceof Error ? error.message : String(error);
      log.error({ err: message }, 'UI-triggered login failed');
      sendJson(res, 500, { active: false, error: message });
    })
    .finally(() => {
      loginInFlight = null;
    });

  await loginInFlight;
}

async function handleDiscoverClients(res: http.ServerResponse): Promise<void> {
  if (discoverInFlight) {
    sendJson(res, 409, {
      error: 'Discovery already in progress — wait for the current browser job.',
    });
    return;
  }
  discoverInFlight = true;
  try {
    const clients = await discoverClients();
    log.info({ count: clients.length }, 'Clients discovered for UI');
    sendJson(res, 200, { clients });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    log.error({ err: message }, 'Client discovery failed');
    const status = /unactive|missing|expired|login/i.test(message) ? 401 : 500;
    sendJson(res, status, { error: message, clients: [] });
  } finally {
    discoverInFlight = false;
  }
}

async function handleDiscoverProjects(
  req: http.IncomingMessage,
  res: http.ServerResponse,
): Promise<void> {
  if (discoverInFlight) {
    sendJson(res, 409, {
      error: 'Discovery already in progress — wait for the current browser job.',
    });
    return;
  }
  discoverInFlight = true;
  try {
    const body = (await readJsonBody(req)) as { clients?: string[] };
    const clients = Array.isArray(body.clients) ? body.clients : [];
    if (!clients.length) {
      sendJson(res, 400, { error: 'Provide clients: string[]', projectsByClient: {} });
      return;
    }
    const projectsByClient = await discoverProjectsForClients(clients);
    log.info(
      { clients: clients.length, projectKeys: Object.keys(projectsByClient).length },
      'Projects discovered for UI',
    );
    sendJson(res, 200, { projectsByClient });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    log.error({ err: message }, 'Project discovery failed');
    const status = /unactive|missing|expired|login/i.test(message) ? 401 : 500;
    sendJson(res, status, { error: message, projectsByClient: {} });
  } finally {
    discoverInFlight = false;
  }
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);
  const { pathname } = url;
  const method = req.method ?? 'GET';

  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  if (method === 'GET' && pathname === '/api/health') {
    sendJson(res, 200, { ok: true });
    return;
  }

  if (method === 'GET' && pathname === '/api/session') {
    sendJson(res, 200, readAuthSessionStatus());
    return;
  }

  if (method === 'POST' && pathname === '/api/login') {
    void handleLogin(res);
    return;
  }

  if (method === 'POST' && pathname === '/api/clients/discover') {
    void handleDiscoverClients(res);
    return;
  }

  if (method === 'POST' && pathname === '/api/projects/discover') {
    void handleDiscoverProjects(req, res);
    return;
  }

  if (method === 'POST' && pathname === '/api/pick-folder') {
    void (async () => {
      try {
        const body = (await readJsonBody(req)) as { initialDir?: string };
        log.info(
          { initialDir: body.initialDir ?? null },
          'Opening native folder picker',
        );
        const folder = await pickFolderViaUi(
          'Select folder to store BRD PDFs',
          body.initialDir,
        );
        if (!folder) {
          log.info('Folder picker cancelled or returned empty');
          sendJson(res, 200, { cancelled: true, path: null });
          return;
        }
        log.info({ path: folder }, 'Folder selected');
        sendJson(res, 200, { cancelled: false, path: folder });
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        log.error({ err: message }, 'Folder picker failed');
        sendJson(res, 500, { error: message, path: null });
      }
    })();
    return;
  }

  if (method === 'GET' && pathname === '/api/clients') {
    sendJson(res, 200, { clients: [] });
    return;
  }

  if (method === 'GET' && pathname === '/api/ai/documents') {
    void (async () => {
      try {
        const page = Number(url.searchParams.get('page') ?? '1');
        const pageSize = Number(
          url.searchParams.get('pageSize') ?? String(config.brdDocumentsPageSize),
        );
        const data = await fetchAiDocuments({ page, pageSize });
        sendJson(res, 200, data);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        log.error({ err: message }, 'AI documents list failed');
        sendJson(res, 502, {
          error: message,
          items: [],
          totalCount: 0,
          page: 1,
          pageSize: config.brdDocumentsPageSize,
          totalPages: 0,
        });
      }
    })();
    return;
  }

  if (method === 'POST' && pathname === '/api/download/start') {
    void (async () => {
      if (downloadInFlight) {
        sendJson(res, 409, {
          error: 'A download is already running. Wait for it to finish.',
        });
        return;
      }
      downloadInFlight = true;
      try {
        const body = (await readJsonBody(req)) as {
          clients?: string[];
          projects?: string[];
          dryRun?: boolean;
          outputDir?: string;
          status?: string;
        };
        res.writeHead(200, {
          'Content-Type': 'application/x-ndjson; charset=utf-8',
          'Cache-Control': 'no-store',
          'X-Accel-Buffering': 'no',
          'Transfer-Encoding': 'chunked',
        });
        // Disable Nagle so each progress line reaches the UI promptly.
        res.socket?.setNoDelay(true);
        const writeEvent = (event: unknown) => {
          res.write(`${JSON.stringify(event)}\n`);
        };
        await runDownloadJob(
          {
            clients: body.clients ?? [],
            projects: body.projects ?? [],
            dryRun: Boolean(body.dryRun),
            outputDir: body.outputDir ?? '',
            status: body.status,
          },
          writeEvent,
        );
        res.end();
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        log.error({ err: message }, 'UI download failed');
        if (!res.headersSent) {
          sendJson(res, 500, { error: message });
        } else {
          res.write(
            `${JSON.stringify({ t: Date.now(), level: 'ERROR', message })}\n`,
          );
          res.end();
        }
      } finally {
        downloadInFlight = false;
      }
    })();
    return;
  }

  notFound(res, pathname, method);
});

server.listen(PORT, () => {
  log.info(
    {
      port: PORT,
      baseUrl: config.baseUrl,
      listPath: config.viewRdlcPath,
      authStatePath: config.authStatePath,
    },
    'Web API listening',
  );
  console.log(`\nWeb API: http://localhost:${PORT}`);
  console.log('  GET  /api/session');
  console.log('  POST /api/login');
  console.log('  POST /api/clients/discover');
  console.log('  POST /api/projects/discover');
  console.log('  POST /api/pick-folder');
  console.log('  POST /api/download/start');
  console.log('  GET  /api/ai/documents\n');
});

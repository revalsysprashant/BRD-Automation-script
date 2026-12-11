import { config, isBrdUploadConfigured } from '../config.js';

export type AiDocument = {
  id: string;
  title: string;
  createdOn: string;
  status: string;
  usedForSqlGeneration: boolean;
  recordId: string | null;
  externalId: string | null;
  metadata: unknown;
};

export type AiDocumentsPage = {
  items: AiDocument[];
  totalCount: number;
  page: number;
  pageSize: number;
  totalPages: number;
};

function documentsBaseUrl(): string {
  const explicit = config.brdDocumentsUrl.trim();
  if (explicit) return explicit.replace(/\/$/, '');
  // Derive from upload URL: .../brd-testing/upload → .../brd-testing/documents
  const upload = config.brdUploadUrl.trim().replace(/\/$/, '');
  if (upload.endsWith('/upload')) {
    return `${upload.slice(0, -'/upload'.length)}/documents`;
  }
  return `${upload}/documents`;
}

export function isAiDocumentsConfigured(): boolean {
  return isBrdUploadConfigured() || Boolean(config.brdUploadToken);
}

export function aiAuthHeaders(): Record<string, string> {
  const origin = (() => {
    try {
      return new URL(documentsBaseUrl()).origin;
    } catch {
      return 'https://ai.revalsys.com';
    }
  })();

  const headers: Record<string, string> = {
    accept: '*/*',
    authorization: `Bearer ${config.brdUploadToken}`,
    referer: `${origin}/admin?tab=workspaces`,
  };
  if (config.brdUploadCookie) {
    headers.cookie = config.brdUploadCookie;
  }
  return headers;
}

export async function fetchAiDocuments(opts?: {
  page?: number;
  pageSize?: number;
}): Promise<AiDocumentsPage> {
  if (!config.brdUploadToken) {
    throw new Error(
      'BRD_UPLOAD_TOKEN is missing — set it in .env to load AI documents.',
    );
  }

  const page = Math.max(1, opts?.page ?? 1);
  const pageSize = Math.max(
    1,
    opts?.pageSize ?? config.brdDocumentsPageSize,
  );
  const url = new URL(documentsBaseUrl());
  url.searchParams.set('page', String(page));
  url.searchParams.set('pageSize', String(pageSize));

  const res = await fetch(url, {
    method: 'GET',
    headers: aiAuthHeaders(),
  });

  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(
      body
        ? `Documents API ${res.status}: ${body.slice(0, 300)}`
        : `Documents API ${res.status} ${res.statusText}`,
    );
  }

  const data = (await res.json()) as Partial<AiDocumentsPage>;
  const items = Array.isArray(data.items) ? (data.items as AiDocument[]) : [];
  const totalCount = Number(data.totalCount ?? items.length);
  const resolvedPageSize = Number(data.pageSize ?? pageSize) || pageSize;
  const totalPages = Math.max(
    1,
    Number(data.totalPages) ||
      Math.ceil(totalCount / resolvedPageSize) ||
      1,
  );
  return {
    items,
    totalCount,
    page: Number(data.page ?? page),
    pageSize: resolvedPageSize,
    totalPages,
  };
}

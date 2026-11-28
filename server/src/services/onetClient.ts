// Minimal O*NET Web Services (v2) client: timeout, bounded retry, pagination.
// The API key is read from ONET_API_KEY and is only ever sent to the O*NET origin.

const base = 'https://api-v2.onetcenter.org/';
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export async function onetGet(path: string): Promise<unknown> {
  const key = process.env.ONET_API_KEY;
  if (!key) throw new Error('Missing ONET_API_KEY');
  const url = new URL(path, base);
  if (url.origin !== new URL(base).origin || url.username || url.password) {
    throw new Error('Unexpected API origin');
  }
  for (let attempt = 0; attempt < 4; attempt++) {
    const response = await fetch(url, {
      headers: { 'X-API-Key': key, Accept: 'application/json' },
      signal: AbortSignal.timeout(15000),
      redirect: 'error'
    });
    const body = await response.text();
    if ((response.status === 429 || response.status >= 500) && attempt < 3) {
      const retry = response.headers.get('retry-after');
      const seconds = retry === null ? NaN : Number(retry);
      const retryMs = Number.isFinite(seconds) ? seconds * 1000 : 0;
      await sleep(Math.max(250 * 2 ** attempt, retryMs));
      continue;
    }
    if (!response.ok) {
      // Don't print headers or upstream bodies: they may contain credentials.
      throw new Error(`O*NET HTTP ${response.status}: ${url.pathname}`);
    }
    try {
      return JSON.parse(body);
    } catch {
      throw new Error(`Invalid JSON: ${url.pathname}`);
    }
  }
  throw new Error('Retry limit reached');
}

/** Follows `next` links until none is left and returns every row of `arrayKey`. */
export async function onetGetAll(path: string, arrayKey: string): Promise<unknown[]> {
  const rows: unknown[] = [];
  const visited = new Set<string>();
  let next: string | undefined = path;
  while (next) {
    const normalized = new URL(next, base).href;
    if (visited.has(normalized)) throw new Error('Pagination loop');
    visited.add(normalized);
    const page = (await onetGet(normalized)) as Record<string, unknown>;
    const items = page[arrayKey];
    if (!Array.isArray(items)) throw new Error(`Missing ${arrayKey} array`);
    rows.push(...items);
    if (page.next !== undefined && typeof page.next !== 'string') {
      throw new Error('Invalid pagination link');
    }
    next = page.next as string | undefined;
    if (next) await sleep(250);
  }
  return rows;
}

/** Details, skills and technology skills for one occupation code. */
export async function fetchOccupation(code: string) {
  if (!/^\d{2}-\d{4}\.\d{2}$/.test(code)) throw new Error(`Bad occupation code: ${code}`);
  const root = `online/occupations/${encodeURIComponent(code)}/`;
  const occupation = (await onetGet(root)) as { code?: string; title?: string };
  if (occupation.code !== code || !occupation.title) {
    throw new Error(`Unexpected occupation response for ${code}`);
  }
  await sleep(250);
  const skills = await onetGetAll(`${root}summary/skills`, 'element');
  await sleep(250);
  const technologyCategories = await onetGetAll(`${root}summary/technology_skills`, 'category');
  return { occupation, skills, technologyCategories };
}

// server/scripts/onet-smoke.mjs
// Fetches one occupation from O*NET (details, skills, technology skills) and
// prints counts. Does not write to the database.
// Usage: node --env-file=.env scripts/onet-smoke.mjs 17-2051.00
const base = 'https://api-v2.onetcenter.org/';
const key = process.env.ONET_API_KEY;
if (!key) throw new Error('Missing ONET_API_KEY');
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

async function getJson(path) {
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
      const retryMs = Number.isFinite(seconds)
        ? seconds * 1000
        : retry ? Date.parse(retry) - Date.now() : 0;
      const wait = Math.max(250 * 2 ** attempt, Number.isFinite(retryMs) ? retryMs : 0);
      if (wait > 60000) throw new Error('Retry later: upstream requested a long delay');
      await sleep(wait);
      continue;
    }
    if (!response.ok) {
      // Avoid printing headers, credentials or arbitrary upstream bodies.
      throw new Error(`O*NET HTTP ${response.status}: ${url.pathname}`);
    }
    try { return JSON.parse(body); }
    catch { throw new Error(`Invalid JSON: ${url.pathname}`); }
  }
  throw new Error('Retry limit reached');
}

async function allPages(path, arrayKey) {
  const rows = [];
  const visited = new Set();
  let next = path;
  while (next) {
    const normalized = new URL(next, base).href;
    if (visited.has(normalized)) throw new Error('Pagination loop');
    visited.add(normalized);
    const page = await getJson(normalized);
    if (!Array.isArray(page[arrayKey])) throw new Error(`Missing ${arrayKey} array`);
    rows.push(...page[arrayKey]);
    if (page.next !== undefined && typeof page.next !== 'string') {
      throw new Error('Invalid pagination link');
    }
    next = page.next;
    if (next) await sleep(250);
  }
  return rows;
}

const code = process.argv[2];
if (!code || !/^\d{2}-\d{4}\.\d{2}$/.test(code)) {
  throw new Error('Pass an occupation code confirmed from search');
}
const root = `online/occupations/${encodeURIComponent(code)}/`;
const occupation = await getJson(root);
await sleep(250);
const skills = await allPages(`${root}summary/skills`, 'element');
await sleep(250);
const technologyCategories = await allPages(`${root}summary/technology_skills`, 'category');
console.log(JSON.stringify({
  code: occupation.code,
  title: occupation.title,
  skillCount: skills.length,
  technologyCategoryCount: technologyCategories.length
}, null, 2));

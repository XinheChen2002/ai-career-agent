// Preliminary look at the data in MongoDB: prints a text summary and writes a
// self-contained HTML report with bar charts (no extra dependencies).
// Read-only. Run with `npm run analyze` from server/, then open reports/data-overview.html.

import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// Like the seed script: read server/.env before config.js is imported.
const envFile = join(import.meta.dirname, '../../.env');
if (existsSync(envFile)) {
  process.loadEnvFile(envFile);
}

const { mongoUri, dbName } = await import('../config.js');
const { connectDb, closeDb } = await import('./db.js');
const { jobsCollection } = await import('./jobs-repository.js');
const { skillsCollection, plansCollection, usersCollection } = await import('./collections.js');

type Row = [label: string, value: number];

function countBy<T>(items: T[], key: (item: T) => string): Row[] {
  const counts = new Map<string, number>();
  for (const item of items) counts.set(key(item), (counts.get(key(item)) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

function textBars(title: string, rows: Row[]): void {
  console.log(`\n${title}`);
  const max = Math.max(1, ...rows.map(([, v]) => v));
  for (const [label, value] of rows.slice(0, 15)) {
    console.log(`  ${label.padEnd(28).slice(0, 28)} ${'█'.repeat(Math.round((value / max) * 30))} ${value}`);
  }
}

// One horizontal bar chart as inline SVG.
function svgBars(title: string, rows: Row[], limit = 15): string {
  const shown = rows.slice(0, limit);
  const max = Math.max(1, ...shown.map(([, v]) => v));
  const rowH = 24;
  const labelW = 190;
  const barW = 360;
  const height = shown.length * rowH + 8;
  const bars = shown
    .map(([label, value], i) => {
      const y = i * rowH + 4;
      const w = Math.max(2, (value / max) * barW);
      return `<text x="${labelW - 8}" y="${y + 15}" text-anchor="end" class="lbl">${escapeHtml(label)}</text>
<rect x="${labelW}" y="${y + 2}" width="${w.toFixed(1)}" height="16" rx="3" class="bar"/>
<text x="${labelW + w + 6}" y="${y + 15}" class="val">${value}</text>`;
    })
    .join('\n');
  const note = rows.length > limit ? `<p class="note">Top ${limit} of ${rows.length}</p>` : '';
  return `<section><h2>${escapeHtml(title)}</h2>
<svg viewBox="0 0 ${labelW + barW + 60} ${height}" role="img" aria-label="${escapeHtml(title)}">${bars}</svg>${note}</section>`;
}

await connectDb(mongoUri, dbName);
try {
  const [jobs, skills, users, plans] = await Promise.all([
    jobsCollection().find().toArray(),
    skillsCollection().find().toArray(),
    usersCollection().countDocuments(),
    plansCollection().countDocuments()
  ]);

  const skillIds = new Set(skills.map((s) => s._id));
  const jobSkillIds = jobs.flatMap((j) => j.skills.map((s) => s.id));
  const usedIds = new Set(jobSkillIds);

  const jobsByIndustry = countBy(jobs, (j) => j.industry);
  const skillsPerJob: Row[] = jobs
    .map((j): Row => [j.title, j.skills.length])
    .sort((a, b) => b[1] - a[1]);
  const skillDemand = countBy(jobSkillIds, (id) => skills.find((s) => s._id === id)?.name ?? id);
  // Imported skills may lack these fields; show them as "unknown" rather than hiding them.
  const skillsByCategory = countBy(skills, (s) => s.category ?? 'unknown');
  const skillsByDifficulty = countBy(skills, (s) => s.difficulty ?? 'unknown');
  const hoursByCategory: Row[] = skillsByCategory
    .map(([cat]): Row => [
      cat,
      skills
        .filter((s) => (s.category ?? 'unknown') === cat)
        .reduce((sum, s) => sum + (s.estimatedHours ?? 0), 0)
    ])
    .sort((a, b) => b[1] - a[1]);
  const prereqCounts: Row[] = countBy(skills, (s) => String(s.prerequisiteIds.length)).sort(
    (a, b) => Number(a[0]) - Number(b[0])
  );

  // Data-quality checks: references that don't resolve, and unused data.
  const danglingJobSkills = [...usedIds].filter((id) => !skillIds.has(id));
  const danglingPrereqs = skills.flatMap((s) =>
    s.prerequisiteIds.filter((id) => !skillIds.has(id)).map((id) => `${s._id} -> ${id}`)
  );
  const unusedSkills = skills.filter((s) => !usedIds.has(s._id)).map((s) => s._id);
  const issues: Row[] = [
    ['Job skills missing from skills', danglingJobSkills.length],
    ['Prerequisites missing from skills', danglingPrereqs.length],
    ['Skills no job uses', unusedSkills.length]
  ];

  console.log(`Database "${dbName}": ${jobs.length} jobs, ${skills.length} skills, ${users} users, ${plans} plans`);
  textBars('Jobs per industry', jobsByIndustry);
  textBars('Skills per job', skillsPerJob);
  textBars('Most requested skills (jobs that list them)', skillDemand);
  textBars('Skills per category', skillsByCategory);
  textBars('Skills per difficulty', skillsByDifficulty);
  textBars('Total study hours per category', hoursByCategory);
  textBars('Data-quality checks', issues);
  if (danglingJobSkills.length) console.log(`  Missing job skill ids: ${danglingJobSkills.join(', ')}`);
  if (danglingPrereqs.length) console.log(`  Missing prerequisites: ${danglingPrereqs.join(', ')}`);
  if (unusedSkills.length) console.log(`  Unused skills: ${unusedSkills.join(', ')}`);

  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Data overview</title>
<style>
:root{--bg:#fff;--fg:#1d2433;--muted:#5b6475;--bar:#3b6fd4}
@media (prefers-color-scheme:dark){:root{--bg:#141821;--fg:#e6e9f0;--muted:#98a1b3;--bar:#6c97ec}}
body{background:var(--bg);color:var(--fg);font:15px/1.5 system-ui,sans-serif;max-width:700px;margin:0 auto;padding:24px 16px}
h1{font-size:22px}h2{font-size:16px;margin:28px 0 6px}svg{width:100%;height:auto}
.lbl,.val{font-size:12px;fill:var(--fg)}.val{fill:var(--muted)}.bar{fill:var(--bar)}
.note,.sub{color:var(--muted);font-size:13px;margin:2px 0}
</style></head><body>
<h1>Data overview</h1>
<p class="sub">Database ${escapeHtml(dbName)}: ${jobs.length} jobs, ${skills.length} skills, ${users} users, ${plans} plans. Generated ${new Date().toISOString()}.</p>
${svgBars('Jobs per industry', jobsByIndustry)}
${svgBars('Skills per job', skillsPerJob)}
${svgBars('Most requested skills (number of jobs)', skillDemand)}
${svgBars('Skills per category', skillsByCategory)}
${svgBars('Skills per difficulty', skillsByDifficulty)}
${svgBars('Total study hours per category', hoursByCategory)}
${svgBars('Skills by number of prerequisites', prereqCounts)}
${svgBars('Data-quality checks', issues)}
</body></html>`;

  const outDir = join(import.meta.dirname, '../../reports');
  mkdirSync(outDir, { recursive: true });
  const outFile = join(outDir, 'data-overview.html');
  writeFileSync(outFile, html);
  console.log(`\nReport written to ${outFile}`);
} finally {
  await closeDb();
}

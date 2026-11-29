// Data layer for the dashboard: talks to the Express server (server/) and
// returns data in the CareerState shape the dashboard already renders.
// Nothing here touches rendering. The server needs a login for profiles and
// plans; the token comes from the login page and is kept in localStorage.

const API_URL = import.meta.env.VITE_API_URL ?? "http://localhost:6790";
const TOKEN_KEY = "token";

// localStorage can throw (private windows, blocked storage): treat that as logged out.
function readToken() {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}
function writeToken(value) {
  try {
    if (value) localStorage.setItem(TOKEN_KEY, value);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    /* the user just logs in again after a refresh */
  }
}

let token = readToken();

// App sets this so an expired session sends the user back to the login page.
let onSessionExpired = () => {};
export function setSessionExpiredHandler(handler) {
  onSessionExpired = handler;
}

export const hasToken = () => token !== null;

async function request(method, path, body) {
  let response;
  try {
    response = await fetch(`${API_URL}/api${path}`, {
      method,
      headers: {
        ...(body !== undefined && { "Content-Type": "application/json" }),
        ...(token && { Authorization: `Bearer ${token}` }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new Error(`Can't reach the server at ${API_URL}. Is it running, and is VITE_API_URL set for this deployment?`);
  }
  if (response.status === 204) return null;
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    if (data?.error?.code === "UNAUTHENTICATED") {
      logout();
      onSessionExpired();
    }
    const problems = (data?.error?.details ?? []).map((d) => `${d.field}: ${d.message}`);
    throw new Error([data?.error?.message ?? `Server returned ${response.status}.`, ...problems].join(" — "));
  }
  return data;
}

async function signIn(path, body) {
  const data = await request("POST", path, body);
  token = data.token;
  writeToken(token);
  return data.user;
}
export const login = (email, password) => signIn("/auth/login", { email, password });
export const register = (name, email, password) => signIn("/auth/register", { name, email, password });
export function logout() {
  token = null;
  writeToken(null);
}
/** The logged-in user, or null if there is no token or it has expired. */
export async function fetchMe() {
  if (!token) return null;
  try {
    return (await request("GET", "/auth/me")).user;
  } catch {
    return null;
  }
}

// Jobs are public and rarely change, so they are fetched once per page load.
let jobsPromise = null;
function getJobs() {
  jobsPromise ??= request("GET", "/jobs").then((data) => data.jobs);
  jobsPromise.catch(() => (jobsPromise = null)); // let the next call retry
  return jobsPromise;
}

/** Job titles for the role drop-downs. */
export async function loadJobTitles() {
  return (await getJobs()).map((job) => job.title);
}

const lower = (text) => String(text ?? "").trim().toLowerCase();

// "12 weeks" -> 12, kept inside the server's 1..52 range.
function parseWeeks(timeFrame) {
  const weeks = parseInt(timeFrame, 10);
  return Number.isFinite(weeks) ? Math.min(52, Math.max(1, weeks)) : 12;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Plans are built in the background; read the plan again until it is finished.
async function waitForPlan(planId) {
  for (let attempt = 0; attempt < 60; attempt++) {
    const { plan } = await request("GET", `/plans/${planId}`);
    if (plan.status !== "generating") return plan;
    await sleep(500);
  }
  throw new Error("The plan is taking too long to generate. Check My plans later.");
}

/**
 * Saves the profile, reads the skill gap, generates a plan and returns the
 * result as CareerState data. `form` is the dashboard's form state.
 */
export async function analyzeCareerPath(form) {
  if (!token) throw new Error("Please log in first.");
  const jobs = await getJobs();
  const jobByTitle = new Map(jobs.map((job) => [lower(job.title), job]));
  const target = jobByTitle.get(lower(form.target_role));
  if (!target) throw new Error(`Unknown target role: ${form.target_role}`);
  const current = jobByTitle.get(lower(form.current_role)) ?? null;

  // Skills the user has: the ones typed in the form, plus those of the current job.
  const catalog = new Map(jobs.flatMap((job) => job.skills).map((skill) => [lower(skill.name), skill]));
  const typed = String(form.current_skills ?? "")
    .split(",")
    .map((name) => catalog.get(lower(name)))
    .filter(Boolean);
  const skills = [...(current?.skills ?? []), ...typed];
  const skillIds = [...new Set(skills.map((skill) => skill.id))];

  await request("PUT", "/profile", { currentJobId: current?.id ?? null, skillIds, targetJobId: target.id });
  const gap = await request("GET", `/jobs/${encodeURIComponent(target.id)}/gap`);

  const timeFrame = form.time_frame.trim() || "12 weeks";
  const created = await request("POST", "/plans", { targetJobId: target.id, timeframeWeeks: parseWeeks(timeFrame) });
  const plan = await waitForPlan(created.plan.id);
  if (plan.status === "failed") throw new Error(plan.error ?? "Plan generation failed.");

  const names = (list) => list.map((skill) => skill.name);
  const have = names(gap.have);
  const missing = names(gap.missing);
  const currentSkills = names(skills.filter((s, i) => skills.findIndex((o) => o.id === s.id) === i));
  const { done, total, percent } = plan.progress;

  return {
    raw_profile: {
      current_job: form.current_role,
      target_job: form.target_role,
      user_background: form.background,
      current_skills: currentSkills,
      time_frame: timeFrame,
      location: form.location,
    },
    user_profile: {
      current_role: form.current_role,
      target_role: target.title,
      current_skills: currentSkills,
      background: form.background,
      time_frame: timeFrame,
      location: form.location,
    },
    market_profile: { target_role: target.title, required_skills: names(target.skills) },
    skill_gap: {
      current_skills: currentSkills,
      target_skills: names(target.skills),
      shared_skills: have,
      missing_skills: missing,
    },
    roadmap: {
      target_role: target.title,
      time_frame: timeFrame,
      weekly_plan: plan.tasks.map((task) => `Week ${task.week} · ${task.title}`),
    },
    final_report:
      `${plan.title}: ${total} learning tasks over ${plan.timeframeWeeks} weeks, ${done} done (${percent}%). ` +
      (missing.length ? `Skills still missing for ${target.title}: ${missing.join(", ")}.` : `You already have every skill for ${target.title}.`),
    pipeline_meta: {
      status: "success",
      message: `Plan saved (${plan.id}).`,
      recommendation_mode: current ? "job_to_job" : "beginner_to_job",
      transition_distance: missing.length,
      transition_path: [
        ...(current ? [{ type: "job", name: current.title }] : []),
        ...missing.map((name) => ({ type: "skill", name })),
        { type: "job", name: target.title },
      ],
      graph_summary: null,
      available_jobs: [],
    },
  };
}

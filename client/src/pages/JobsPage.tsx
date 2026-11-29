import { useEffect, useState } from 'react';
import { fetchGap, fetchJobs, type Job, type SkillGap } from '../api/jobs.ts';
import { describeError } from '../api/http.ts';
import { createPlan } from '../api/plans.ts';

export function JobsPage({ loggedIn, onPlanStarted }: { loggedIn: boolean; onPlanStarted: () => void }) {
  const [jobs, setJobs] = useState<Job[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [gaps, setGaps] = useState<Record<string, SkillGap>>({});
  const [weeks, setWeeks] = useState(8);

  useEffect(() => {
    fetchJobs().then(setJobs).catch((err) => setError(describeError(err)));
  }, []);

  async function showGap(jobId: string) {
    try {
      const gap = await fetchGap(jobId);
      setGaps((g) => ({ ...g, [jobId]: gap }));
    } catch (err) {
      setError(describeError(err));
    }
  }
  async function startPlan(jobId: string) {
    try {
      await createPlan(jobId, weeks);
      onPlanStarted();
    } catch (err) {
      setError(describeError(err));
    }
  }

  if (error) return <p role="alert">{error}</p>;
  if (jobs === null) return <p aria-busy="true">Loading jobs…</p>;
  if (jobs.length === 0) {
    return <p>No jobs yet. Run <code>npm run seed</code> in <code>server/</code> to load the sample data.</p>;
  }
  return (
    <>
      {loggedIn && (
        <label>
          Plan length (weeks)
          <input type="number" min={1} max={52} value={weeks} onChange={(e) => setWeeks(Number(e.target.value))} />
        </label>
      )}
      {jobs.map((job) => {
        const gap = gaps[job.id];
        return (
          <article key={job.id}>
            <h3>{job.title}</h3>
            <p><small>{job.industry}</small></p>
            <p>{job.description}</p>
            <p><strong>Skills:</strong> {job.skills.map((s) => s.name).join(', ')}</p>
            {gap && (
              <p>
                <strong>You have:</strong> {gap.have.map((s) => s.name).join(', ') || 'none yet'}
                <br />
                <strong>Missing:</strong> {gap.missing.map((s) => s.name).join(', ') || 'nothing — you are ready!'}
              </p>
            )}
            {loggedIn && (
              <footer role="group">
                <button className="secondary" onClick={() => showGap(job.id)}>Skill gap</button>
                <button onClick={() => startPlan(job.id)}>Make a plan</button>
              </footer>
            )}
          </article>
        );
      })}
    </>
  );
}

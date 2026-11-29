import { useEffect, useState, type FormEvent } from 'react';
import { fetchJobs, type Job } from '../api/jobs.ts';
import { describeError } from '../api/http.ts';
import { fetchProfile, saveProfile } from '../api/profile.ts';

export function ProfilePage() {
  const [jobs, setJobs] = useState<Job[] | null>(null);
  const [currentJobId, setCurrentJobId] = useState('');
  const [targetJobId, setTargetJobId] = useState('');
  const [skillIds, setSkillIds] = useState<string[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([fetchJobs(), fetchProfile()])
      .then(([jobList, profile]) => {
        setJobs(jobList);
        setCurrentJobId(profile.currentJobId ?? '');
        setTargetJobId(profile.targetJobId ?? '');
        setSkillIds(profile.skillIds);
      })
      .catch((err) => setError(describeError(err)));
  }, []);

  if (jobs === null) return error ? <p role="alert">{error}</p> : <p aria-busy="true">Loading profile…</p>;

  // There is no skills endpoint yet, so the choices are the skills the jobs require.
  const skills = [...new Map(jobs.flatMap((j) => j.skills).map((s) => [s.id, s])).values()].sort((a, b) =>
    a.name.localeCompare(b.name)
  );

  async function save(e: FormEvent) {
    e.preventDefault();
    setMessage(null);
    setError(null);
    try {
      // PUT replaces the whole profile, so all three fields are always sent.
      await saveProfile({ currentJobId: currentJobId || null, skillIds, targetJobId });
      setMessage('Profile saved.');
    } catch (err) {
      setError(describeError(err));
    }
  }
  const toggle = (id: string) =>
    setSkillIds((ids) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]));

  return (
    <form onSubmit={save}>
      <label>
        My current job
        <select value={currentJobId} onChange={(e) => setCurrentJobId(e.target.value)}>
          <option value="">Not listed</option>
          {jobs.map((j) => <option key={j.id} value={j.id}>{j.title}</option>)}
        </select>
      </label>
      <label>
        The job I want
        <select value={targetJobId} onChange={(e) => setTargetJobId(e.target.value)} required>
          <option value="" disabled>Choose a job</option>
          {jobs.map((j) => <option key={j.id} value={j.id}>{j.title}</option>)}
        </select>
      </label>
      <fieldset>
        <legend>Skills I already have</legend>
        {skills.map((s) => (
          <label key={s.id}>
            <input type="checkbox" checked={skillIds.includes(s.id)} onChange={() => toggle(s.id)} />
            {s.name}
          </label>
        ))}
      </fieldset>
      {error && <p role="alert">{error}</p>}
      {message && <p role="status">{message}</p>}
      <button type="submit">Save profile</button>
    </form>
  );
}

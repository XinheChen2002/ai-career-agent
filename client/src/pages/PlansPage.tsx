import { useCallback, useEffect, useState } from 'react';
import { describeError } from '../api/http.ts';
import {
  deletePlan, fetchPlan, fetchPlans, updateTask,
  type Plan, type PlanSummary, type TaskStatus
} from '../api/plans.ts';
import { onChange } from '../realtime/socket.ts';

const STATUS_LABEL: Record<TaskStatus, string> = { todo: 'To do', in_progress: 'In progress', done: 'Done' };

export function PlansPage() {
  const [plans, setPlans] = useState<PlanSummary[] | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [open, setOpen] = useState<Plan | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadPlans = useCallback(() => {
    fetchPlans().then(setPlans).catch((err) => setError(describeError(err)));
  }, []);
  const loadOpen = useCallback(() => {
    if (!openId) return setOpen(null);
    fetchPlan(openId).then(setOpen).catch((err) => setError(describeError(err)));
  }, [openId]);

  useEffect(loadPlans, [loadPlans]);
  useEffect(loadOpen, [loadOpen]);

  // Real time: the server pushes these when a plan finishes or a task changes
  // (in this tab or another); we re-read over REST.
  useEffect(() => onChange(['plan:ready', 'plan:failed', 'progress:updated'], () => { loadPlans(); loadOpen(); }), [loadPlans, loadOpen]);

  async function setStatus(plan: Plan, taskId: string, status: TaskStatus) {
    try {
      const { task, progress } = await updateTask(plan.id, taskId, status);
      // Show the change now; the progress:updated event refreshes other tabs.
      setOpen({ ...plan, progress, tasks: plan.tasks.map((t) => (t.id === taskId ? task : t)) });
      loadPlans();
    } catch (err) {
      setError(describeError(err));
    }
  }
  async function remove(id: string) {
    try {
      await deletePlan(id);
      setOpenId(null);
      loadPlans();
    } catch (err) {
      setError(describeError(err));
    }
  }

  if (plans === null) return error ? <p role="alert">{error}</p> : <p aria-busy="true">Loading plans…</p>;

  if (open) {
    const weeks = [...new Set(open.tasks.map((t) => t.week))];
    return (
      <>
        <button className="secondary" onClick={() => setOpenId(null)}>← All plans</button>
        <h2>{open.title}</h2>
        {error && <p role="alert">{error}</p>}
        <progress value={open.progress.percent} max={100} />
        <p>{open.progress.done} of {open.progress.total} done ({open.progress.percent}%)</p>
        {open.status === 'ready' && open.progress.total > 0 && open.progress.done === open.progress.total && (
          <p role="status"><strong>You finished this plan 🎉</strong></p>
        )}
        {weeks.map((week) => (
          <section key={week}>
            <h4>Week {week}</h4>
            {open.tasks.filter((t) => t.week === week).map((t) => (
              <label key={t.id}>
                {t.title}
                <select value={t.status} onChange={(e) => setStatus(open, t.id, e.target.value as TaskStatus)}>
                  {Object.entries(STATUS_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                </select>
              </label>
            ))}
          </section>
        ))}
        {open.status === 'ready' && open.tasks.length === 0 && <p>You already have every skill for this job.</p>}
        <button className="outline secondary" onClick={() => remove(open.id)}>Delete plan</button>
      </>
    );
  }

  if (plans.length === 0) return <p>No plans yet. Pick a job and choose “Make a plan”.</p>;
  return (
    <>
      {error && <p role="alert">{error}</p>}
      {plans.map((p) => (
        <article key={p.id}>
          <h3>{p.title}</h3>
          {p.status === 'generating' && <p aria-busy="true">Generating your plan…</p>}
          {p.status === 'failed' && <p role="alert">{p.error}</p>}
          {p.status === 'ready' && (
            <>
              <progress value={p.progress.percent} max={100} />
              <p>{p.progress.percent}% · {p.progress.done}/{p.progress.total} tasks · {p.timeframeWeeks} weeks</p>
              <button onClick={() => setOpenId(p.id)}>Open</button>
            </>
          )}
          {p.status !== 'ready' && <button className="outline secondary" onClick={() => remove(p.id)}>Delete</button>}
        </article>
      ))}
    </>
  );
}

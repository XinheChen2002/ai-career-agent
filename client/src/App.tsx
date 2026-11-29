import { useEffect, useState } from 'react';
import { fetchMe, logout, type User } from './api/auth.ts';
import { getToken, setUnauthenticatedHandler } from './api/http.ts';
import { AuthPage } from './pages/AuthPage.tsx';
import { JobsPage } from './pages/JobsPage.tsx';
import { PlansPage } from './pages/PlansPage.tsx';
import { ProfilePage } from './pages/ProfilePage.tsx';
import { connectSocket, disconnectSocket } from './realtime/socket.ts';

type Tab = 'jobs' | 'profile' | 'plans' | 'login';

export function App() {
  const [user, setUser] = useState<User | null>(null);
  // False until we know whether a saved token is still good.
  const [ready, setReady] = useState(getToken() === null);
  const [tab, setTab] = useState<Tab>('jobs');

  function signOut() {
    logout();
    disconnectSocket();
    setUser(null);
    setTab('jobs');
  }

  // An expired token (401 anywhere) logs the user out.
  useEffect(() => setUnauthenticatedHandler(signOut), []);

  // Keep the user logged in across refreshes.
  useEffect(() => {
    if (getToken() === null) return;
    fetchMe()
      .then(setUser)
      .catch(() => {})
      .finally(() => setReady(true));
  }, []);

  // One socket while logged in, closed on log-out.
  useEffect(() => {
    const token = getToken();
    if (user && token) connectSocket(token);
  }, [user]);

  if (!ready) return <main className="container" aria-busy="true" />;

  const jobseeker = user?.role === 'jobseeker';
  return (
    <main className="container">
      <nav>
        <ul><li><strong>AI Career Agent</strong></li></ul>
        <ul>
          <li><a href="#" onClick={(e) => { e.preventDefault(); setTab('jobs'); }}>Jobs</a></li>
          {jobseeker && <li><a href="#" onClick={(e) => { e.preventDefault(); setTab('profile'); }}>Profile</a></li>}
          {jobseeker && <li><a href="#" onClick={(e) => { e.preventDefault(); setTab('plans'); }}>My plans</a></li>}
          <li>
            {user ? (
              <a href="#" onClick={(e) => { e.preventDefault(); signOut(); }}>Log out ({user.name})</a>
            ) : (
              <a href="#" onClick={(e) => { e.preventDefault(); setTab('login'); }}>Log in</a>
            )}
          </li>
        </ul>
      </nav>

      {tab === 'jobs' && (
        <>
          <p>See which skills an AI job needs, and plan how to learn the ones you're missing.</p>
          <JobsPage loggedIn={jobseeker} onPlanStarted={() => setTab('plans')} />
        </>
      )}
      {tab === 'login' && !user && <AuthPage onSignedIn={(u) => { setUser(u); setTab('jobs'); }} />}
      {tab === 'profile' && jobseeker && <ProfilePage />}
      {tab === 'plans' && jobseeker && <PlansPage />}
    </main>
  );
}

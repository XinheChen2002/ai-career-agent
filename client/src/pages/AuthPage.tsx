import { useState, type FormEvent } from 'react';
import { login, register, type User } from '../api/auth.ts';
import { describeError } from '../api/http.ts';

export function AuthPage({ onSignedIn }: { onSignedIn: (user: User) => void }) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const email = String(form.get('email'));
    const password = String(form.get('password'));
    setBusy(true);
    setError(null);
    try {
      const user =
        mode === 'login' ? await login(email, password) : await register(String(form.get('name')), email, password);
      onSignedIn(user);
    } catch (err) {
      setError(describeError(err));
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit}>
      <h2>{mode === 'login' ? 'Log in' : 'Create an account'}</h2>
      {mode === 'register' && <input name="name" placeholder="Name" required maxLength={100} />}
      <input name="email" type="email" placeholder="Email" required />
      <input name="password" type="password" placeholder="Password (8+ characters)" required minLength={8} maxLength={72} />
      {error && <p role="alert">{error}</p>}
      <button type="submit" aria-busy={busy}>
        {mode === 'login' ? 'Log in' : 'Register'}
      </button>
      <p>
        <a href="#" onClick={(e) => { e.preventDefault(); setError(null); setMode(mode === 'login' ? 'register' : 'login'); }}>
          {mode === 'login' ? 'Need an account? Register' : 'Have an account? Log in'}
        </a>
      </p>
    </form>
  );
}

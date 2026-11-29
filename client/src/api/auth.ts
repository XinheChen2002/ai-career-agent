import { api, setToken } from './http.ts';

export interface User {
  id: string;
  name: string;
  email: string;
  role: 'jobseeker' | 'admin';
}

interface Account {
  token: string;
  user: User;
}

/** Register and log-in answer with the same shape; the token is kept for later requests. */
async function signIn(path: string, body: object): Promise<User> {
  const { token, user } = await api<Account>('POST', path, body);
  setToken(token);
  return user;
}

export const register = (name: string, email: string, password: string) =>
  signIn('/auth/register', { name, email, password });
export const login = (email: string, password: string) => signIn('/auth/login', { email, password });
export const logout = () => setToken(null);
export const fetchMe = async () => (await api<{ user: User }>('GET', '/auth/me')).user;

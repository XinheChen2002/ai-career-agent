import { api } from './http.ts';

// Mirrors the `Profile` shape in docs/endpoints.md.
export interface Profile {
  currentJobId: string | null;
  skillIds: string[];
  targetJobId: string | null;
}

export async function fetchProfile(): Promise<Profile> {
  return (await api<{ profile: Profile }>('GET', '/profile')).profile;
}

/** PUT replaces the whole profile: send all three fields (null clears currentJobId). */
export async function saveProfile(profile: { currentJobId: string | null; skillIds: string[]; targetJobId: string }): Promise<Profile> {
  return (await api<{ profile: Profile }>('PUT', '/profile', profile)).profile;
}

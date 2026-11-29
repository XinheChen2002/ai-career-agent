import { io } from 'socket.io-client';
import { API_URL } from '../api/http.ts';

// One connection for the whole app (docs/realtime.md). Created idle so pages
// can subscribe before login finishes; App connects it with the JWT.
export const socket = io(API_URL, { autoConnect: false });

export function connectSocket(token: string): void {
  socket.auth = { token };
  if (!socket.connected) socket.connect();
}
export function disconnectSocket(): void {
  socket.disconnect();
}

/**
 * Calls `reload` on any of these events, and again whenever the socket
 * (re)connects. Events only say "something changed": the page re-reads the
 * data over REST, so a missed event is repaired on reconnect.
 * Returns an unsubscribe function for useEffect.
 */
export function onChange(events: string[], reload: () => void): () => void {
  for (const e of [...events, 'connect']) socket.on(e, reload);
  return () => {
    for (const e of [...events, 'connect']) socket.off(e, reload);
  };
}

import type { Server as HttpServer } from 'node:http';
import jwt from 'jsonwebtoken';
import { Server } from 'socket.io';
import { clientOrigin, jwtSecret } from '../config.js';
import { setSocketServer, userRoom } from './events.js';

/**
 * Attaches Socket.IO to the HTTP server. A socket must present the same JWT as
 * the REST API (in the `auth` option); without a valid one it is rejected.
 * The server, not the client, puts the socket in its owner's room.
 */
export function attachSocketServer(httpServer: HttpServer): Server {
  const io = new Server(httpServer, { cors: { origin: clientOrigin } });

  io.use((socket, next) => {
    try {
      const token = socket.handshake.auth?.token;
      const payload = jwt.verify(String(token), jwtSecret) as jwt.JwtPayload;
      if (typeof payload.sub !== 'string') throw new Error('bad payload');
      socket.data.userId = payload.sub;
      next();
    } catch {
      next(new Error('UNAUTHENTICATED'));
    }
  });
  io.on('connection', (socket) => {
    void socket.join(userRoom(socket.data.userId));
  });

  setSocketServer(io);
  return io;
}

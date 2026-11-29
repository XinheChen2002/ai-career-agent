import type { Server } from 'socket.io';
import type { LearningTaskStatus, Progress } from '../types/study-plan.js';

// Event names and payloads (docs/realtime.md). The server only sends; clients
// change things through REST. Every event goes to one room, `user:<userId>`,
// so only the owner's sockets receive it.

export interface PlanReadyPayload { planId: string }
export interface PlanFailedPayload { planId: string; error: string }
export interface ProgressUpdatedPayload {
  planId: string;
  taskId: string;
  status: LearningTaskStatus;
  progress: Progress;
}

let io: Server | null = null;

/** Called once when the server starts. Until then (e.g. in plain HTTP tests) emitting does nothing. */
export function setSocketServer(server: Server | null): void {
  io = server;
}

export const userRoom = (userId: string): string => `user:${userId}`;

export function emitPlanReady(userId: string, payload: PlanReadyPayload): void {
  io?.to(userRoom(userId)).emit('plan:ready', payload);
}
export function emitPlanFailed(userId: string, payload: PlanFailedPayload): void {
  io?.to(userRoom(userId)).emit('plan:failed', payload);
}
export function emitProgressUpdated(userId: string, payload: ProgressUpdatedPayload): void {
  io?.to(userRoom(userId)).emit('progress:updated', payload);
}

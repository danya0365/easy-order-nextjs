import { customAlphabet } from "nanoid";
import type { PrintJobStatus } from "../entities";

// Tracking code: 6 unambiguous uppercase chars (no 0/O/1/I).
const TRACK_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const nano = customAlphabet(TRACK_ALPHABET, 6);

/** Generate a customer-facing tracking code (random). */
export function genTrackCode(): string {
  return nano();
}

/** Allowed status transitions (state machine). */
export const PRINT_ALLOWED_TRANSITIONS: Record<PrintJobStatus, PrintJobStatus[]> = {
  received: ["printing", "cancelled"],
  printing: ["ready", "cancelled"],
  ready: ["completed", "cancelled"],
  completed: [],
  cancelled: [],
};

/** Whether a job may move from one status to another. */
export function canTransition(from: PrintJobStatus, to: PrintJobStatus): boolean {
  return PRINT_ALLOWED_TRANSITIONS[from].includes(to);
}

/** Next possible statuses from the current one. */
export function nextPrintStatuses(from: PrintJobStatus): PrintJobStatus[] {
  return PRINT_ALLOWED_TRANSITIONS[from];
}

/** Closed jobs (completed/cancelled). */
export function isPrintTerminal(status: PrintJobStatus): boolean {
  return PRINT_ALLOWED_TRANSITIONS[status].length === 0;
}

/** Clamp copies to a sane range (1–999). */
export function clampCopies(copies: number): number {
  if (!Number.isFinite(copies)) return 1;
  return Math.min(999, Math.max(1, Math.floor(copies)));
}

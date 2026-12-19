// The shape the app sends to POST /api/sessions, and how it is built from engine state.
import type { EventRecord, Feel, PauseRecord, RoundRecord, SessionStatus, State } from './engine';

export interface SessionPayload {
  id: string;
  plan_id: string;
  plan_version: number;
  started_at: number;
  ended_at: number | null;
  tz: string;
  utc_offset_min: number;
  status: SessionStatus;
  feel: Feel | null;
  note: string | null;
  app_version: string;
  created_at: number;
  updated_at: number;
  rounds: RoundRecord[];
  pauses: PauseRecord[];
  events: EventRecord[];
}

export function toPayload(s: State, appVersion: string): SessionPayload {
  return {
    id: s.sessionId,
    plan_id: s.planId,
    plan_version: s.planVersion,
    started_at: s.startedAt,
    ended_at: s.endedAt,
    tz: s.tz,
    utc_offset_min: s.utcOffsetMin,
    status: s.sessionStatus,
    feel: s.feel,
    note: null,
    app_version: appVersion,
    created_at: s.startedAt,
    updated_at: s.updatedAt,
    rounds: Object.values(s.rounds).sort((a, b) => a.section_idx - b.section_idx || a.round - b.round),
    pauses: s.pauses,
    events: s.events,
  };
}

const RESULTS = ['full', 'most', 'half', 'skipped'];
const FEELS = ['easy', 'good', 'hard', 'wrecked'];
const STATUSES = ['in_progress', 'completed', 'ended_early'];
const ENDED_BY = ['timer', 'round_done', 'skip', 'end_workout'];
const EVENT_TYPES = ['start', 'phase_start', 'round_done', 'skip', 'back', 'restart_round', 'pause', 'resume',
  'left_app', 'returned', 'finish', 'feel_set', 'round_edited'];
const int = (n: unknown) => Number.isInteger(n);
const intOrNull = (n: unknown) => n === null || Number.isInteger(n);

/** Checks a payload from the outside world. Returns a list of problems. */
export function validatePayload(p: any): string[] {
  const e: string[] = [];
  if (!p || typeof p !== 'object') return ['body must be a JSON object'];
  if (typeof p.id !== 'string' || !/^[0-9A-Za-z_-]{8,64}$/.test(p.id)) e.push('id is not a valid id');
  if (typeof p.plan_id !== 'string') e.push('plan_id is required');
  if (!int(p.plan_version)) e.push('plan_version must be a whole number');
  if (!int(p.started_at)) e.push('started_at must be a timestamp');
  if (!intOrNull(p.ended_at)) e.push('ended_at must be a timestamp or null');
  if (typeof p.tz !== 'string' || p.tz.length > 64) e.push('tz is required');
  if (!int(p.utc_offset_min) || Math.abs(p.utc_offset_min) > 14 * 60) e.push('utc_offset_min is out of range');
  if (!STATUSES.includes(p.status)) e.push('status is not valid');
  if (p.feel !== null && !FEELS.includes(p.feel)) e.push('feel is not valid');
  if (p.note !== null && (typeof p.note !== 'string' || p.note.length > 2000)) e.push('note must be text up to 2000 characters');
  if (typeof p.app_version !== 'string') e.push('app_version is required');
  if (!int(p.created_at) || !int(p.updated_at)) e.push('created_at and updated_at must be timestamps');
  if (!Array.isArray(p.rounds) || p.rounds.length > 500) e.push('rounds must be a list');
  else p.rounds.forEach((r: any, i: number) => {
    if (!int(r.section_idx) || !int(r.round) || r.round < 1) e.push(`rounds[${i}] needs section_idx and round`);
    if (!RESULTS.includes(r.result)) e.push(`rounds[${i}].result is not valid`);
    if (r.ended_by !== null && !ENDED_BY.includes(r.ended_by)) e.push(`rounds[${i}].ended_by is not valid`);
    if (!intOrNull(r.started_at) || !intOrNull(r.ended_at) || !int(r.restarts) || !int(r.updated_at)) e.push(`rounds[${i}] has bad numbers`);
  });
  if (!Array.isArray(p.pauses) || p.pauses.length > 500) e.push('pauses must be a list');
  else p.pauses.forEach((x: any, i: number) => {
    if (!int(x.started_at) || !intOrNull(x.ended_at)) e.push(`pauses[${i}] has bad times`);
    if (x.reason !== 'tap' && x.reason !== 'left_app') e.push(`pauses[${i}].reason is not valid`);
  });
  if (!Array.isArray(p.events) || p.events.length > 2000) e.push('events must be a list');
  else p.events.forEach((x: any, i: number) => {
    if (typeof x.id !== 'string' || x.id.length > 100) e.push(`events[${i}].id is not valid`);
    if (!int(x.at)) e.push(`events[${i}].at must be a timestamp`);
    if (!EVENT_TYPES.includes(x.type)) e.push(`events[${i}].type is not valid`);
  });
  return e;
}

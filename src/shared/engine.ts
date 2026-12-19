// The timer engine. Pure functions: every action takes the current state and
// the time `now` (ms) and returns a new state. Nothing here touches the DOM,
// storage or the clock, so it can be tested and replayed exactly.
//
// Time is never counted tick by tick. The engine stores when the current phase
// started and works everything out from `now`, so a sleeping phone or a
// throttled tab catches up correctly.

import type { Plan, SectionKind } from './plan';

export type PhaseKind = 'warmup' | 'work' | 'rest' | 'cooldown';
export type RoundResult = 'full' | 'most' | 'half' | 'skipped';
export type EndedBy = 'timer' | 'round_done' | 'skip' | 'end_workout';
export type Feel = 'easy' | 'good' | 'hard' | 'wrecked';
export type EventType =
  | 'start' | 'phase_start' | 'round_done' | 'skip' | 'back' | 'restart_round'
  | 'pause' | 'resume' | 'left_app' | 'returned' | 'finish' | 'feel_set' | 'round_edited';

export const COUNTDOWN_MS = 3000;

export interface Phase {
  idx: number;
  kind: PhaseKind;
  sectionIdx: number;
  sectionName: string;
  sectionKind: SectionKind;
  round: number;        // 1-based round within the section (rest phases carry the round they follow)
  rounds: number;       // rounds in the section
  durationMs: number;
  isRound: boolean;     // rest phases are not rounds
}

export interface RoundRecord {
  section_idx: number;
  round: number;
  started_at: number | null;
  ended_at: number | null;
  result: RoundResult;
  ended_by: EndedBy | null;
  restarts: number;
  updated_at: number;
}

export interface PauseRecord {
  started_at: number;
  ended_at: number | null;
  reason: 'tap' | 'left_app';
  section_idx: number | null;
  round: number | null;
}

export interface EventRecord {
  id: string;
  at: number;
  type: EventType;
  section_idx: number | null;
  round: number | null;
  payload?: Record<string, unknown>;
}

export type Status = 'countdown' | 'running' | 'paused' | 'done';
export type SessionStatus = 'in_progress' | 'completed' | 'ended_early';

export interface State {
  v: 1;
  sessionId: string;
  planId: string;
  planVersion: number;
  tz: string;
  utcOffsetMin: number;
  status: Status;
  sessionStatus: SessionStatus;
  startedAt: number;
  endedAt: number | null;
  phaseIdx: number;
  phaseStart: number;               // when the current phase began, shifted forward by pauses
  countdownEnd: number | null;      // set while counting down to start or resume
  pausedAt: number | null;
  restartPending: boolean;          // restart the current round when the countdown ends
  roundDoneAt: number | null;       // EMOM: reps finished early, resting until the minute ends
  rounds: Record<string, RoundRecord>;
  pauses: PauseRecord[];
  events: EventRecord[];
  feel: Feel | null;
  saved: boolean;
  updatedAt: number;
  seq: number;                      // for event ids
}

export const roundKey = (section: number, round: number) => `${section}:${round}`;

/** Turns a plan into a flat list of phases. */
export function buildTimeline(plan: Plan): Phase[] {
  const phases: Phase[] = [];
  plan.sections.forEach((s, sectionIdx) => {
    const base = { sectionIdx, sectionName: s.name, sectionKind: s.kind, rounds: s.rounds };
    if (s.kind === 'warmup' || s.kind === 'cooldown') {
      phases.push({ ...base, idx: phases.length, kind: s.kind, round: 1, durationMs: s.work_s * 1000, isRound: true });
      return;
    }
    for (let r = 1; r <= s.rounds; r++) {
      phases.push({ ...base, idx: phases.length, kind: 'work', round: r, durationMs: s.work_s * 1000, isRound: true });
      if (s.kind === 'intervals' && s.rest_s > 0 && r < s.rounds) {
        phases.push({ ...base, idx: phases.length, kind: 'rest', round: r, durationMs: s.rest_s * 1000, isRound: false });
      }
    }
  });
  return phases;
}

export const plannedTotalMs = (tl: Phase[]) => tl.reduce((a, p) => a + p.durationMs, 0);

// ---------------------------------------------------------------- helpers

function clone(s: State): State {
  return JSON.parse(JSON.stringify(s));
}

function addEvent(s: State, at: number, type: EventType, phase?: Phase, payload?: Record<string, unknown>) {
  s.seq += 1;
  s.events.push({
    id: `${s.sessionId}-${String(s.seq).padStart(5, '0')}`,
    at, type,
    section_idx: phase ? phase.sectionIdx : null,
    round: phase && phase.isRound ? phase.round : null,
    ...(payload ? { payload } : {}),
  });
  s.updatedAt = Math.max(s.updatedAt, at);
}

function openRound(s: State, phase: Phase, at: number) {
  if (!phase.isRound) return;
  const key = roundKey(phase.sectionIdx, phase.round);
  const existing = s.rounds[key];
  s.rounds[key] = {
    section_idx: phase.sectionIdx, round: phase.round,
    started_at: at, ended_at: null, result: 'full', ended_by: null,
    restarts: existing ? existing.restarts : 0, updated_at: at,
  };
}

function closeRound(s: State, phase: Phase, at: number, endedBy: EndedBy, result?: RoundResult) {
  if (!phase.isRound) return;
  const key = roundKey(phase.sectionIdx, phase.round);
  const r = s.rounds[key] ?? {
    section_idx: phase.sectionIdx, round: phase.round, started_at: null, ended_at: null,
    result: 'full' as RoundResult, ended_by: null, restarts: 0, updated_at: at,
  };
  if (r.ended_at === null) r.ended_at = at;
  if (r.ended_by === null) r.ended_by = endedBy;
  if (result) r.result = result;
  r.updated_at = at;
  s.rounds[key] = r;
}

function enterPhase(s: State, tl: Phase[], idx: number, at: number) {
  s.phaseIdx = idx;
  s.phaseStart = at;
  s.roundDoneAt = null;
  const phase = tl[idx];
  openRound(s, phase, at);
  addEvent(s, at, 'phase_start', phase);
}

function finish(s: State, at: number, sessionStatus: SessionStatus) {
  s.status = 'done';
  s.sessionStatus = sessionStatus;
  s.endedAt = at;
  s.countdownEnd = null;
  s.pausedAt = null;
  addEvent(s, at, 'finish', undefined, { status: sessionStatus });
}

/** Leaves the current phase at `at` and moves to the next one (or finishes). */
function advance(s: State, tl: Phase[], at: number, endedBy: EndedBy, result?: RoundResult) {
  closeRound(s, tl[s.phaseIdx], at, endedBy, result);
  if (s.phaseIdx + 1 >= tl.length) finish(s, at, 'completed');
  else enterPhase(s, tl, s.phaseIdx + 1, at);
}

function closeOpenPause(s: State, at: number) {
  const p = s.pauses[s.pauses.length - 1];
  if (p && p.ended_at === null) p.ended_at = at;
}

// ---------------------------------------------------------------- actions

export interface NewSession {
  plan: Plan;
  now: number;
  sessionId: string;
  tz: string;
  utcOffsetMin: number;
}

/** A new workout, starting with a 3-2-1 countdown. */
export function create({ plan, now, sessionId, tz, utcOffsetMin }: NewSession): State {
  const s: State = {
    v: 1, sessionId, planId: plan.id, planVersion: plan.version, tz, utcOffsetMin,
    status: 'countdown', sessionStatus: 'in_progress',
    startedAt: now + COUNTDOWN_MS, endedAt: null,
    phaseIdx: 0, phaseStart: now + COUNTDOWN_MS, countdownEnd: now + COUNTDOWN_MS,
    pausedAt: null, restartPending: false, roundDoneAt: null,
    rounds: {}, pauses: [], events: [], feel: null, saved: false,
    updatedAt: now, seq: 0,
  };
  return s;
}

/** Brings the state up to `now`: ends countdowns, moves through finished phases. */
export function tick(state: State, tl: Phase[], now: number): State {
  if (state.status === 'done' || state.status === 'paused') return state;
  let s = state;
  if (s.status === 'countdown') {
    if (s.countdownEnd === null || now < s.countdownEnd) return state;
    s = clone(state);
    const at = s.countdownEnd!;
    s.countdownEnd = null;
    s.status = 'running';
    if (s.events.length === 0) {
      addEvent(s, at, 'start');
      enterPhase(s, tl, 0, at);
    } else if (s.pausedAt !== null) {
      // resuming: the pause lasted until the countdown ended
      closeOpenPause(s, at);
      if (s.restartPending) {
        s.restartPending = false;
        enterPhase(s, tl, s.phaseIdx, at);
      } else {
        s.phaseStart += at - s.pausedAt;
        if (s.roundDoneAt !== null) s.roundDoneAt += at - s.pausedAt;
      }
      s.pausedAt = null;
      addEvent(s, at, 'resume', tl[s.phaseIdx]);
    } else {
      // countdown after a jump (skip to section): the phase starts now
      enterPhase(s, tl, s.phaseIdx, at);
    }
  }
  // move through any phases that have run out
  let guard = tl.length + 1;
  while (s.status === 'running' && guard-- > 0) {
    const phase = tl[s.phaseIdx];
    const end = s.phaseStart + phase.durationMs;
    if (now < end) break;
    if (s === state) s = clone(state);
    advance(s, tl, end, 'timer');
  }
  return s;
}

/** Main button during work. EMOM: reps done, rest until the minute ends. Intervals: end the round now. */
export function roundDone(state: State, tl: Phase[], now: number): State {
  const s0 = tick(state, tl, now);
  if (s0.status !== 'running') return s0;
  const s = clone(s0);
  const phase = tl[s.phaseIdx];
  if (phase.kind === 'work' && phase.sectionKind === 'emom') {
    if (s.roundDoneAt !== null) return s0;
    s.roundDoneAt = now;
    const r = s.rounds[roundKey(phase.sectionIdx, phase.round)];
    if (r) { r.ended_by = 'round_done'; r.result = 'full'; r.updated_at = now; }
    addEvent(s, now, 'round_done', phase);
    return s;
  }
  addEvent(s, now, 'round_done', phase);
  advance(s, tl, now, 'round_done');
  return s;
}

/** Skip the current round (marked skipped) or the current rest. */
export function skip(state: State, tl: Phase[], now: number): State {
  const s0 = tick(state, tl, now);
  if (s0.status === 'done') return s0;
  const s = clone(s0);
  const phase = tl[s.phaseIdx];
  addEvent(s, now, 'skip', phase);
  if (s.status === 'paused') {
    closeOpenPause(s, now);
    s.pausedAt = null;
    s.status = 'running';
  }
  s.countdownEnd = null;
  s.restartPending = false;
  const alreadyDone = s.roundDoneAt !== null;
  advance(s, tl, now, 'skip', alreadyDone ? undefined : 'skipped');
  return s;
}

/** Go back to the start of the previous phase (or restart the first one). */
export function back(state: State, tl: Phase[], now: number): State {
  const s0 = tick(state, tl, now);
  if (s0.status !== 'running') return s0;
  const s = clone(s0);
  const current = tl[s.phaseIdx];
  addEvent(s, now, 'back', current);
  if (current.isRound) delete s.rounds[roundKey(current.sectionIdx, current.round)];
  enterPhase(s, tl, Math.max(0, s.phaseIdx - 1), now);
  return s;
}

export function pause(state: State, tl: Phase[], now: number, reason: 'tap' | 'left_app' = 'tap'): State {
  const s0 = tick(state, tl, now);
  if (s0.status !== 'running' && s0.status !== 'countdown') return s0;
  const s = clone(s0);
  const phase = tl[s.phaseIdx];
  if (s.status === 'countdown') {
    // pausing during a countdown: keep the pause that is already open, or start one
    if (s.pausedAt === null) {
      s.pausedAt = now;
      s.pauses.push({ started_at: now, ended_at: null, reason, section_idx: phase.sectionIdx, round: phase.isRound ? phase.round : null });
    }
  } else {
    s.pausedAt = now;
    s.pauses.push({ started_at: now, ended_at: null, reason, section_idx: phase.sectionIdx, round: phase.isRound ? phase.round : null });
  }
  s.status = 'paused';
  s.countdownEnd = null;
  addEvent(s, now, reason === 'left_app' ? 'left_app' : 'pause', phase);
  return s;
}

/** Resume after a 3-2-1 countdown. Paused time is not counted. */
export function resume(state: State, tl: Phase[], now: number): State {
  if (state.status !== 'paused') return state;
  const s = clone(state);
  s.status = 'countdown';
  s.countdownEnd = now + COUNTDOWN_MS;
  return s;
}

/** From the pause screen: start the current round again from zero. */
export function restartRound(state: State, tl: Phase[], now: number): State {
  if (state.status !== 'paused') return state;
  const s = clone(state);
  const phase = tl[s.phaseIdx];
  const key = roundKey(phase.sectionIdx, phase.round);
  if (phase.isRound && s.rounds[key]) s.rounds[key].restarts += 1;
  s.restartPending = true;
  addEvent(s, now, 'restart_round', phase);
  return resume(s, tl, now);
}

/** From the pause screen: jump to the first phase of a later section. Rounds in between are skipped. */
export function skipToSection(state: State, tl: Phase[], now: number, sectionIdx: number): State {
  if (state.status !== 'paused') return state;
  const target = tl.findIndex(p => p.sectionIdx === sectionIdx);
  if (target <= state.phaseIdx) return state;
  const s = clone(state);
  addEvent(s, now, 'skip', tl[s.phaseIdx], { to_section: sectionIdx });
  for (let i = s.phaseIdx; i < target; i++) {
    const p = tl[i];
    if (!p.isRound) continue;
    const r = s.rounds[roundKey(p.sectionIdx, p.round)];
    const doneEarly = i === s.phaseIdx && s.roundDoneAt !== null;
    if (r && (r.ended_at !== null || doneEarly)) { closeRound(s, p, s.pausedAt ?? now, 'skip'); continue; }
    closeRound(s, p, s.pausedAt ?? now, 'skip', 'skipped');
  }
  s.phaseIdx = target;
  s.roundDoneAt = null;
  s.restartPending = false;
  s.status = 'countdown';
  s.countdownEnd = now + COUNTDOWN_MS;
  // the pause closes when the countdown ends; the next phase opens then too
  closeOpenPause(s, now + COUNTDOWN_MS);
  s.pausedAt = null;
  return s;
}

/** End now. Unfinished rounds are logged as skipped. */
export function endWorkout(state: State, tl: Phase[], now: number): State {
  const s0 = state.status === 'paused' ? state : tick(state, tl, now);
  if (s0.status === 'done') return s0;
  const s = clone(s0);
  const at = s.pausedAt ?? now;
  closeOpenPause(s, now);
  for (let i = s.phaseIdx; i < tl.length; i++) {
    const p = tl[i];
    if (!p.isRound) continue;
    const key = roundKey(p.sectionIdx, p.round);
    const r = s.rounds[key];
    const current = i === s.phaseIdx;
    const keepResult = current && (s.roundDoneAt !== null || (r && r.ended_at !== null));
    closeRound(s, p, at, 'end_workout', keepResult ? undefined : 'skipped');
  }
  finish(s, now, 'ended_early');
  return s;
}

/** Done screen: change how a round went. */
export function setRoundResult(state: State, section: number, round: number, result: RoundResult, now: number): State {
  const key = roundKey(section, round);
  if (!state.rounds[key]) return state;
  const s = clone(state);
  s.rounds[key].result = result;
  s.rounds[key].updated_at = now;
  addEvent(s, now, 'round_edited', undefined, { section_idx: section, round, result });
  return s;
}

export function setFeel(state: State, feel: Feel, now: number): State {
  const s = clone(state);
  s.feel = feel;
  addEvent(s, now, 'feel_set', undefined, { feel });
  return s;
}

// ---------------------------------------------------------------- reading

export interface View {
  phase: Phase;
  status: Status;
  remainingMs: number;          // left in the current phase (or countdown)
  phaseProgress: number;        // 0..1 of the current phase
  countdownMs: number | null;
  resting: boolean;             // EMOM round done early
  plannedPositionMs: number;    // where we are on the planned timeline
  plannedTotalMs: number;
  next: string;
}

export function view(s: State, tl: Phase[], now: number): View {
  const phase = tl[Math.min(s.phaseIdx, tl.length - 1)];
  const clockNow = s.status === 'paused' ? (s.pausedAt ?? now) : now;
  const elapsed = s.status === 'countdown' && s.events.length === 0 ? 0 : Math.max(0, clockNow - s.phaseStart);
  const inCountdown = s.status === 'countdown' && s.countdownEnd !== null;
  const frozen = inCountdown && s.pausedAt !== null ? Math.max(0, s.pausedAt - s.phaseStart) : null;
  const e = inCountdown ? (s.restartPending ? 0 : (frozen ?? 0)) : Math.min(elapsed, phase.durationMs);
  const before = tl.slice(0, phase.idx).reduce((a, p) => a + p.durationMs, 0);
  return {
    phase,
    status: s.status,
    remainingMs: Math.max(0, phase.durationMs - e),
    phaseProgress: phase.durationMs ? e / phase.durationMs : 0,
    countdownMs: inCountdown ? Math.max(0, s.countdownEnd! - now) : null,
    resting: s.roundDoneAt !== null,
    plannedPositionMs: s.status === 'done' ? plannedTotalMs(tl) : before + e,
    plannedTotalMs: plannedTotalMs(tl),
    next: nextLabel(tl, phase.idx),
  };
}

export function nextLabel(tl: Phase[], idx: number): string {
  const cur = tl[idx];
  const nxt = tl[idx + 1];
  if (!nxt) return 'Next: finish and log';
  if (nxt.kind === 'rest') return `Next: rest ${fmtClock(nxt.durationMs)}`;
  if (nxt.sectionIdx === cur.sectionIdx && nxt.kind === 'work') return `Next: round ${nxt.round}`;
  return `Next: ${nxt.sectionName}`;
}

/** Time spent paused, in ms (open pause counted up to `now`). */
export function pausedMs(s: State, now: number): number {
  return s.pauses.reduce((a, p) => a + ((p.ended_at ?? now) - p.started_at), 0);
}

export function fmtClock(ms: number): string {
  const total = Math.ceil(ms / 1000);
  const m = Math.floor(total / 60);
  const sec = total % 60;
  return `${m}:${String(sec).padStart(2, '0')}`;
}

/** Round statuses for the dots of one section. */
export function sectionRounds(s: State, tl: Phase[], sectionIdx: number) {
  const phases = tl.filter(p => p.sectionIdx === sectionIdx && p.isRound);
  const current = tl[s.phaseIdx];
  return phases.map(p => {
    const r = s.rounds[roundKey(p.sectionIdx, p.round)];
    const isCurrent = s.status !== 'done' && current.isRound && current.sectionIdx === sectionIdx && current.round === p.round;
    const finished = r && r.ended_at !== null;
    return { round: p.round, state: isCurrent ? 'current' : finished ? 'done' : 'todo', result: r?.result ?? null } as const;
  });
}

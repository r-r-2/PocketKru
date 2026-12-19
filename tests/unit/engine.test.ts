import { describe, expect, it } from 'vitest';
import {
  back, buildTimeline, COUNTDOWN_MS, create, endWorkout, pause, pausedMs, plannedTotalMs, restartRound,
  resume, roundDone, roundKey, sectionRounds, setFeel, setRoundResult, skip, skipToSection, tick, view,
  type State,
} from '../../src/shared/engine';
import { findPlan } from '../../src/shared/plans';
import { toPayload, validatePayload } from '../../src/shared/session';

const plan = findPlan('cindy-muaythai')!;
const tl = buildTimeline(plan);
const T0 = Date.UTC(2026, 11, 18, 11, 0, 0);
const S = 1000, M = 60 * S;

function started(): State {
  const s = create({ plan, now: T0, sessionId: '01TESTSESSION0001', tz: 'Asia/Bangkok', utcOffsetMin: 420 });
  return tick(s, tl, T0 + COUNTDOWN_MS);
}
const START = T0 + COUNTDOWN_MS;
// phase start times in the plan: warm-up 0, Cindy rounds 5:00..14:00, shadowboxing 15:00, rest 17:30, ...
const at = (ms: number) => START + ms;

describe('timeline', () => {
  it('turns the plan into phases', () => {
    expect(tl.map(p => `${p.kind}:${p.sectionIdx}:${p.round}`)).toEqual([
      'warmup:0:1',
      ...Array.from({ length: 10 }, (_, i) => `work:1:${i + 1}`),
      'work:2:1', 'rest:2:1', 'work:2:2', 'rest:2:2', 'work:2:3',
      'cooldown:3:1',
    ]);
    expect(plannedTotalMs(tl)).toBe(29.5 * M);
  });
});

describe('running a workout', () => {
  it('counts down 3 seconds before the warm-up', () => {
    const s = create({ plan, now: T0, sessionId: '01TESTSESSION0001', tz: 'Asia/Bangkok', utcOffsetMin: 420 });
    expect(view(s, tl, T0 + 1000).countdownMs).toBe(2000);
    const r = tick(s, tl, T0 + 3000);
    expect(r.status).toBe('running');
    expect(view(r, tl, T0 + 3000).phase.kind).toBe('warmup');
    expect(view(r, tl, T0 + 3000).remainingMs).toBe(5 * M);
  });

  it('moves through phases on its own, even after a long gap', () => {
    const s = tick(started(), tl, at(5 * M + 2 * M + 10 * S)); // round 3 of Cindy, 10s in
    const v = view(s, tl, at(7 * M + 10 * S));
    expect(v.phase.kind).toBe('work');
    expect(v.phase.round).toBe(3);
    expect(v.remainingMs).toBe(50 * S);
    expect(s.rounds[roundKey(1, 1)]).toMatchObject({ result: 'full', ended_by: 'timer' });
  });

  it('finishes and marks the session completed', () => {
    const s = tick(started(), tl, at(29.5 * M + 1));
    expect(s.status).toBe('done');
    expect(s.sessionStatus).toBe('completed');
    expect(s.endedAt).toBe(at(29.5 * M));
    expect(Object.keys(s.rounds)).toHaveLength(15);
  });
});

describe('round done', () => {
  it('in an EMOM keeps the minute running and rests', () => {
    let s = tick(started(), tl, at(5 * M + 40 * S));
    s = roundDone(s, tl, at(5 * M + 40 * S));
    const v = view(s, tl, at(5 * M + 45 * S));
    expect(v.resting).toBe(true);
    expect(v.phase.round).toBe(1);
    expect(v.remainingMs).toBe(15 * S);
    s = tick(s, tl, at(6 * M));
    expect(view(s, tl, at(6 * M)).phase.round).toBe(2);
    expect(view(s, tl, at(6 * M)).resting).toBe(false);
    expect(s.rounds[roundKey(1, 1)].ended_by).toBe('round_done');
  });

  it('in intervals ends the round and starts the rest', () => {
    let s = tick(started(), tl, at(15 * M + 100 * S)); // shadowboxing round 1
    s = roundDone(s, tl, at(15 * M + 100 * S));
    const v = view(s, tl, at(15 * M + 100 * S));
    expect(v.phase.kind).toBe('rest');
    expect(v.remainingMs).toBe(60 * S);
  });
});

describe('skip and back', () => {
  it('skip marks the round skipped and moves on', () => {
    let s = tick(started(), tl, at(5 * M + 5 * S));
    s = skip(s, tl, at(5 * M + 5 * S));
    expect(s.rounds[roundKey(1, 1)]).toMatchObject({ result: 'skipped', ended_by: 'skip' });
    expect(view(s, tl, at(5 * M + 5 * S)).phase.round).toBe(2);
    expect(view(s, tl, at(5 * M + 5 * S)).remainingMs).toBe(60 * S);
  });

  it('skip after round done keeps the round full', () => {
    let s = tick(started(), tl, at(5 * M + 30 * S));
    s = roundDone(s, tl, at(5 * M + 30 * S));
    s = skip(s, tl, at(5 * M + 35 * S));
    expect(s.rounds[roundKey(1, 1)].result).toBe('full');
  });

  it('back goes to the start of the previous phase', () => {
    let s = tick(started(), tl, at(6 * M + 10 * S)); // Cindy round 2
    s = back(s, tl, at(6 * M + 10 * S));
    const v = view(s, tl, at(6 * M + 10 * S));
    expect(v.phase.round).toBe(1);
    expect(v.remainingMs).toBe(60 * S);
    expect(s.rounds[roundKey(1, 2)]).toBeUndefined();
  });
});

describe('pausing', () => {
  it('freezes the clock, and paused time is not counted', () => {
    let s = tick(started(), tl, at(5 * M + 20 * S));
    s = pause(s, tl, at(5 * M + 20 * S));
    expect(view(s, tl, at(5 * M + 2 * M)).remainingMs).toBe(40 * S);
    s = resume(s, tl, at(7 * M + 20 * S));
    expect(view(s, tl, at(7 * M + 21 * S)).countdownMs).toBe(2 * S);
    s = tick(s, tl, at(7 * M + 23 * S)); // countdown done: paused for 2:03
    expect(s.status).toBe('running');
    expect(view(s, tl, at(7 * M + 23 * S)).remainingMs).toBe(40 * S);
    expect(view(s, tl, at(7 * M + 23 * S)).phase.round).toBe(1);
    expect(pausedMs(s, at(8 * M))).toBe(2 * M + 3 * S);
  });

  it('auto-pauses when you leave the app, at that moment', () => {
    let s = tick(started(), tl, at(5 * M + 10 * S));
    s = pause(s, tl, at(5 * M + 10 * S), 'left_app');
    expect(s.pauses[0].reason).toBe('left_app');
    // coming back ten minutes later: still on round 1 with 50s left
    expect(view(s, tl, at(15 * M)).remainingMs).toBe(50 * S);
    expect(s.events.at(-1)?.type).toBe('left_app');
  });

  it('restart this round starts it from zero after the countdown', () => {
    let s = tick(started(), tl, at(5 * M + 45 * S));
    s = pause(s, tl, at(5 * M + 45 * S));
    s = restartRound(s, tl, at(5 * M + 50 * S));
    s = tick(s, tl, at(5 * M + 53 * S));
    const v = view(s, tl, at(5 * M + 53 * S));
    expect(v.phase.round).toBe(1);
    expect(v.remainingMs).toBe(60 * S);
    expect(s.rounds[roundKey(1, 1)].restarts).toBe(1);
  });

  it('skip to a later section marks the rounds in between skipped', () => {
    let s = tick(started(), tl, at(5 * M + 3 * M + 5 * S)); // Cindy round 4
    s = pause(s, tl, at(8 * M + 5 * S));
    s = skipToSection(s, tl, at(8 * M + 30 * S), 2);
    s = tick(s, tl, at(8 * M + 33 * S));
    const v = view(s, tl, at(8 * M + 33 * S));
    expect(v.phase.sectionName).toBe('Shadowboxing');
    expect(v.remainingMs).toBe(150 * S);
    expect(s.rounds[roundKey(1, 4)].result).toBe('skipped');
    expect(s.rounds[roundKey(1, 10)].result).toBe('skipped');
    expect(s.rounds[roundKey(1, 3)].result).toBe('full');
  });
});

describe('ending and logging', () => {
  it('end workout logs the rest as skipped', () => {
    let s = tick(started(), tl, at(16 * M));
    s = pause(s, tl, at(16 * M));
    s = endWorkout(s, tl, at(16 * M + 30 * S));
    expect(s.status).toBe('done');
    expect(s.sessionStatus).toBe('ended_early');
    expect(s.rounds[roundKey(2, 1)].result).toBe('skipped');
    expect(s.rounds[roundKey(3, 1)].result).toBe('skipped');
    expect(s.rounds[roundKey(1, 10)].result).toBe('full');
  });

  it('round results and feel can be changed on the done screen', () => {
    let s = tick(started(), tl, at(30 * M));
    s = setRoundResult(s, 1, 7, 'most', at(31 * M));
    s = setFeel(s, 'hard', at(31 * M));
    expect(s.rounds[roundKey(1, 7)].result).toBe('most');
    expect(s.feel).toBe('hard');
    expect(sectionRounds(s, tl, 1).map(r => r.result)).toContain('most');
  });

  it('builds a payload the API accepts', () => {
    let s = tick(started(), tl, at(30 * M));
    s = setFeel(s, 'good', at(31 * M));
    const p = toPayload(s, '0.1.0');
    expect(validatePayload(p)).toEqual([]);
    expect(p.rounds).toHaveLength(15);
    expect(new Set(p.events.map(e => e.id)).size).toBe(p.events.length);
  });

  it('rejects a bad payload with reasons', () => {
    expect(validatePayload({ id: 'x' })).not.toHaveLength(0);
  });
});

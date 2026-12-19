// PocketKru app: renders the screens and wires taps to the engine.
// Jost is served from this site, never from Google: no visitor data goes to a font host.
import '@fontsource-variable/jost/wght.css';
import './styles.css';
import {
  back, buildTimeline, create, endWorkout, fmtClock, pause, pausedMs, restartRound, resume, roundDone,
  roundKey, sectionRounds, setFeel, setRoundResult, skip, skipToSection, tick, view,
  type Feel, type Phase, type RoundResult, type State,
} from '../shared/engine';
import { DEFAULT_PLAN_ID, findPlan, tasterPlan } from '../shared/plans';
import type { Plan, Section } from '../shared/plan';
import { toPayload } from '../shared/session';
import { PAUSE_GLYPH, figure, icon, type Pose } from './figures';
import { cue, keepAwake, onWakeChange, unlockAudio } from './device';
import { fetchSummary, flushOutbox, loadActive, newId, queue, saveActive, markSeen, lastSeen, useMemoryOnly, fetchHistory, fetchDetail, deleteWorkout, type Summary } from './store';
import { initAnalytics, track } from '../landing/track';
import { sampleDays, sampleDelete, sampleDetail, sampleMonth } from './sample';
import { fullPct, type HistoryMonth, type RoundResultCode, type SessionDetail } from '../shared/history';

const APP_VERSION = '0.1.0';
// /demo/ is public: same screens, a short plan, nothing sent to the server.
const DEMO = location.pathname.startsWith('/demo');
const FULL = DEMO && new URLSearchParams(location.search).has('full');
if (DEMO) useMemoryOnly();
const plan: Plan = DEMO && !FULL ? tasterPlan() : findPlan(DEFAULT_PLAN_ID)!;
const tl: Phase[] = buildTimeline(plan);
const root = document.getElementById('app')!;

let state: State | null = loadActive();
let summary: Summary | null = null;
let selected: string | null = null;   // done screen: round being edited
let awake: boolean | null = null;     // null = not asked yet
let notice = '';
let lastKey = '';
let lastBeep = '';
// past workouts: shown from the start screen, one month at a time
let page: 'ready' | 'history' | 'detail' = 'ready';
let months: HistoryMonth[] = [];      // newest first; older ones load only when asked
let loading = '';                     // the month or workout being fetched
let detail: SessionDetail | null = null;
let confirmDelete = false;
let histNotice = '';

// ---------------------------------------------------------------- helpers

const esc = (t: string) => t.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const sectionOf = (p: Phase): Section => plan.sections[p.sectionIdx];
const exerciseOf = (id: string) => plan.exercises.find(e => e.id === id)!;

function digits(ms: number) {
  return fmtClock(ms).split('').map(c => (c === ':' ? '<span class="colon">:</span>' : `<span>${c}</span>`)).join('');
}

function cardClass(p: Phase, s: State, resting: boolean): string {
  if (s.status === 'paused') return 'pause';
  if (resting || p.kind === 'rest') return 'rest';
  return { warmup: 'warm', work: 'work', cooldown: 'cool', rest: 'rest' }[p.kind];
}

function word(p: Phase, resting: boolean): string {
  if (resting || p.kind === 'rest') return 'REST';
  return { warmup: 'WARM UP', work: 'WORK', cooldown: 'COOL DOWN', rest: 'REST' }[p.kind];
}

function rightLabel(p: Phase): string {
  if (p.kind === 'warmup' || p.kind === 'cooldown') return p.durationMs % 60000 === 0 ? `${p.durationMs / 60000} min` : fmtClock(p.durationMs);
  return `${p.kind === 'rest' ? p.round : p.round} of ${p.rounds}`;
}

function poseFor(p: Phase, resting: boolean): Pose {
  if (resting || p.kind === 'rest') return 'rest';
  if (p.kind === 'warmup') return 'warm';
  if (p.kind === 'cooldown') return 'cool';
  return p.sectionKind === 'emom' ? 'pushup' : 'box';
}

const sectionSeconds = plan.sections.map(sec =>
  sec.kind === 'intervals' ? sec.rounds * sec.work_s + (sec.rounds - 1) * sec.rest_s : sec.rounds * sec.work_s);

function fills(position: number): number[] {
  let start = 0;
  return sectionSeconds.map(len => {
    const f = Math.max(0, Math.min(1, (position - start) / (len * 1000)));
    start += len * 1000;
    return f;
  });
}

function overall(position: number, total: number, label?: string) {
  const f = fills(position);
  const segs = sectionSeconds.map((len, i) =>
    `<div class="seg" style="flex:${len}"><i style="width:${(f[i] * 100).toFixed(1)}%"></i></div>`).join('');
  return `<div class="overall"><div class="segs" data-dyn="segs">${segs}</div>
    <span class="label" data-dyn="overall-label">${label ?? `${fmtClock(position)} of ${fmtClock(total)}`}</span></div>`;
}

function dots(s: State, p: Phase) {
  if (p.rounds <= 1) return '<div class="dots" aria-hidden="true"></div>';
  const items = sectionRounds(s, tl, p.sectionIdx)
    .map(r => `<i class="${r.state === 'current' ? 'current' : r.state === 'done' ? 'done' : ''}"></i>`).join('');
  return `<div class="dots" role="img" aria-label="Round ${p.round} of ${p.rounds}">${items}</div>`;
}

function content(p: Phase, resting: boolean): string {
  const sec = sectionOf(p);
  if (resting) {
    return `<div class="line">${icon('walk', 40)}<span>Round ${p.round} done. Next round starts at 0:00.</span></div>`;
  }
  if (p.kind === 'work' && p.sectionKind === 'emom') {
    return `<div class="exercises">${sec.targets.map(t => {
      const e = exerciseOf(t.exercise);
      return `<div class="exercise">${icon(e.icon, 36)}<span class="n">${t.reps ?? ''}</span><span class="t">${esc(e.name.toLowerCase())}</span></div>`;
    }).join('')}</div>`;
  }
  if (p.kind === 'rest') {
    const e = exerciseOf(sec.targets[0].exercise);
    return `<div class="line">${icon(e.icon, 40)}<span>${esc(sec.name)}, round ${p.round + 1} is next</span></div>`;
  }
  const e = exerciseOf(sec.targets[0].exercise);
  if (p.kind === 'work') {
    return `<div class="line">${icon(e.icon, 40)}<span><b>${esc(sec.name)}</b><span class="sub">${esc(sec.cue ?? '')}</span></span></div>`;
  }
  return `<div class="line">${icon(e.icon, 40)}<span>${esc(sec.cue ?? '')}</span></div>`;
}

const hero = (label: string, action: string) => `<button class="hero" data-action="${action}">${label}</button>`;
const ICON = {
  back: '<svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true"><path d="M12 4 6 10l6 6" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  skip: '<svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true"><path d="M8 4l6 6-6 6" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  pause: '<svg width="20" height="20" viewBox="0 0 22 22" aria-hidden="true"><rect x="4" y="3" width="5" height="16" rx="1.5" fill="currentColor"/><rect x="13" y="3" width="5" height="16" rx="1.5" fill="currentColor"/></svg>',
};
// Under the big button: three equal buttons, Pause in the middle and filled lightly so it stands out.
const controls = () => `<div class="controls">
  <button class="ctl" data-action="back" aria-label="Back to previous round">${ICON.back}Back</button>
  <button class="ctl ctl-pause" data-action="pause">${ICON.pause}Pause</button>
  <button class="ctl" data-action="skip" aria-label="Skip this round">Skip${ICON.skip}</button></div>`;
// Warm-up and cool-down: Pause is the big button, and the one shortcut sits under it.
const shortcut = (label: string) => `<div class="controls one"><button class="ctl" data-action="skip">${label}${ICON.skip}</button></div>`;

// ---------------------------------------------------------------- screens

function readyScreen(): string {
  const now = new Date();
  const dateLabel = now.toLocaleDateString('en-GB', { weekday: 'short' });
  const monthDay = now.toLocaleDateString('en-GB', { month: 'short', day: 'numeric' });
  const total = Math.round(tl.reduce((a, p) => a + p.durationMs, 0) / 60000);
  const bars: Record<string, string> = { warmup: 'var(--warm)', emom: 'var(--work)', intervals: 'var(--work)', cooldown: 'var(--cool)' };
  const rows = plan.sections.map(sec => {
    const e = exerciseOf(sec.targets[0].exercise);
    const detail = sec.kind === 'emom' && sec.work_s === 60 ? `${sec.rounds} rounds, one a minute`
      : sec.rounds > 1 ? `${sec.rounds} rounds of ${fmtClock(sec.work_s * 1000)}`
      : sec.work_s % 60 === 0 ? `${sec.work_s / 60} min` : fmtClock(sec.work_s * 1000);
    return `<div class="plan-row"><i class="bar" style="background:${bars[sec.kind]}"></i>${icon(e.icon, 32)}
      <span><span class="name">${esc(sec.name)}</span><span class="detail">${detail}</span></span></div>`;
  }).join('');

  const y = now.getFullYear(), m = now.getMonth();
  const daysIn = new Date(y, m + 1, 0).getDate();
  const trained = new Set(DEMO ? sampleDays() : summary?.days ?? []);
  const pad = (n: number) => String(n).padStart(2, '0');
  const month = Array.from({ length: daysIn }, (_, i) => {
    const d = `${y}-${pad(m + 1)}-${pad(i + 1)}`;
    const cls = trained.has(d) ? 'trained' : i + 1 < now.getDate() ? 'past' : '';
    return `<i class="${cls}"></i>`;
  }).join('');
  const monthName = now.toLocaleDateString('en-GB', { month: 'long' });

  let last = '<div class="last">First workout. <span class="muted">Start easy, finish strong.</span></div>';
  if (summary?.last) {
    const day = new Date(`${summary.last.local_date}T12:00:00`).toLocaleDateString('en-GB', { weekday: 'long' });
    const main = [...summary.last.sections].sort((a, b) => b.total - a.total)[0];
    const did = main ? `${main.full} of ${main.total} rounds` : 'Done';
    const felt = summary.last.feel ? `, <span class="muted">felt ${summary.last.feel}.</span>` : '.';
    last = `<span class="muted">${day}</span><div class="last" data-testid="last-time">${did}${felt}${summary.aim ? ` ${esc(summary.aim)}.` : ''}</div>`;
  }

  const history = DEMO
    ? `<div class="panel" data-testid="demo-note">${FULL
      ? '<span class="muted">The full workout</span><div class="last">Every round, at full length. <span class="muted">Nothing is saved.</span></div><a class="text-link" href="/demo/">Or try the 3-minute taster</a>'
      : '<span class="muted">A 3-minute taster</span><div class="last">Every screen of a real workout, sped up. <span class="muted">Try pausing and skipping too.</span></div><a class="text-link" href="/demo/?full">Or run the full 30-minute workout</a>'}</div>`
    : '';
  const monthCard = `<button class="panel month-card" data-action="history" aria-label="${monthName}: ${trained.size} workout${trained.size === 1 ? '' : 's'}. Open history">
      <span class="row-label"><b>${monthName}</b><span class="link">${trained.size} workout${trained.size === 1 ? '' : 's'} · History ›</span></span>
      <span class="month" role="img" aria-label="Days trained this month">${month}</span></button>`;
  const sideCards = DEMO ? history + monthCard : `${monthCard}<div class="panel">${last}</div>`;

  return `<section class="card ready" data-testid="screen-ready">
    <div class="ready-head"><span class="date">${dateLabel} <span>${monthDay}</span></span><span class="muted">${total} min</span></div>
    <div class="panel plan-panel">${rows}</div>
    <div class="ready-side">${sideCards}</div>
    ${notice ? `<p class="notice" role="status">${esc(notice)}</p>` : ''}
    <div class="foot">
      ${hero(DEMO ? 'Start the demo' : 'Start workout', 'start')}
    </div>
  </section>`;
}

function countdownScreen(s: State, now: number): string {
  const v = view(s, tl, now);
  const first = s.events.length === 0;
  const p = v.phase;
  return `<section class="card ${cardClass(p, s, false)}" data-testid="screen-countdown">
    ${overall(v.plannedPositionMs, v.plannedTotalMs)}
    <div class="head"><span class="word">${first ? 'GET READY' : 'BACK IN'}</span><span class="right">${esc(p.sectionName)}</span></div>
    <div class="countdown-n" data-dyn="countdown" aria-live="assertive">${Math.ceil((v.countdownMs ?? 0) / 1000)}</div>
    <div class="foot">
      <div class="meta">${first ? `First up: ${esc(p.sectionName)}` : 'Pause time is not counted'}</div>
      ${first ? hero('Cancel', 'cancel') : hero('Pause', 'pause')}
    </div>
  </section>`;
}

function phaseScreen(s: State, now: number): string {
  const v = view(s, tl, now);
  const p = v.phase;
  const resting = v.resting;
  let action = '';
  if (p.kind === 'warmup') action = hero('Pause', 'pause') + shortcut('Skip warm-up');
  else if (p.kind === 'cooldown') action = hero('Pause', 'pause') + shortcut('Finish now');
  else if (p.kind === 'rest') action = hero('I am ready', 'round-done') + controls();
  else if (resting) action = hero('Start next round now', 'skip') + controls();
  else action = hero('Round done', 'round-done') + controls();
  return `<section class="card ${cardClass(p, s, resting)}" data-testid="screen-phase" data-dyn="card">
    ${overall(v.plannedPositionMs, v.plannedTotalMs)}
    <div class="head"><span class="word" data-testid="phase-word">${word(p, resting)}</span><span class="right">${rightLabel(p)}</span></div>
    ${dots(s, p)}
    <div class="timer" data-dyn="timer" data-testid="timer" role="timer" aria-label="Time left">${digits(v.remainingMs)}</div>
    <div class="pill"><i data-dyn="pill" style="width:${(v.phaseProgress * 100).toFixed(1)}%"></i></div>
    ${content(p, resting)}
    ${awake === false && !DEMO ? '<p class="notice">Screen may sleep on this phone. Keep it awake in your settings.</p>' : ''}
    <div class="foot">
      <div class="meta">${v.next}</div>
      <div style="position:relative">${`<div class="figure">${figure(poseFor(p, resting))}</div>`}${action}</div>
    </div>
  </section>`;
}

const LONG_PAUSE_MS = 3 * 60 * 60_000;
/** "25 min", "1 h", "1 h 20 min", "2 days": how long ago the workout was paused. */
function agoLabel(ms: number): string {
  const min = Math.floor(ms / 60_000);
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60), m = min % 60;
  if (h < 24) return m && h < 3 ? `${h} h ${m} min` : `${h} h`;
  const d = Math.floor(h / 24);
  return d === 1 ? '1 day' : `${d} days`;
}

function pausedScreen(s: State, now: number): string {
  const v = view(s, tl, now);
  const p = v.phase;
  const away = s.pausedAt === null ? 0 : now - s.pausedAt;
  const meta = away >= 5 * 60_000 ? `Paused ${agoLabel(away)} ago, not counted` : 'Pause time is not counted';
  const longAway = away >= LONG_PAUSE_MS;
  const later = plan.sections.map((sec, i) => ({ sec, i })).filter(x => x.i > p.sectionIdx);
  return `<section class="card pause" data-testid="screen-paused">
    ${overall(v.plannedPositionMs, v.plannedTotalMs)}
    <div class="head"><span class="word">${PAUSE_GLYPH}PAUSED</span><span class="right">${rightLabel(p)}</span></div>
    ${dots(s, p)}
    <div class="timer" data-testid="timer">${digits(v.remainingMs)}</div>
    <div class="pill"><i style="width:${(v.phaseProgress * 100).toFixed(1)}%"></i></div>
    <div class="foot">
      <div class="meta" data-testid="paused-meta">${meta}</div>
      <div style="position:relative"><div class="figure">${figure('pause')}</div>${hero('Resume', 'resume')}</div>
      <div class="options"><div class="label">${longAway ? 'Been a while? Start over, or skip ahead.' : 'Too tired? Skip ahead.'}</div>
        ${longAway ? '<button class="option" data-action="start-over">Start over</button>' : ''}
        ${p.isRound ? '<button class="option" data-action="restart">Restart this round</button>' : ''}
        <button class="option" data-action="skip">${p.kind === 'rest' ? 'Skip this rest' : 'Skip this round'}</button>
        ${later.map(x => `<button class="option" data-action="skip-to" data-section="${x.i}">Skip to ${esc(x.sec.name)}</button>`).join('')}
        <button class="option danger" data-action="end">End workout and log it</button>
      </div>
    </div>
  </section>`;
}

function doneScreen(s: State): string {
  const end = s.endedAt ?? Date.now();
  const activeMin = Math.max(0, Math.round((end - s.startedAt - pausedMs(s, end)) / 60000));
  const time = (t: number) => new Date(t).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }).toLowerCase();
  const sections = plan.sections.map((sec, i) => ({ sec, i })).filter(x => x.sec.rounds > 1).map(({ sec, i }) => {
    const rounds = sectionRounds(s, tl, i);
    const counts = (['full', 'most', 'half', 'skipped'] as RoundResult[])
      .map(r => [r, rounds.filter(x => x.result === r).length] as const).filter(([, n]) => n > 0)
      .map(([r, n]) => `${n} ${r}`).join(', ');
    const dotsHtml = rounds.map(r => {
      const key = roundKey(i, r.round);
      return `<button class="${r.result ?? 'skipped'}${selected === key ? ' selected' : ''}" data-action="select-round" data-key="${key}"
        aria-label="${esc(sec.name)} round ${r.round}: ${r.result ?? 'skipped'}"></button>`;
    }).join('');
    let chips = '';
    if (selected && selected.startsWith(`${i}:`)) {
      const round = Number(selected.split(':')[1]);
      const cur = s.rounds[selected]?.result;
      chips = `<div style="font-size:16px">Round ${round} went how?</div><div class="chips">${(['full', 'most', 'half', 'skipped'] as RoundResult[])
        .map(r => `<button class="chip" aria-pressed="${cur === r}" data-action="result" data-section="${i}" data-round="${round}" data-result="${r}">${r[0].toUpperCase() + r.slice(1)}</button>`).join('')}</div>`;
    }
    return `<div class="row-label"><b>${esc(sec.name)}</b><span>${counts}</span></div><div class="done-dots">${dotsHtml}</div>${chips}`;
  }).join('');
  const feels: Feel[] = ['easy', 'good', 'hard', 'wrecked'];
  return `<section class="card done" data-testid="screen-done">
    ${overall(1, 1, s.sessionStatus === 'completed' ? 'All done' : 'Ended early')}
    <div class="head"><span class="word">DONE</span><span class="right" style="font-size:18px">${DEMO ? 'That was the demo' : `${time(s.startedAt)} to ${time(end)}`}</span></div>
    <div class="big-minutes"><b data-testid="minutes">${activeMin}</b><span>minutes</span></div>
    <div class="done-rounds">${sections}</div>
    <div class="done-feel"><div class="row-label"><b>How did it feel?</b></div>
    <div class="chips">${feels.map(f => `<button class="chip" aria-pressed="${s.feel === f}" data-action="feel" data-feel="${f}">${f[0].toUpperCase() + f.slice(1)}</button>`).join('')}</div></div>
    <div class="foot"><div style="position:relative"><div class="figure">${figure('done')}</div>${DEMO ? hero("I'd use this", 'interest') : hero('Save workout', 'save')}</div></div>
  </section>`;
}

// ---------------------------------------------------------------- history

const pad2 = (n: number) => String(n).padStart(2, '0');
const thisMonth = () => { const d = new Date(); return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}`; };
function monthLabel(m: string): string {
  const d = new Date(`${m}-01T12:00:00`);
  const sameYear = d.getFullYear() === new Date().getFullYear();
  return d.toLocaleDateString('en-GB', sameYear ? { month: 'long' } : { month: 'long', year: 'numeric' });
}
const dayLabel = (localDate: string) =>
  new Date(`${localDate}T12:00:00`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
function clockLabel(local: string): string {
  const [h, m] = local.slice(11, 16).split(':').map(Number);
  return `${((h + 11) % 12) + 1}:${pad2(m)} ${h < 12 ? 'am' : 'pm'}`;
}
function activeLabel(sec: number): string {
  const min = Math.round(sec / 60);
  return min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${pad2(min % 60)}`;
}
const rdots = (rounds: RoundResultCode[], size = '') =>
  `<span class="rdots${size}" aria-hidden="true">${rounds.map(r => `<i class="${r}"></i>`).join('')}</span>`;
const feelWord = (f: string | null) => (f ? f[0].toUpperCase() + f.slice(1) : '');

function monthBlock(h: HistoryMonth): string {
  const rows = h.sessions.map(it => {
    const sum = it.sections.map(sec => `${esc(sec.name)} ${sec.rounds.filter(r => r === 'full').length} of ${sec.rounds.length} full`).join(', ');
    return `<button class="hist-row" data-action="open" data-id="${esc(it.id)}"
        aria-label="${dayLabel(it.local_date)}, ${activeLabel(it.active_s ?? 0)}. ${sum}.${it.feel ? ` Felt ${it.feel}.` : ''}${it.status === 'ended_early' ? ' Ended early.' : ''}">
      <span class="hr-top"><b>${dayLabel(it.local_date)}</b><span>${clockLabel(it.local_start)} · ${activeLabel(it.active_s ?? 0)}</span></span>
      <span class="hr-bot"><span class="hr-dots">${it.sections.map(sec => rdots(sec.rounds)).join('')}</span>${it.feel ? `<span class="feel">${feelWord(it.feel)}</span>` : ''}</span>
      ${it.status === 'ended_early' ? '<span class="ended">Ended early</span>' : ''}
    </button>`;
  }).join('');
  return `<section class="hist-month" data-month="${h.month}">
    <h2>${monthLabel(h.month)}</h2>
    <div class="panel stats">
      <div><b>${h.workouts}</b><span>workout${h.workouts === 1 ? '' : 's'}</span></div>
      <div><b>${h.workouts ? activeLabel(h.active_s) : '0 min'}</b><span>active</span></div>
      <div><b>${h.full_pct === null ? '–' : `${h.full_pct}%`}</b><span>rounds full</span></div>
    </div>
    ${h.sessions.length ? `<div class="panel hist-list">${rows}</div>` : '<p class="hist-empty">No workouts yet this month.</p>'}
  </section>`;
}

function historyScreen(): string {
  const last = months[months.length - 1];
  const older = last?.prev
    ? `<button class="older" data-action="older" data-month="${last.prev}">${loading === last.prev ? 'Loading…' : `‹ ${monthLabel(last.prev)}`}</button>`
    : last ? '<p class="hist-end">That is every workout so far.</p>' : '';
  return `<section class="card history" data-testid="screen-history">
    <div class="sheet">
      <div class="hist-head"><button class="back-link" data-action="ready">‹ History</button>${DEMO ? '<span class="muted">Sample workouts</span>' : ''}</div>
      ${months.length ? months.map(monthBlock).join('') : `<p class="hist-empty">${loading ? 'Loading…' : esc(histNotice || 'Could not load your workouts. Check your connection and try again.')}</p>`}
      ${older}
      <p class="legend" aria-hidden="true"><span>${rdots(['full'])} full</span><span>${rdots(['most'])} most</span><span>${rdots(['half'])} half</span><span>${rdots(['skipped'])} skipped</span></p>
    </div>
  </section>`;
}

function detailScreen(d: SessionDetail): string {
  const date = dayLabel(d.local_start.slice(0, 10));
  const minutes = Math.round((d.active_s ?? 0) / 60);
  const span = `${clockLabel(d.local_start)}${d.local_end ? ` to ${clockLabel(d.local_end)}` : ''}${d.paused_s >= 60 ? ` · paused ${Math.round(d.paused_s / 60)} min` : ''}`;
  const secs = d.sections.map(sec => {
    if (sec.rounds.length <= 1) {
      const r = sec.rounds[0];
      return `<div class="row-label"><b>${esc(sec.name)}</b><span>${r === 'skipped' ? 'Skipped' : sec.work_s % 60 === 0 ? `${sec.work_s / 60} min` : fmtClock(sec.work_s * 1000)}</span></div>`;
    }
    const counts = (['full', 'most', 'half', 'skipped'] as const)
      .map(r => [r, sec.rounds.filter(x => x === r).length] as const).filter(([, n]) => n > 0).map(([r, n]) => `${n} ${r}`).join(', ');
    return `<div class="sec"><div class="row-label"><b>${esc(sec.name)}</b><span>${counts}</span></div>${rdots(sec.rounds, ' big')}</div>`;
  }).join('');
  const feels = ['easy', 'good', 'hard', 'wrecked'];
  const del = confirmDelete
    ? `<div class="confirm" role="alertdialog" aria-label="Delete this workout?"><p>Delete this workout? This can't be undone.</p>
        <div class="confirm-row"><button class="ctl" data-action="keep">Keep it</button><button class="ctl danger-fill" data-action="delete-yes">Delete</button></div></div>`
    : '<button class="del" data-action="delete">Delete workout</button>';
  return `<section class="card detail" data-testid="screen-detail">
    <div class="sheet">
      <div class="hist-head"><button class="back-link" data-action="history">‹ History</button><span class="muted">${date}</span></div>
      <div class="panel when">
        <div class="big-minutes"><b>${minutes}</b><span>minute${minutes === 1 ? '' : 's'}</span></div>
        <p class="span">${span}</p>
        ${d.status === 'ended_early' ? '<span class="ended">Ended early</span>' : ''}
      </div>
      <div class="panel secs">${secs}</div>
      ${d.feel ? `<div class="panel felt"><div class="row-label"><b>Felt</b></div><div class="chips" aria-label="Felt ${d.feel}">${feels.map(f => `<span class="chip" aria-hidden="true" data-on="${f === d.feel}">${feelWord(f)}</span>`).join('')}</div></div>` : ''}
      ${histNotice ? `<p class="notice" role="status">${esc(histNotice)}</p>` : ''}
      <div class="foot">${hero('Back to history', 'history')}${del}</div>
    </div>
  </section>`;
}

async function loadMonth(month: string) {
  loading = month; render();
  const h = DEMO ? sampleMonth(month) : await fetchHistory(month);
  loading = '';
  if (h && !months.some(x => x.month === h.month)) months.push(h);
  render();
}

// ---------------------------------------------------------------- render

function screenKey(now: number): string {
  if (!state || state.saved) {
    if (page === 'history') return `history|${months.map(m => `${m.month}:${m.sessions.length}`).join(',')}|${loading}|${histNotice}`;
    if (page === 'detail') return `detail|${detail?.id}|${confirmDelete}|${histNotice}|${loading}`;
    return `ready|${JSON.stringify(summary)}|${notice}|${state ? 1 : 0}`;
  }
  const v = view(state, tl, now);
  const rounds = Object.values(state.rounds).map(r => `${r.round}${r.result[0]}${r.ended_at ? 1 : 0}`).join('');
  const pausedMin = state.status === 'paused' && state.pausedAt !== null ? Math.floor((now - state.pausedAt) / 60_000) : 0;
  return [state.status, pausedMin, state.phaseIdx, v.resting, rounds, state.feel, selected, awake, state.events.length === 0].join('|');
}

function render() {
  const now = Date.now();
  const key = screenKey(now);
  if (key !== lastKey) {
    const reading = !state || state.saved;
    const wasReading = document.body.classList.contains('scroll');
    document.body.classList.toggle('scroll', reading);
    if (lastKey.split('|')[0] !== key.split('|')[0] || reading !== wasReading) window.scrollTo(0, 0);
    lastKey = key;
    if ((!state || state.saved) && page === 'history') root.innerHTML = historyScreen();
    else if ((!state || state.saved) && page === 'detail' && detail) root.innerHTML = detailScreen(detail);
    else if (!state || state.saved) root.innerHTML = readyScreen();
    else if (state.status === 'countdown') root.innerHTML = countdownScreen(state, now);
    else if (state.status === 'paused') root.innerHTML = pausedScreen(state, now);
    else if (state.status === 'done') root.innerHTML = doneScreen(state);
    else root.innerHTML = phaseScreen(state, now);
    return;
  }
  // same screen: only update the moving parts
  if (!state || state.status === 'done' || state.status === 'paused') return;
  const v = view(state, tl, now);
  const timer = root.querySelector('[data-dyn="timer"]');
  if (timer) timer.innerHTML = digits(v.remainingMs);
  const pill = root.querySelector<HTMLElement>('[data-dyn="pill"]');
  if (pill) pill.style.width = `${(v.phaseProgress * 100).toFixed(1)}%`;
  const cd = root.querySelector('[data-dyn="countdown"]');
  if (cd) cd.textContent = String(Math.ceil((v.countdownMs ?? 0) / 1000));
  const label = root.querySelector('[data-dyn="overall-label"]');
  if (label) label.textContent = `${fmtClock(v.plannedPositionMs)} of ${fmtClock(v.plannedTotalMs)}`;
  const f = fills(v.plannedPositionMs);
  root.querySelectorAll<HTMLElement>('[data-dyn="segs"] .seg i').forEach((el, i) => { el.style.width = `${(f[i] * 100).toFixed(1)}%`; });
  const card = root.querySelector('[data-dyn="card"]');
  if (card) card.classList.toggle('pulse', v.phase.kind === 'work' && !v.resting && v.remainingMs <= 3000);
}

// ---------------------------------------------------------------- state changes

function set(next: State | null) {
  const prev = state;
  state = next;
  if (next) saveActive(next); else saveActive(null);
  if (prev && next) sounds(prev, next);
  if (next && (next.status === 'running' || next.status === 'countdown' || next.status === 'paused')) void keepAwake(true);
  else void keepAwake(false);
  render();
}

// The public demo is counted in Google Analytics without cookies (src/landing/track.ts). The app at /app never is.
const PLAN_TAG = FULL ? 'full' : 'taster';
if (DEMO) initAnalytics({ page_title: FULL ? 'PocketKru demo (full)' : 'PocketKru demo' });

function sounds(prev: State, next: State) {
  if (DEMO && next.status === 'done' && prev.status !== 'done') track('demo_finish', { plan: PLAN_TAG });
  if (next.status === 'done' && prev.status !== 'done') return cue.finish();
  if (next.status === 'running' && (prev.phaseIdx !== next.phaseIdx || prev.status !== 'running')) cue.phase();
}

let lastSeenWrite = 0;
function loop() {
  if (!state || state.saved) return;
  const now = Date.now();
  if (now - lastSeenWrite > 2000) { lastSeenWrite = now; markSeen(now); }
  const next = tick(state, tl, now);
  if (next !== state) set(next);
  else render();
  // a short beep for each of the last three seconds of a phase
  if (state.status === 'running') {
    const v = view(state, tl, now);
    const sec = Math.ceil(v.remainingMs / 1000);
    const tag = `${state.phaseIdx}:${sec}`;
    if (sec >= 1 && sec <= 3 && !v.resting && tag !== lastBeep) { lastBeep = tag; cue.tick(); }
  }
}

async function refreshSummary() {
  if (DEMO) return;
  const now = new Date();
  const month = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  summary = await fetchSummary(plan.id, month);
  render();
}

root.addEventListener('click', ev => {
  const el = (ev.target as HTMLElement).closest<HTMLElement>('[data-action]');
  if (!el) return;
  const now = Date.now();
  const a = el.dataset.action;
  switch (a) {
    case 'start': {
      if (DEMO) track('demo_start', { plan: PLAN_TAG });
      unlockAudio();
      notice = '';
      const id = newId(now);
      set(create({
        plan, now, sessionId: id,
        tz: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
        utcOffsetMin: -new Date(now).getTimezoneOffset(),
      }));
      break;
    }
    case 'cancel': set(null); break;
    case 'history': {
      page = 'history'; confirmDelete = false; histNotice = '';
      if (!months.length) void loadMonth(thisMonth()); else render();
      window.scrollTo(0, 0);
      break;
    }
    case 'older': if (!loading) void loadMonth(el.dataset.month!); break;
    case 'ready': page = 'ready'; months = []; render(); break;
    case 'open': {
      const id = el.dataset.id!;
      loading = id;
      void (DEMO ? Promise.resolve(sampleDetail(id)) : fetchDetail(id)).then(d => {
        loading = '';
        if (d) { detail = d; page = 'detail'; confirmDelete = false; histNotice = ''; }
        else histNotice = 'Could not open that workout. Check your connection and try again.';
        render();
      });
      break;
    }
    case 'delete': confirmDelete = true; render(); break;
    case 'keep': confirmDelete = false; render(); break;
    case 'delete-yes': {
      const d = detail!;
      void (DEMO ? Promise.resolve(sampleDelete(d.id)) : deleteWorkout(d.id)).then(ok => {
        if (!ok) { histNotice = 'Could not delete it: no connection. Try again when you are online.'; confirmDelete = false; render(); return; }
        for (const m of months) {
          const gone = m.sessions.find(x => x.id === d.id);
          if (!gone) continue;
          m.sessions = m.sessions.filter(x => x.id !== d.id);
          m.workouts = m.sessions.length;
          m.active_s -= gone.active_s ?? 0;
          m.full_pct = fullPct(m.sessions);
        }
        detail = null; page = 'history'; histNotice = '';
        render();
        void refreshSummary();
      });
      break;
    }
    case 'start-over': selected = null; set(null); break;
    case 'round-done': set(roundDone(state!, tl, now)); break;
    case 'skip': set(skip(state!, tl, now)); break;
    case 'back': set(back(state!, tl, now)); break;
    case 'pause': set(pause(state!, tl, now, 'tap')); break;
    case 'resume': unlockAudio(); set(resume(state!, tl, now)); break;
    case 'restart': unlockAudio(); set(restartRound(state!, tl, now)); break;
    case 'skip-to': unlockAudio(); set(skipToSection(state!, tl, now, Number(el.dataset.section))); break;
    case 'end': set(endWorkout(state!, tl, now)); break;
    case 'select-round': selected = selected === el.dataset.key ? null : el.dataset.key!; render(); break;
    case 'result': set(setRoundResult(state!, Number(el.dataset.section), Number(el.dataset.round), el.dataset.result as RoundResult, now)); break;
    case 'feel': set(setFeel(state!, el.dataset.feel as Feel, now)); break;
    case 'interest': track('demo_interest', { plan: PLAN_TAG }); saveActive(null); location.href = '/#interest'; break;
    case 'save': {
      queue(toPayload(state!, APP_VERSION));
      selected = null;
      set(null);
      notice = 'Saved. Syncing…';
      render();
      void flushOutbox().then(left => {
        notice = left ? 'Saved on this phone. It will sync when you are online.' : 'Saved.';
        return refreshSummary();
      });
      break;
    }
  }
});

// Leaving the app (a call, a notification, switching apps) pauses the workout at that moment.
function leftApp() {
  if (!state) return;
  const resumingCountdown = state.status === 'countdown' && state.events.length > 0;
  if (state.status === 'running' || resumingCountdown) set(pause(state, tl, Date.now(), 'left_app'));
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') leftApp(); });
window.addEventListener('pagehide', leftApp);
if (!DEMO) window.addEventListener('online', () => void flushOutbox().then(() => refreshSummary()));

onWakeChange(ok => { awake = ok; render(); });

// A workout left running when the app was closed resumes paused, never silently skipped ahead.
if (state && state.status === 'running') {
  const seen = lastSeen() || state.updatedAt;
  state = pause(state, tl, Math.min(Date.now(), Math.max(seen, state.updatedAt) + 1000), 'left_app');
  saveActive(state);
}

render();
if (!DEMO) void flushOutbox().then(() => refreshSummary());
setInterval(loop, 200);

if ('serviceWorker' in navigator && import.meta.env.PROD && !DEMO) {
  window.addEventListener('load', () => void navigator.serviceWorker.register('/sw.js', { scope: '/app/' }).catch(() => {}));
}

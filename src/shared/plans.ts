// Every plan the app knows about. Add a plan by adding a JSON file to plans/ and listing it here.
import cindy from '../../plans/cindy-muaythai.json';
import { assertPlan, type Plan } from './plan';

export const PLANS: Plan[] = [assertPlan(cindy)];
export const DEFAULT_PLAN_ID = 'cindy-muaythai';

export function findPlan(id: string, version?: number): Plan | undefined {
  return PLANS.find(p => p.id === id && (version === undefined || p.version === version));
}

/** The public demo's 3-minute taster: the default plan with every phase cut short. */
export function tasterPlan(): Plan {
  const base = findPlan(DEFAULT_PLAN_ID)!;
  const cut: Record<string, { rounds: number; work_s: number; rest_s: number }> = {
    warmup: { rounds: 1, work_s: 20, rest_s: 0 },
    emom: { rounds: 3, work_s: 30, rest_s: 0 },
    intervals: { rounds: 2, work_s: 25, rest_s: 10 },
    cooldown: { rounds: 1, work_s: 20, rest_s: 0 },
  };
  return assertPlan({
    ...base,
    id: `${base.id}-taster`,
    name: `${base.name} (3-minute taster)`,
    sections: base.sections.map(sec => {
      const c = cut[sec.kind] ?? { rounds: sec.rounds, work_s: sec.work_s, rest_s: sec.rest_s };
      return { ...sec, ...c, targets: sec.targets.map(t => (t.seconds ? { ...t, seconds: c.work_s } : t)) };
    }),
  });
}

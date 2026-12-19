// Every plan the app knows about. Add a plan by adding a JSON file to plans/ and listing it here.
import cindy from '../../plans/cindy-muaythai.json';
import { assertPlan, type Plan } from './plan';

export const PLANS: Plan[] = [assertPlan(cindy)];
export const DEFAULT_PLAN_ID = 'cindy-muaythai';

export function findPlan(id: string, version?: number): Plan | undefined {
  return PLANS.find(p => p.id === id && (version === undefined || p.version === version));
}

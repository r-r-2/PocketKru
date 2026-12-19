// Plan files (plans/*.json): the shape, and a validator that explains every problem.

export type SectionKind = 'warmup' | 'emom' | 'intervals' | 'cooldown';
export type ExerciseCategory = 'push' | 'pull' | 'legs' | 'core' | 'cardio' | 'skill' | 'mobility';
export type Icon = 'walk' | 'row' | 'push' | 'squat' | 'box';

export interface Exercise {
  id: string;
  name: string;
  category: ExerciseCategory;
  unit: 'reps' | 'seconds';
  icon: Icon;
  equipment?: string;
}

export interface Target {
  exercise: string;
  reps?: number;
  seconds?: number;
}

export interface Section {
  name: string;
  kind: SectionKind;
  rounds: number;
  work_s: number;
  rest_s: number;
  cue?: string;
  targets: Target[];
}

export interface Plan {
  id: string;
  version: number;
  name: string;
  exercises: Exercise[];
  sections: Section[];
}

const KINDS: SectionKind[] = ['warmup', 'emom', 'intervals', 'cooldown'];
const CATEGORIES: ExerciseCategory[] = ['push', 'pull', 'legs', 'core', 'cardio', 'skill', 'mobility'];
const ICONS: Icon[] = ['walk', 'row', 'push', 'squat', 'box'];
const isPosInt = (n: unknown): n is number => Number.isInteger(n) && (n as number) > 0;

/** Returns a list of problems; an empty list means the plan is valid. */
export function validatePlan(p: any): string[] {
  const errors: string[] = [];
  if (!p || typeof p !== 'object') return ['plan must be an object'];
  if (typeof p.id !== 'string' || !/^[a-z0-9-]+$/.test(p.id)) errors.push('id must be lowercase letters, digits and dashes');
  if (!isPosInt(p.version)) errors.push('version must be a positive whole number');
  if (typeof p.name !== 'string' || !p.name.trim()) errors.push('name is required');
  const ids = new Set<string>();
  if (!Array.isArray(p.exercises) || p.exercises.length === 0) errors.push('exercises must be a non-empty list');
  else p.exercises.forEach((e: any, i: number) => {
    const at = `exercises[${i}]`;
    if (typeof e.id !== 'string' || !/^[a-z0-9_]+$/.test(e.id)) errors.push(`${at}.id must be lowercase letters, digits and underscores`);
    else if (ids.has(e.id)) errors.push(`${at}.id "${e.id}" is used twice`);
    else ids.add(e.id);
    if (typeof e.name !== 'string' || !e.name.trim()) errors.push(`${at}.name is required`);
    if (!CATEGORIES.includes(e.category)) errors.push(`${at}.category must be one of ${CATEGORIES.join(', ')}`);
    if (e.unit !== 'reps' && e.unit !== 'seconds') errors.push(`${at}.unit must be reps or seconds`);
    if (!ICONS.includes(e.icon)) errors.push(`${at}.icon must be one of ${ICONS.join(', ')}`);
  });
  if (!Array.isArray(p.sections) || p.sections.length === 0) errors.push('sections must be a non-empty list');
  else p.sections.forEach((s: any, i: number) => {
    const at = `sections[${i}]`;
    if (typeof s.name !== 'string' || !s.name.trim()) errors.push(`${at}.name is required`);
    if (!KINDS.includes(s.kind)) errors.push(`${at}.kind must be one of ${KINDS.join(', ')}`);
    if (!isPosInt(s.rounds)) errors.push(`${at}.rounds must be a positive whole number`);
    if (!isPosInt(s.work_s)) errors.push(`${at}.work_s must be a positive whole number of seconds`);
    if (!Number.isInteger(s.rest_s) || s.rest_s < 0) errors.push(`${at}.rest_s must be 0 or more seconds`);
    if ((s.kind === 'warmup' || s.kind === 'cooldown') && s.rounds !== 1) errors.push(`${at}: warm-up and cool-down have exactly 1 round`);
    if (!Array.isArray(s.targets) || s.targets.length === 0) errors.push(`${at}.targets must be a non-empty list`);
    else s.targets.forEach((t: any, j: number) => {
      const tat = `${at}.targets[${j}]`;
      if (!ids.has(t.exercise)) errors.push(`${tat}.exercise "${t.exercise}" is not in exercises`);
      if (t.reps === undefined && t.seconds === undefined) errors.push(`${tat} needs reps or seconds`);
      if (t.reps !== undefined && !isPosInt(t.reps)) errors.push(`${tat}.reps must be a positive whole number`);
      if (t.seconds !== undefined && !isPosInt(t.seconds)) errors.push(`${tat}.seconds must be a positive whole number`);
    });
  });
  return errors;
}

export function assertPlan(p: unknown): Plan {
  const errors = validatePlan(p);
  if (errors.length) throw new Error(`Invalid plan:\n- ${errors.join('\n- ')}`);
  return p as Plan;
}

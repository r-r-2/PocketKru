import { describe, expect, it } from 'vitest';
import { validatePlan } from '../../src/shared/plan';
import { PLANS } from '../../src/shared/plans';

describe('plans', () => {
  it('every plan in plans/ is valid', () => {
    for (const p of PLANS) expect(validatePlan(p), p.id).toEqual([]);
  });
  it('explains what is wrong', () => {
    const errors = validatePlan({ id: 'Bad Id', version: 0, name: '', exercises: [], sections: [] });
    expect(errors.join('\n')).toMatch(/id must be/);
    expect(errors.join('\n')).toMatch(/version/);
  });
  it('catches a target pointing at an unknown exercise', () => {
    const p = structuredClone(PLANS[0]) as any;
    p.sections[1].targets[0].exercise = 'burpee';
    expect(validatePlan(p).join('\n')).toMatch(/"burpee" is not in exercises/);
  });
});

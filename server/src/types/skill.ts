export type SkillDifficulty = 'beginner' | 'intermediate' | 'advanced';

// Stored in the `skills` collection. The slug is the `_id`, and it is the same
// id that jobs, users and study plans use to refer to a skill.
export interface SkillDocument {
  /** Stable slug, e.g. "pytorch". */
  _id: string;
  name: string;
  /** Broad grouping for display and filtering, e.g. "Deep Learning". Absent until someone assigns one. */
  category?: string;
  /** Absent for imported skills (O*NET gives no difficulty). Absent means unknown, not easy. */
  difficulty?: SkillDifficulty;
  /** Rough study time to reach a working level, for someone who has the prerequisites. Absent means unknown, not zero. */
  estimatedHours?: number;
  /** Skills to learn first: `_id`s in this collection. Used to order a study plan. Empty if none are known. */
  prerequisiteIds: string[];
  /** Where an imported skill came from, e.g. "onet". Absent for hand-written skills. */
  source?: string;
  /** The skill's id in `source`, e.g. the O*NET element id "2.A.1.e". */
  externalId?: string;
}

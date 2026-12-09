export type Kind = 'goal' | 'objective' | 'initiative' | 'task';
export type Status = 'todo' | 'active' | 'blocked' | 'done' | 'dropped';
export type Repeat = 'daily' | 'weekdays' | 'weekly' | 'monthly';

/** A day without a time, as YYYY-MM-DD in the device's local calendar. */
export type Day = string;

export interface Item {
  id: string;
  /** null = top of the pyramid (kind 'goal') or not placed yet (anything else). */
  parentId: string | null;
  kind: Kind;
  title: string;
  notes: string;
  status: Status;
  start: Day | null;
  end: Day | null;
  /** The day I intend to work on it. Drives the Today view. */
  planned: Day | null;
  repeat: Repeat | null;
  /** An objective or initiative that runs without an end, so it is rated rather than finished. Never a task. */
  ongoing?: boolean;
  /** How an ongoing item is going, 1 (struggling) to 5 (excellent). */
  rating?: number | null;
  ratedAt?: string | null;
  /** A task that just needs doing and deliberately stays outside the pyramid (fix the tap). */
  chore?: boolean;
  /**
   * Numbers that show whether an objective or initiative is working: key results on an
   * objective, success measures on an initiative, KPIs on an ongoing item. Their values are
   * readings in the log, so two devices can record values without overwriting each other.
   */
  measures?: Measure[];
  sort: number;
  createdAt: string;
  /** Client clock, ISO UTC. The newest write wins when two devices disagree. */
  updatedAt: string;
  completedAt: string | null;
  deleted: boolean;
}

/**
 * 'review' entries came from the weekly review, which is gone; old ones still show in an item's log.
 * 'measure' entries are readings of a measure, with the measure and value as JSON in the text.
 */
export type LogKind = 'note' | 'done' | 'review' | 'rating' | 'measure';

/**
 * 'target': move a number from where it started to a target (revenue from 4 to 6 m kr, weight
 * from 82 to 76 kg). 'keep': hold a number on the right side of a limit (sleep at least 7 hours).
 */
export type MeasureType = 'target' | 'keep';

export interface Measure {
  id: string;
  name: string;
  /** Shown after the number: kr, %, kg, customers. May be empty. */
  unit: string;
  type: MeasureType;
  /** 'target': the value at the start, the baseline progress is counted from. Unused for 'keep'. */
  start: number;
  /** 'target': the value to reach. 'keep': the limit. */
  target: number;
  /** 'keep': stay at or above the limit, or at or below it. */
  keep?: 'above' | 'below';
}

export interface LogEntry {
  id: string;
  itemId: string;
  kind: LogKind;
  text: string;
  at: string;
  updatedAt: string;
  deleted: boolean;
}

export const KINDS: Kind[] = ['goal', 'objective', 'initiative', 'task'];

export const KIND_LABEL: Record<Kind, string> = {
  goal: 'Goal',
  objective: 'Objective',
  initiative: 'Initiative',
  task: 'Task',
};

export const STATUSES: Status[] = ['todo', 'active', 'blocked', 'done', 'dropped'];

export const STATUS_LABEL: Record<Status, string> = {
  todo: 'Not started',
  active: 'In progress',
  blocked: 'Blocked',
  done: 'Done',
  dropped: 'Dropped',
};

export const REPEAT_LABEL: Record<Repeat, string> = {
  daily: 'Every day',
  weekdays: 'Every weekday',
  weekly: 'Every week',
  monthly: 'Every month',
};

/** Higher levels have a lower number. */
export const RANK: Record<Kind, number> = { goal: 0, objective: 1, initiative: 2, task: 3 };

export const KIND_HINT: Record<Kind, string> = {
  goal: 'An outcome you want',
  objective: 'A result that shows progress',
  initiative: 'A project with a start and an end',
  task: 'One action you can tick off',
};

/**
 * What can be created under an item: everything of a lower rank. There is one goal, at the top.
 * An objective can hold smaller objectives and an initiative smaller initiatives, so a big aim
 * (Success in current job) can be split before it turns into projects.
 */
export function childKinds(kind: Kind): Kind[] {
  if (kind === 'task') return [];
  const lower = KINDS.filter((k) => RANK[k] > RANK[kind]);
  return kind === 'goal' ? lower : [kind, ...lower];
}

/** The kinds of item a new item of this kind can be placed under. */
export function parentKinds(kind: Kind): Kind[] {
  return KINDS.filter((k) => childKinds(k).includes(kind));
}

export type BlockType = 'p' | 'h' | 'bullet' | 'number' | 'check';

/** One line of a note. */
export interface NoteBlock {
  id: string;
  type: BlockType;
  text: string;
  /** List nesting, 0 to 3. */
  indent: number;
  checked: boolean;
  /** The pyramid item this line was turned into. */
  itemId: string | null;
}

export interface Note {
  id: string;
  title: string;
  blocks: NoteBlock[];
  createdAt: string;
  updatedAt: string;
  deleted: boolean;
}

export const RATINGS = [1, 2, 3, 4, 5] as const;

export const RATING_LABEL: Record<number, string> = {
  1: 'Struggling',
  2: 'Slipping',
  3: 'Mixed',
  4: 'Going well',
  5: 'Excellent',
};

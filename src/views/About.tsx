import { Icon, KindIcon } from '../components/bits';
import { KINDS, KIND_LABEL, RATINGS, RATING_LABEL, type Kind } from '../lib/types';
import { ViewHead } from '../components/ViewHead';

const LEVELS: Record<Kind, { what: string; example: string }> = {
  goal: {
    what: 'The one outcome you want from life. There is only one goal, at the top, and it is the reason for everything below it.',
    example: 'Happy life',
  },
  objective: {
    what: 'A result that shows the goal is being reached. A big objective can hold smaller ones, so it can be split until each part is clear enough to act on.',
    example: 'Success in current job, and inside it: Get a hub up and running',
  },
  initiative: {
    what: 'A project that moves an objective forward. It has a start and an end, and it is made of tasks. A large initiative can hold smaller ones.',
    example: 'Find alternatives to ARCO',
  },
  task: {
    what: 'One action you can finish in a sitting. Tasks are the only things you tick off. In the pyramid, a task is always there to move something above it forward.',
    example: 'Send the claim file to the account manager',
  },
};

const ROUTINE: { icon: string; title: string; text: string }[] = [
  {
    icon: 'todo',
    title: 'Every day: To do',
    text: 'Start here. One list of everything you have to do: tasks for your goals and chores. What is planned or due today or earlier sits on top, marked in the same colour as the number on To do in the menu; the other dated tasks follow, earliest first. Switch between All, Goals and Chores above the list. What you type at the top becomes a chore; under Goals it becomes a task you give a place in the pyramid. Under each goal task you see the item right above it. Habits are not here.',
  },
  {
    icon: 'habit',
    title: 'Every day: Habits',
    text: 'Tick off today\'s habits with the round check and keep your streaks going. The ring at the top fills as you go, and the row below it shows the last seven days. Each habit has its own seven days: tap an earlier day to record one you forgot. History shows the last months as a calendar, darker the more you kept. Habits that are not due yet wait under Coming up, and paused ones under Paused until you resume them.',
  },
  {
    icon: 'stats',
    title: 'Now and then: Statistics',
    text: 'See how many tasks you finish and how much of it moved your goals rather than chores, which branches of the pyramid are moving and which stand still, how well your habits hold up, and on which days and hours you get the most done. Use it to plan demanding work for the times that suit you.',
  },
  {
    icon: 'notes',
    title: 'For meetings and thinking: Notes',
    text: 'Write freely, with headings, lists, checklists and emoji. Start a line with "- ", "1. " or "[] " to make a list. When a line turns out to matter, use the pyramid button at its end (or "Make item") to turn it into a task, initiative or goal. The line then links to that item.',
  },
  {
    icon: 'pyramid',
    title: 'When plans change: Pyramid and Timeline',
    text: 'Work on the structure in Pyramid. "New item" creates anything and asks where it goes; the + on a row adds below it, offering only the levels that belong there. Drag a row by its grip to move it, and tap a row\'s icon to change its type. Search, Filter and the sort button narrow and order the list, and "Show finished" brings back what is done. Switch from Nested to Pyramid to see each goal as a triangle of its own: the goal at the tip, each level a band split into its items and filled as work gets done, and tasks along the base in the colour of how they stand. Timeline shows everything with dates side by side, so clashes and gaps are visible.',
  },
  {
    icon: 'search',
    title: 'To find anything: Search',
    text: 'Find any goal, objective, initiative or task by name and open it straight away. On a Mac, press ⌘K.',
  },
  {
    icon: 'settings',
    title: 'To make it yours: Settings',
    text: 'Sign in to sync between your devices, and turn on Reminders for a morning list of what is due and an evening nudge about habits left (on iPhone, open TPMos from the Home Screen first). Choose theme, text size and density, pick which views are in the menu and which four sit in the iPhone tab bar, and set how long before a rating asks for a check-in. On iPhone, Settings and this page are in the More menu. Pull down at the top of any page to reload the app.',
  },
];

const KINDS3: { icon: string; title: string; what: string; example: string }[] = [
  {
    icon: 'pyramid',
    title: 'Goal tasks',
    what: 'Tasks that move the pyramid forward. They sit under an initiative, objective or goal, count towards its progress, and show what they serve. They are in To do.',
    example: 'Send the survey summary to the team, under Customer feedback survey',
  },
  {
    icon: 'chore',
    title: 'Chores',
    what: 'Things that just need doing, without a goal behind them. They stay outside the pyramid on purpose, so they never water down its progress. They are in To do, marked with a house.',
    example: 'Fix the dripping tap, renew the passport',
  },
  {
    icon: 'habit',
    title: 'Habits',
    what: 'Things that run in the background. A habit repeats daily, on weekdays, weekly or monthly and is ticked off to build a streak. Something you keep up, like “No phone at dinner”, is a daily habit too. Habits can sit in the pyramid (a long run under Run a half marathon) or on their own, and they live in Habits, not in To do.',
    example: 'Stretch every morning, long run every week',
  },
];

/** One branch from top to bottom: the levels as the app names them. */
const LADDER: { kind: Kind; label?: string }[] = [
  { kind: 'goal' },
  { kind: 'objective' },
  { kind: 'initiative' },
  { kind: 'task' },
];

/** The pyramid drawn with the same stacked bars as the app's mark, widening towards the base. */
function PyramidFigure() {
  return (
    <figure className="pyrfig">
      <div className="pyrfig-grid">
        <div className="pyrfig-side" aria-hidden="true">
          <strong>How?</strong>
          <span className="pyrfig-line pyrfig-down" />
        </div>
        <ol className="pyrfig-bars">
          {LADDER.map((r, i) => (
            <li key={i} style={{ width: `${46 + i * 18}%` }}>
              <KindIcon kind={r.kind} size={17} />
              {r.label ?? KIND_LABEL[r.kind]}
            </li>
          ))}
        </ol>
        <div className="pyrfig-side" aria-hidden="true">
          <strong>Why?</strong>
          <span className="pyrfig-line pyrfig-up" />
        </div>
      </div>
      <figcaption>
        Read down to plan: each level says <em>how</em> the one above it gets done. Read up to check: each level says{' '}
        <em>why</em> the one below it matters. At the top sits the one goal everything serves, like
        Happy life. Finished tasks fill the progress bars all the way to the top.
      </figcaption>
    </figure>
  );
}

export function About() {
  return (
    <div className="view about">
      <ViewHead title="How the pyramid works" />

      <p className="lead">
        TPMos keeps everything you do connected to one goal. Big aims sit at the top and get broken down, level by
        level, until they become things you can do today. Nothing at the bottom is there without a reason, and nothing
        at the top is left without a next step.
      </p>

      <PyramidFigure />

      <section className="section">
        <h2 className="about-h">The four levels</h2>
        <dl className="levels">
          {KINDS.map((k) => (
            <div key={k} className="level">
              <dt>
                <KindIcon kind={k} size={20} />
                {KIND_LABEL[k]}
              </dt>
              <dd>
                {LEVELS[k].what}
                <span className="level-example">For example: {LEVELS[k].example}</span>
              </dd>
            </div>
          ))}
        </dl>
        <p>
          Under each item you can add anything of a lower level, so a branch can be as deep or as shallow as it
          needs: a task can sit straight under an objective. An objective can also hold smaller objectives, and an
          initiative smaller initiatives. To change the level of an item, tap its icon. The Nested list starts
          below the goal; Pyramid shows the goal at the tip.
        </p>
      </section>

      <section className="section">
        <h2 className="about-h">Three kinds of task</h2>
        <p>
          Not everything you do serves a goal, and not everything you do ends. TPMos keeps three kinds of task apart, so
          the pyramid stays honest and nothing gets lost.
        </p>
        <dl className="levels">
          {KINDS3.map((k) => (
            <div key={k.title} className="level">
              <dt>
                <Icon name={k.icon} size={20} />
                {k.title}
              </dt>
              <dd>
                {k.what}
                <span className="level-example">For example: {k.example}</span>
              </dd>
            </div>
          ))}
        </dl>
        <p>
          Open a task and choose its kind under “What kind of task”. Filing a chore under the pyramid turns it into a
          goal task, because chores stay outside. A chore that comes back, like taking out the bins, can repeat and still
          stays a chore in To do. Statistics shows how your effort splits between goals, chores and habits.
        </p>
      </section>

      <section className="section">
        <h2 className="about-h">How to use it</h2>
        <ul className="routine">
          {ROUTINE.map((r) => (
            <li key={r.title}>
              <span className="routine-icon">
                <Icon name={r.icon} size={20} />
              </span>
              <div>
                <h3>{r.title}</h3>
                <p>{r.text}</p>
              </div>
            </li>
          ))}
        </ul>
      </section>

      <section className="section">
        <h2 className="about-h">Status, dates and progress</h2>
        <p>
          Every item can have a status and a start and end date, and none of it is required. Add dates where timing
          matters and leave the rest open.
        </p>
        <p>
          Progress is counted, not estimated: the bar on an item shows how many of the tasks below it are done, unless
          the item has measures (below), which then decide it. Work you mark as dropped leaves the count, so dropping something is an honest way to make progress. A task has
          two dates with different jobs: the day you plan to work on it and the day it is due. When either one is
          today or has passed, the task counts in the number on To do and moves to the top of the list; a due day
          that has passed shows in red.
        </p>
      </section>

      <section className="section">
        <h2 className="about-h">
          <Icon name="ongoing" size={22} /> Ongoing objectives and initiatives
        </h2>
        <p>
          For things that never finish, like “Answer customers within one working day”. Make an objective or initiative
          ongoing in its details: it then has no end and no status. You rate how it is going instead. At task level,
          what keeps going is a habit.
        </p>
        <div className="ratescale" aria-hidden="true">
          {RATINGS.map((r) => (
            <span key={r} className={`rate-${r}`}>
              <i />
              {RATING_LABEL[r]}
            </span>
          ))}
        </div>
        <p>
          They carry the loop mark and the colour of their rating everywhere. A rating fades after a week (you can
          change this in Settings) as a nudge to check in; Habits lets you rate them in one tap.
        </p>
      </section>

      <section className="section">
        <h2 className="about-h">
          <Icon name="gauge" size={22} /> Key results, measures and KPIs
        </h2>
        <p>
          Ticking off tasks shows you are busy; a number shows it is working. Add numbers in an item's details, named
          after the framework that fits its level:
        </p>
        <dl className="levels">
          <div className="level">
            <dt>
              <KindIcon kind="objective" size={20} /> Key results
            </dt>
            <dd>
              On an objective, as in OKRs: two to four numbers that say the objective is reached.
              <span className="level-example">For example: Monthly revenue from 4 to 6 m kr</span>
            </dd>
          </div>
          <div className="level">
            <dt>
              <KindIcon kind="initiative" size={20} /> Measures
            </dt>
            <dd>
              On an initiative: the result the project should produce, not the work it takes.
              <span className="level-example">For example: Suppliers compared from 0 to 5</span>
            </dd>
          </div>
          <div className="level">
            <dt>
              <Icon name="ongoing" size={20} /> KPIs
            </dt>
            <dd>
              On an ongoing item: numbers to keep healthy while it runs, often a limit to stay within.
              <span className="level-example">For example: Reply time at most 8 hours</span>
            </dd>
          </div>
        </dl>
        <p>
          A measure either reaches a target, counted as the share of the way from where it started (up or down, so
          losing weight works too), or stays within a limit (at least or at most), which is kept or not. Record a new
          value with Update; each value goes in the log, and the line beside the measure shows where it is heading.
        </p>
        <p>
          On an objective or initiative with measures, the progress bar follows the measures instead of the tasks, and
          the tasks below it are shown on their own line in its details. Higher up it weighs as much as the tasks below
          it. In the Nested list the gauge shows how many are met, Filter can show only items with measures, and
          Statistics lists all of them, furthest behind first. The goal at the top and tasks have no measures: the goal
          is measured by everything below it, and a task is simply done or not.
        </p>
      </section>
    </div>
  );
}

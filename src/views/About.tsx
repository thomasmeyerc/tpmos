import { Icon, KindIcon } from '../components/bits';
import { KINDS, KIND_LABEL, RATINGS, RATING_LABEL, type Kind } from '../lib/types';
import { ViewHead } from './ViewHead';

const LEVELS: Record<Kind, { what: string; example: string }> = {
  goal: {
    what: 'The outcome you want. The top goal is the reason for everything below it. A goal can also sit inside an area when that part of life has an aim of its own.',
    example: 'Happy life, and below Wealth: Current job',
  },
  area: {
    what: 'A lasting part of life that never finishes. Areas keep the pyramid balanced: you can see at a glance which one gets all the attention and which gets none.',
    example: 'Health, Wealth, Happiness',
  },
  objective: {
    what: 'A result that shows the goal is being reached. It should be clear when it is achieved, and it usually has an end date.',
    example: 'Cut the time spent on monthly reporting in half',
  },
  initiative: {
    what: 'A project that moves an objective forward. It has a start and an end, and it is made of tasks.',
    example: 'Automate the monthly KPI report',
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
    text: 'Tick off today\'s habits, keep your streaks going and rate your standards. Each habit shows its streak, how often you kept it the last 30 days, and the last two weeks as dots. Habits that are not due yet wait under Coming up.',
  },
  {
    icon: 'inbox',
    title: 'Whenever something comes up: Inbox',
    text: 'Capture it in a few words and carry on. Later, decide what it is: "File" gives it a place in the pyramid, or open it and make it a chore or a habit. Chores and habits never sit in the Inbox, so it only holds what is still undecided.',
  },
  {
    icon: 'review',
    title: 'Every week: Review',
    text: 'See what was finished, what slipped, what is blocked and what went quiet. Move slipped tasks, plan next week, and write two lines of reflection. They are kept in the log.',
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
    text: 'Work on the structure in Pyramid. "New item" creates anything and asks where it goes; the + on a row adds below it, offering only the levels that belong there. Drag a row by its grip to move it, and tap a row\'s icon to change its type. Search, Filter and the sort button narrow and order the list, and "Show finished" brings back what is done. Switch from Outline to Map to see the whole pyramid as one picture. Timeline shows everything with dates side by side, so clashes and gaps are visible.',
  },
  {
    icon: 'pin',
    title: 'To concentrate: Focus',
    text: 'Open any item and use the pin at the top to add it to Focus. It becomes a shortcut, and choosing it narrows every view to that branch. Drag the shortcuts to put them in the order you like. Pin Current job and TPMos becomes your work system; choose Everything to see your whole life again.',
  },
  {
    icon: 'search',
    title: 'To find anything: Jump to',
    text: 'Search every item and note by name and open it straight away. On a Mac, press ⌘K.',
  },
  {
    icon: 'settings',
    title: 'To make it yours: Settings',
    text: 'Sign in to sync between your devices, choose theme, text size and density, pick which views are in the menu and which four sit in the iPhone tab bar, and set how long before a rating asks for a check-in. On iPhone, Settings and this page are in the More menu. Pull down at the top of any page to reload the app.',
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
    what: 'Things that run in the background. A habit repeats daily, on weekdays, weekly or monthly and is ticked off to build a streak. A standard, like “No phone at dinner”, never finishes and is rated instead. Habits can sit in the pyramid (Running under Health) or on their own, and they live in Habits, not in To do.',
    example: 'Stretch every morning, long run every week',
  },
];

/** One branch from top to bottom, as it looks in the Pyramid. The top is your one life goal, by name. */
const LADDER: { kind: Kind; label?: string }[] = [
  { kind: 'goal', label: 'Happy life' },
  { kind: 'area' },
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
            <li key={i} style={{ width: `${34 + i * 13}%` }}>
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
        <em>why</em> the one below it matters. At the top sits Happy life, the one goal everything
        serves. Each area below it can hold goals of its own. Finished tasks fill the progress bars all the way to the top.
      </figcaption>
    </figure>
  );
}

export function About() {
  return (
    <div className="view about">
      <ViewHead title="How the pyramid works" focus={false} />

      <p className="lead">
        TPMos keeps everything you do connected to one goal. Big aims sit at the top and get broken down, level by
        level, until they become things you can do today. Nothing at the bottom is there without a reason, and nothing
        at the top is left without a next step.
      </p>

      <PyramidFigure />

      <section className="section">
        <h2 className="about-h">The five levels</h2>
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
          needs: a task can sit straight under a goal. Areas are the one exception, because a part of life can have
          goals of its own, like Current job under Wealth. To change the level of an item, tap its icon.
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
          Progress is counted, not estimated: the bar on an item shows how many of the tasks below it are done. Work
          you mark as dropped leaves the count, so dropping something is an honest way to make progress. A task has
          two dates with different jobs: the day you plan to work on it and the day it is due. When either one is
          today or has passed, the task counts in the number on To do and moves to the top of the list; a due day
          that has passed shows in red.
        </p>
      </section>

      <section className="section">
        <h2 className="about-h">
          <Icon name="ongoing" size={22} /> Ongoing items and standards
        </h2>
        <p>
          For things that never finish, like “Don’t snack on weekdays”. Make an item ongoing in its details: it then
          has no end and no status. You rate how it is going instead. An ongoing task is a standard and is listed in
          Habits; an ongoing objective or area stays in the pyramid.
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
          change this in Settings) as a nudge to check in; Habits and the weekly review let you rate them in one tap.
        </p>
      </section>
    </div>
  );
}

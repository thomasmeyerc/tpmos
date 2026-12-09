// Test data for looking at the screens during development. Run in the browser console or through
// the DevTools tools; it REPLACES the data in that browser profile, so never run it where real data lives.
async () => {
  const pad = (n) => String(n).padStart(2, '0');
  const day = (off) => { const d = new Date(); d.setDate(d.getDate() + off); return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`; };
  const iso = (off) => { const d = new Date(); d.setDate(d.getDate() + off); return d.toISOString(); };
  let n = 0; const items = [];
  const mk = (id, parentId, kind, title, extra = {}) => { items.push({ id, parentId, kind, title, notes: '', status: 'todo', start: null, end: null, planned: null, repeat: null, sort: n++, createdAt: iso(-30), updatedAt: iso(-1), completedAt: null, deleted: false, ...extra }); };
  mk('g1', null, 'goal', 'Happy life', { status: 'active' });
  mk('a1', 'g1', 'objective', 'Health', { status: 'active' });
  mk('a2', 'g1', 'objective', 'Wealth', { status: 'active' });
  mk('a3', 'g1', 'objective', 'Happiness', { status: 'todo' });
  mk('h1', 'a1', 'objective', 'Run a half marathon in May', { status: 'active', start: day(-40), end: day(160), measures: [{ id: 'm-h1', name: 'Longest run', unit: 'km', type: 'target', start: 8, target: 21 }] });
  mk('h1t1', 'h1', 'task', 'Long run, 12 km', { planned: day(0), repeat: 'weekly' });
  mk('h1t2', 'h1', 'task', 'Book physio check', { end: day(-2) });
  mk('w1', 'a2', 'objective', 'Career development', { status: 'active' });
  mk('w1t1', 'w1', 'task', 'Finish the negotiation course', { status: 'dropped' });
  mk('w2', 'a2', 'objective', 'Job search', { status: 'todo' });
  mk('w3', 'a2', 'objective', 'Current job', { status: 'active', start: day(-60), end: day(300) });
  mk('o1', 'w3', 'initiative', 'Raise customer satisfaction to 90%', { status: 'active', start: day(-45), end: day(120), measures: [{ id: 'm-o1', name: 'Customer satisfaction', unit: '%', type: 'target', start: 78, target: 90 }, { id: 'm-o1b', name: 'Survey response rate', unit: '%', type: 'keep', start: 0, target: 30, keep: 'above' }] });
  mk('i1', 'o1', 'initiative', 'Customer feedback survey', { status: 'active', start: day(-45), end: day(20) });
  mk('i1t1', 'i1', 'task', 'Analyse the October survey answers', { status: 'done', completedAt: iso(0) });
  mk('i1t2', 'i1', 'task', 'Send the survey summary to the team', { planned: day(0), status: 'active' });
  mk('i1t3', 'i1', 'task', 'Follow up on the open complaints', { end: day(-3) });
  mk('i1t4', 'i1', 'task', 'Check the response rate for week 49', { planned: day(2) });
  mk('i2', 'o1', 'initiative', 'Roll out the new help centre', { status: 'todo', start: day(15), end: day(110) });
  mk('i2t1', 'i2', 'task', 'Collect the current help articles', { planned: day(5) });
  mk('i2t2', 'i2', 'task', 'Draft the new article structure', {});
  mk('o2', 'w3', 'initiative', 'Make monthly reporting take one hour instead of one day', { status: 'blocked', start: day(-10), end: day(75), measures: [{ id: 'm-o2', name: 'Hours per monthly report', unit: 'hours', type: 'target', start: 8, target: 1 }] });
  mk('i3', 'o2', 'initiative', 'Automate the KPI extract', { status: 'blocked', start: day(-10), end: day(40) });
  mk('i3t1', 'i3', 'task', 'Get read access to the data warehouse', { status: 'blocked', end: day(1) });
  mk('i3t2', 'i3', 'task', 'Weekly status mail to the team', { planned: day(0), repeat: 'weekly' });
  mk('o3', 'w3', 'initiative', 'Onboard the two new colleagues', { status: 'done', completedAt: iso(-6), start: day(-55), end: day(-8) });
  mk('o3t1', 'o3', 'task', 'Walk through the tools', { status: 'done', completedAt: iso(-8) });
  mk('o3t2', 'o3', 'task', 'Hand over the weekly report', { status: 'done', completedAt: iso(-6) });
  mk('x1', null, 'task', 'Renew passport', { planned: day(0) });
  // More habits, and an ongoing initiative rated over the last weeks.
  mk('h2', 'a1', 'objective', 'Lose weight', { status: 'active', measures: [{ id: 'm-h2', name: 'Weight', unit: 'kg', type: 'target', start: 84, target: 78 }] });
  mk('h2o1', 'h2', 'task', "Don't snack on weekdays", { repeat: 'weekdays', planned: day(0) });
  mk('h2o2', 'h2', 'task', 'Walk 8,000 steps a day', { repeat: 'daily', planned: day(2) });
  mk('w3o1', 'w3', 'initiative', 'Answer customers within one working day', { ongoing: true, status: 'active', rating: 5, ratedAt: iso(-1), measures: [{ id: 'm-w3o1', name: 'Average reply time', unit: 'hours', type: 'keep', start: 0, target: 8, keep: 'below' }] });
  mk('a3o1', 'a3', 'task', 'Phone a friend every week', { repeat: 'weekly', planned: day(1) });
  // A few weeks of finished work at varied days and hours, so the statistics have something to show.
  const parents = ['i1', 'i1', 'i1', 'o3', 'i3', 'h1', 'w1'];
  for (let k = 0; k < 70; k++) {
    const back = 1 + ((k * 7) % 75);
    const when = new Date(); when.setDate(when.getDate() - back);
    if ([0, 6].includes(when.getDay()) && k % 5) continue;
    when.setHours([9, 10, 10, 11, 14, 15, 10, 16, 20][k % 9], (k * 13) % 60, 0, 0);
    const made = new Date(when); made.setDate(made.getDate() - (k % 6));
    mk('d' + k, parents[k % parents.length], 'task', 'Finished task ' + (k + 1), { status: 'done', completedAt: when.toISOString(), createdAt: made.toISOString(), end: k % 3 === 0 ? day(-back + (k % 4) - 1) : null });
  }
  const logs = [];
  const history = { w3o1: [3, 4, 4, 5, 5] };
  for (const [itemId, values] of Object.entries(history)) {
    values.forEach((v, k) => {
      const at = iso(-(values.length - k) * 7 + 5);
      logs.push({ id: `r-${itemId}-${k}`, itemId, kind: 'rating', text: String(v), at, updatedAt: at, deleted: false });
    });
  }
  // Values recorded for the measures over the last weeks, oldest first.
  const readings = { 'm-h1': ['h1', [8, 10, 12, 14]], 'm-o1': ['o1', [78, 81, 83, 84]], 'm-o1b': ['o1', [24, 31]], 'm-o2': ['o2', [8]], 'm-h2': ['h2', [84, 83.1, 82.4]], 'm-w3o1': ['w3o1', [6, 9.5, 7, 5]] };
  for (const [m, [itemId, values]] of Object.entries(readings)) {
    values.forEach((v, k) => {
      const at = iso(-(values.length - k) * 7 + 3);
      logs.push({ id: `v-${m}-${k}`, itemId, kind: 'measure', text: JSON.stringify({ m, v }), at, updatedAt: at, deleted: false });
    });
  }
  // Chores outside the pyramid, and habits with a few weeks of ticks.
  mk('c1', null, 'task', 'Fix the dripping kitchen tap', { chore: true, createdAt: iso(-12) });
  mk('c2', null, 'task', 'Clean the gutters', { chore: true, end: day(4) });
  mk('c3', null, 'task', 'Take out the bins', { chore: true, planned: day(0), repeat: 'weekly' });
  mk('hb1', null, 'task', 'Stretch for 10 minutes', { repeat: 'daily', planned: day(0), createdAt: iso(-40) });
  mk('hb2', 'a1', 'task', 'Read 20 pages', { repeat: 'weekdays', planned: day(0), createdAt: iso(-40) });
  mk('hb3', null, 'task', 'Plan the week', { repeat: 'weekly', planned: day(3), createdAt: iso(-40) });
  mk('hb4', null, 'task', 'Meditate', { repeat: 'daily', planned: day(-20), status: 'dropped', createdAt: iso(-60) });
  const ticks = { hb1: [1, 2, 3, 4, 5, 7, 8, 9, 11, 12, 13, 14, 16, 18, 19, 20, 22, 25], hb2: [1, 2, 3, 6, 7, 8, 9, 10, 14, 15, 16, 17], hb3: [4, 11, 18, 32], h1t1: [3, 10, 24] };
  for (const [itemId, backs] of Object.entries(ticks)) for (const back of backs) {
    const at = iso(-back);
    logs.push({ id: `t-${itemId}-${back}`, itemId, kind: 'done', text: 'Done', at, updatedAt: at, deleted: false });
  }
  const b = (type, text, extra = {}) => ({ id: Math.random().toString(36).slice(2), type, text, indent: 0, checked: false, itemId: null, ...extra });
  const notes = [
    { id: 'n1', title: 'Weekly sync with the customer team', createdAt: iso(-1), updatedAt: iso(0), deleted: false, blocks: [
      b('h', 'Agreed'),
      b('bullet', 'The survey goes out to all customers this month ✅'),
      b('bullet', 'First results are expected next week'),
      b('h', 'Next steps'),
      b('check', 'Send the survey summary to the team', { itemId: 'i1t2' }),
      b('check', 'Ask for the 2027 budget'),
      b('check', 'Book a review of the help centre in January', { checked: true }),
      b('p', 'Idea 💡 share the survey approach with the sales team'),
    ] },
    { id: 'n2', title: 'Ideas for the year', createdAt: iso(-12), updatedAt: iso(-6), deleted: false, blocks: [
      b('number', 'Run a half marathon in May 🏃'),
      b('number', 'Learn to cook five new dishes'),
      b('number', 'Take a week off without the laptop'),
    ] },
  ];
  const db = await new Promise((res, rej) => { const r = indexedDB.open('workos'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  const tx = db.transaction(['items', 'logs', 'notes'], 'readwrite');
  tx.objectStore('items').clear(); tx.objectStore('logs').clear(); tx.objectStore('notes').clear();
  for (const i of items) tx.objectStore('items').put(i);
  for (const l of logs) tx.objectStore('logs').put(l);
  for (const n of notes) tx.objectStore('notes').put(n);
  await new Promise((res, rej) => { tx.oncomplete = res; tx.onerror = () => rej(tx.error); });
  localStorage.setItem('workos.ui', JSON.stringify({ view: 'pyramid', noteId: 'n1' }));
  location.reload();
  return items.length;
}

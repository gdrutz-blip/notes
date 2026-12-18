// Fake items for trying the app before real data goes in.
// Every sample record is marked sample:true so "Remove sample items" finds them.
import * as store from './store.js';
import * as M from './model.js';
import { uid, todayStr, addDays } from './util.js';

export async function addSamples() {
  const t = todayStr();
  const recs = [];
  let order = -100;
  const item = (page, sectionId, title, extra = {}) => {
    const r = { id: uid('i'), type: 'item', page, sectionId, title, note: '', steps: [], followUps: [], done: false, order: order++, sample: true, ...extra };
    recs.push(r);
    return r;
  };
  const step = (text, level = 0, extra = {}) => ({ ...M.newStep(text, level), ...extra });
  item('personal', null, 'Sample: unsorted thought to file later');
  item('personal', 'd-personal-phone', 'Sample Plumber about the leak');
  item('personal', 'd-personal-errands', 'Sample: return library books', { due: t });
  item('personal', 'd-personal-errands', 'Sample: pick up dry cleaning');
  item('personal', 'd-personal-waiting', 'Sample: refund from the store', { followUps: ['w sample check the bank statement'] });
  item('personal', 'd-personal-shopping', 'Sample Costco', { steps: [step('paper towels'), step('coffee')] });
  item('personal', 'd-personal-someday', 'Sample: a novel someone recommended');
  item('personal', 'd-personal-computer', 'Sample: plan the weekend trip', {
    note: 'Ideas in https://example.com/trip-ideas\n- book by Friday\n- check the weather',
    steps: [step('Pick a place'), step('Compare two hotels', 1), step('Ask about pets', 1, { waitingOn: 'Sample Sam', waitingDate: t }), step('Book it')],
  });
  item('personal', 'd-personal-deb', 'Sample: talk about the summer schedule', { starred: true, starredAt: Date.now() });
  item('personal', 'd-personal-computer', 'Sample: renew the car insurance', { showOn: addDays(t, 3) });
  item('personal', 'd-personal-errands', 'Sample: bought stamps', { done: true, doneAt: Date.now() - 3600e3 });
  item('teaching', null, 'Sample: photocopy the field trip form');
  item('teaching', 'd-teaching-computer', 'Sample: update the class website', { due: addDays(t, 2) });
  item('teaching', 'd-teaching-waiting', 'Sample: library booking confirmation');
  item('teaching', 'd-teaching-someday', 'Sample: whiteboard markers for the next order');
  item('teaching', 'd-teaching-deedra', 'Sample: plan the joint gym activity');
  item('teaching', 'd-teaching-computer', 'Sample: build the next unit outline', {
    note: 'Use the planning template.',
    steps: [step('Gather resources'), step('Draft lessons 1 to 3'), step('Lesson 1', 1, { done: true }), step('Lesson 2', 1), step('Make the quiz')],
  });
  item('teaching', 'd-teaching-phone', 'Sample: call the bus company', { showOn: addDays(t, 7) });
  recs.push({ id: uid('n'), type: 'note', page: 'reference', sectionId: null, title: 'Sample: License Plates', body: '- ABC 123 (van)\n- XYZ 789 (car)', tags: ['car'], images: [], order: order++, sample: true });
  recs.push({ id: uid('n'), type: 'note', page: 'reference', sectionId: null, title: 'Sample: Packing list', body: '[] Sunscreen\n[x] Chargers\n[] Snacks\nMore ideas: www.example.com/packing', tags: ['trips'], images: [], order: order++, sample: true });
  recs.push({ id: uid('c'), type: 'contact', name: 'Sample Plumber', phone: '905 555 0100', email: '', note: 'plumber, did the basement (fake)', sample: true });
  await store.save(recs, 'Add sample items');
  return recs.length;
}

export async function removeSamples() {
  const list = store.all().filter((r) => r.sample);
  if (!list.length) return 0;
  await store.remove(list, 'Remove sample items');
  return list.length;
}

export function hasSamples() {
  return store.all().some((r) => r.sample);
}

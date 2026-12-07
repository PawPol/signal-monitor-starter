import assert from 'node:assert/strict';
import test from 'node:test';
import {initialState, studentCandidates} from '../src/track.mjs';
import {activityMessage, applyStudent, studentView} from '../src/student-feature.mjs';
import * as firstChoice from '../src/features/first-choice.mjs';
import * as earlyAlert from '../src/features/early-alert.mjs';
import * as quietShift from '../src/features/quiet-shift.mjs';

const keys = ['first-choice', 'early-alert', 'quiet-shift'];
const modules = [firstChoice, earlyAlert, quietShift];
const card = (state, id) => studentView(state).cards.find(card => card.id === id);

test('each workshop feature draws its shortlist from real eligible options', () => {
  // Students change eligibleOptions in their own card, so check the wiring, not one filter.
  const state = initialState();
  const all = studentCandidates(state);
  const cards = studentView(state).cards;
  assert.deepEqual(cards.map(card => card.id), keys);
  cards.forEach((card, index) => {
    assert.ok(card.options.length >= 1, card.id + ' needs at least one eligible choice.');
    assert.deepEqual(card.options.map(option => option.id), modules[index].eligibleOptions(all).map(option => option.id));
    assert.ok(card.options.every(option => all.some(candidate => candidate.id === option.id)));
  });
  assert.equal(state.student, undefined, 'Reading an account must not create a student record.');
});

test('a workshop suggestion is issued only for the requested feature and account', () => {
  const a = initialState();
  const b = initialState();
  applyStudent(a, 'student.suggest', {feature: keys[1]});
  const first = card(a, keys[1]).offer;
  assert.ok(first);
  assert.ok(card(a, keys[1]).options.some(option => option.id === first.id));
  assert.equal(card(a, keys[0]).offer, null);
  assert.equal(card(b, keys[1]).offer, null);
  assert.deepEqual(card(JSON.parse(JSON.stringify(a)), keys[1]).offer, first);
  applyStudent(a, 'student.suggest', {feature: keys[2]});
  assert.notEqual(card(a, keys[2]).offer.decisionId, first.decisionId);
  assert.equal(card(a, keys[1]).count, 0);
  const named = activityMessage(firstChoice, 'suggest');
  assert.deepEqual(applyStudent(b, 'student.suggest', {feature: keys[0]}), named ? {activity: named} : {},
    'A suggestion logs only a message its card names.');
  assert.equal(activityMessage({activity: {save: 'Saved.', rate: 'Rated.'}}, 'suggest'), undefined);
  assert.equal(activityMessage({activity: {suggest: ' Asked for a suggestion. '}}, 'suggest'), 'Asked for a suggestion.');
  assert.equal(activityMessage({activity: {save: 'Saved a choice.'}}, 'clear'), 'Saved a choice.');
  assert.equal(activityMessage({activity: {save: 'Saved a choice.', clear: ''}}, 'clear'), 'Saved a choice.');
  assert.match(activityMessage({}, 'rate'), /^Rated a suggestion/);
  assert.equal(activityMessage({activity: {suggest: 42}}, 'suggest'), undefined);
});

test('invalid actions cannot manufacture a workshop rating or preference', () => {
  const state = initialState();
  assert.throws(() => applyStudent(state, 'student.save', {choice:'missing-option'}), /available/);
  assert.throws(() => applyStudent(state, 'student.suggest', {feature:'__proto__'}), /feature/);
  assert.throws(() => applyStudent(state, 'student.rate', {decisionId:'made-up',reward:1}), /displayed/);
  applyStudent(state, 'student.suggest', {feature:keys[1]});
  const decisionId = card(state, keys[1]).offer.decisionId;
  assert.throws(() => applyStudent(state, 'student.rate', {feature:keys[2],decisionId,reward:1}), /displayed/);
  assert.throws(() => applyStudent(state, 'student.rate', {feature:keys[1],decisionId,reward:0}), /positive/);
  assert.equal(card(state, keys[1]).count, 0);
});

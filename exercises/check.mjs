// Run after building your feature. A fresh starter should report an open checkpoint.
import assert from 'node:assert/strict';
import {initialState, studentCandidates} from '../src/track.mjs';
import {applyStudent, studentView} from '../src/student-feature.mjs';

const original = {
  "first-choice": [
    "My alert suggestion",
    "Which alert setting would you like to start with?"
  ],
  "early-alert": [
    "My early warning",
    "Which early-warning setting would you like to try?"
  ],
  "quiet-shift": [
    "My quiet shift",
    "Which quieter alert setting would you like to try?"
  ]
};
const day = Number(process.argv[2]);
const feature = process.argv[3];
if (![1, 2, 3].includes(day) || !Object.hasOwn(original, feature)) {
  console.error('Usage: node exercises/check.mjs <1|2|3> <' + Object.keys(original).join('|') + '>');
  process.exit(2);
}
const owner = await import('../src/features/' + feature + '.mjs');
const card = state => studentView(state).cards.find(card => card.id === feature);
const act = (state, action, input = {}) => applyStudent(state, 'student.' + action, {...input, feature});

function checkMonday() {
  const {title, question} = card(initialState());
  assert.ok(title.trim() && question.trim(), 'Write a usable title and question.');
  assert.ok(title !== original[feature][0] || question !== original[feature][1],
    'Give your feature a visible title or question for a specific user.');
}

function checkTuesday() {
  let user = initialState();
  const peer = initialState();
  const options = card(user).options;
  assert.ok(options.length >= 1, 'Your card needs at least one eligible choice to save.');
  for (const option of options.slice(0, 2)) {
    const change = act(user, 'save', {choice: option.id});
    assert.ok(change.activity && !change.activity.includes(option.label), 'Log a generic shared action.');
    user = JSON.parse(JSON.stringify(user)); // saved state reopened
    assert.equal(card(user).choice, option.id, 'Reload should remember the choice.');
    assert.equal(card(peer).choice, '', 'Another account keeps its own choice.');
    assert.ok(studentView(user).cards.filter(c => c.id !== feature).every(c => c.choice === ''),
      'Each teammate owns an independent card.');
  }
  act(user, 'save', {choice: ''});
  assert.equal(card(user).choice, '', 'Clearing a choice should persist.');
  const asker = initialState();
  const asked = act(asker, 'suggest');
  const offered = card(asker).offer;
  assert.ok(!asked.activity || !asked.activity.includes(offered.label), 'Keep the suggestion message generic.');
}

function checkWednesday() {
  const positive = initialState();
  const negative = initialState();
  act(positive, 'suggest'); act(negative, 'suggest');
  const shown = card(positive).offer;
  assert.equal(card(negative).offer.id, shown.id, 'Start both users from the same offered option.');
  const rated = act(positive, 'rate', {decisionId: shown.decisionId, reward: 1});
  assert.ok(rated.activity && !rated.activity.includes(shown.label), 'Log a generic rating action.');
  act(negative, 'rate', {decisionId: card(negative).offer.decisionId, reward: -1});
  act(positive, 'rate', {decisionId: shown.decisionId, reward: 1});
  assert.equal(card(positive).count, 1, 'Retrying one rating should count once.');
  const repeat = {choice: '', observations: {}, offer: null, nextDecision: 1};
  for (const decisionId of [feature + '-first', feature + '-second']) {
    repeat.offer = {decisionId, label: shown.label, arm: positive.student.cards[feature].offer.arm};
    owner.recordVote(repeat, repeat.offer, 1);
  }
  assert.equal(Object.keys(repeat.observations).length, 2,
    'Store each rating under its displayed decision ID, even when the same option is shown again.');
  function learnedFor(state) {
    const eligible = owner.eligibleOptions(studentCandidates(state));
    const scores = owner.scoreChoices(eligible, state.student.cards[feature]);
    return scores.find(option => option.id === shown.id).learned;
  }
  assert.ok(learnedFor(positive) > learnedFor(negative),
    'The same eligible option should earn a larger learned adjustment after a positive rating.');
  act(positive, 'rate', {decisionId: shown.decisionId, reward: -1});
  assert.equal(card(positive).count, 1, 'Correcting a vote should preserve the trial count.');
  assert.equal(learnedFor(positive), learnedFor(negative), 'Correcting the vote should replace its effect.');
  assert.ok(studentView(positive).cards.filter(c => c.id !== feature).every(c => c.count === 0),
    'Ratings belong to this feature.');
}

try {
  for (const [i, check] of [checkMonday, checkTuesday, checkWednesday].slice(0, day).entries()) {
    check();
    console.log('PASS day ' + (i + 1) + ' · ' + feature);
  }
  console.log('Add the checks you ran and your partner’s observation to your Build Log.');
} catch (error) {
  console.error('Checkpoint open · ' + feature + ': ' + error.message);
  process.exitCode = 1;
}

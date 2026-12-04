import assert from 'node:assert/strict';
import test from 'node:test';
import {rank, observe, EXPLORATION, MAX_OBSERVATIONS} from '../src/bandit.mjs';

const A = {id: 'a', features: [1, 0]};
const B = {id: 'b', features: [0, 1]};
const near = (x, y) => assert.ok(Math.abs(x - y) < 1e-9, `${x} ≠ ${y}`);

test('equal starting scores retain order; no ratings are created by ranking', () => {
  const observations = {};
  const result = rank([B, A], observations);
  assert.deepEqual(result.map(a => a.id), ['b', 'a']);
  near(result[0].score, EXPLORATION);
  assert.deepEqual(observations, {});
});

test('binary ratings change the choice and reduce uncertainty for the observed direction', () => {
  for (const [reward, winner] of [[1, 'a'], [-1, 'b']]) {
    const history = {};
    observe(history, 'shown', A, reward);
    const result = rank([A, B], history);
    assert.equal(result[0].id, winner);
    const a = result.find(arm => arm.id === 'a');
    near(a.learned, reward / 2);
    near(a.exploration, EXPLORATION / Math.sqrt(2));
    near(result.find(arm => arm.id === 'b').exploration, EXPLORATION);
  }
});

test('an observed nonzero prior is frozen and only residual usefulness is fitted', () => {
  const history = {};
  const shown = {...A, prior: 0.4, features: [...A.features]};
  observe(history, 'd1', shown, 1);
  shown.features[0] = -1;
  const updated = rank([{...A, prior: 0.8}], history)[0];
  near(updated.learned, 0.3);
  near(updated.score, 0.8 + 0.3 + EXPLORATION / Math.sqrt(2));
});

test('shared/context features transfer feedback to a different eligible option', () => {
  const history = {};
  observe(history, 'd', {id: 'past', features: [1, 1]}, 1);
  const [next] = rank([{id: 'new', features: [1, 0]}], history);
  near(next.learned, 1 / 3);
  near(next.exploration, EXPLORATION * Math.sqrt(2 / 3));
  assert.equal(rank([{id:'new',features:[0,0]}], history)[0].score, 0);
});

test('replaying a vote counts once, replacing the vote reverses its effect', () => {
  const history = {};
  observe(history, 'd', A, -1);
  observe(history, 'd', A, -1);
  observe(history, 'd', A, 1);
  assert.equal(Object.keys(history).length, 1);
  near(rank([A], history)[0].learned, 0.5);
  assert.throws(() => observe(history, 'd', B, 1), /original/);
  assert.throws(() => observe(history, 'd', {...A, prior: 0.35}, 1), /original/);
});

test('rank and vote reject malformed input without adding a vote', () => {
  const history = {};
  for (const reward of [0, 2, NaN, true, '1']) assert.throws(() => observe(history, 'd', A, reward));
  for (const key of ['', '__proto__', 'constructor']) assert.throws(() => observe(history, key, A, 1));
  assert.throws(() => rank([A, {...A, id:'bad', features:[NaN]}]));
  assert.throws(() => rank([A, A]));
  assert.throws(() => rank([A, {id:'bad',features:[1]}]));
  assert.throws(() => rank([{...A, prior: Infinity}]));
  assert.throws(() => rank([A], {d: 1}), /observe/);
  assert.deepEqual(history, {});
});

test('the memory window evicts the oldest distinct decision across persistence', () => {
  let history = {};
  for (let i = 0; i < MAX_OBSERVATIONS; i++) observe(history, String(1000-i), A, 1);
  history = JSON.parse(JSON.stringify(history));
  observe(history, 'new', B, -1);
  assert.equal(Object.keys(history).length, MAX_OBSERVATIONS);
  assert.equal(history['1000'], undefined);
  assert.equal(history.new.reward, -1);
});

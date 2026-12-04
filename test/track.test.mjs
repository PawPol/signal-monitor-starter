import test from 'node:test';
import assert from 'node:assert/strict';
import { generate, detect, evaluate, studies, summarize, LENGTH } from '../src/signals.mjs';
import { apply, initialState, studentCandidates, view } from '../src/track.mjs';

const brief = (overrides = {}) => ({
  question: 'When does the slope turn?',
  metric: 'slope',
  direction: 'either',
  goal: 'early',
  width: 12,
  threshold: 0.15,
  ...overrides,
});

test('three frequencies schedule exactly five continuous slope changes', () => {
  const { values, model, marks } = generate('trend');
  assert.equal(values.length, 330);
  assert.equal(model.length, 330);
  assert.deepEqual(
    marks.map((m) => m.at),
    [22, 109, 177, 210, 283],
  );
  for (const m of marks) {
    const after = model[m.at + 1] - model[m.at],
      before = model[m.at] - model[m.at - 1];
    assert.ok(after * before < 0);
    assert.ok(Math.abs(after - (m.direction > 0 ? 0.12 : -0.1)) < 1e-10);
  }
  assert.deepEqual(generate('trend', 7), generate('trend', 7));
  assert.notDeepEqual(generate('trend', 7).values, values);
  assert.deepEqual(generate('trend', 7).marks, marks);
});

test('time-varying AR coefficient stays strictly bounded and changes at two known samples', () => {
  const a = generate('ar');
  assert.ok(a.model.every((rho) => Math.abs(rho) <= 0.881));
  assert.notEqual(a.model[6], a.model[7]);
  assert.ok(a.model[109] > 0 && a.model[110] < 0);
  assert.deepEqual(a.marks, [
    { at: 110, direction: -1 },
    { at: 220, direction: 1 },
  ]);
  assert.equal(a.values.length, 330);
  assert.deepEqual(generate('ar', 8).marks, a.marks);
});

for (const kind of ['trend', 'ar']) {
  test(
    kind +
      ' alarms reproduce the labeled example and never use observations after the reported alert',
    () => {
      const { values, marks } = generate(kind),
        config = studies[kind];
      const alarms = detect(values, config),
        score = evaluate(alarms, marks, config.tolerance);
      assert.equal(score.matches.length, kind === 'trend' ? 5 : 2);
      assert.deepEqual([score.missed, score.falseAlarms], [0, 0]);
      if (kind === 'ar')
        assert.deepEqual(score.matches[0], { truth: 110, estimated: 111, issued: 126 });
      for (const length of [0, 30, 85, 125, 127, 215, 275]) {
        assert.deepEqual(
          detect(values.slice(0, length), config),
          alarms.filter((a) => a.issued < length),
        );
      }
      assert.deepEqual(
        detect(
          values.map(() => 0),
          config,
        ),
        [],
      );
      const offset = evaluate(
        alarms,
        marks.map((m) => ({ ...m, at: m.at + 19 })),
        config.tolerance,
      );
      assert.ok(offset.falseAlarms > 0 && offset.missed > 0);
    },
  );
}
test('an emitted alarm cannot receive credit for a truth change that has not happened yet', () => {
  const r = evaluate([{ at: 5, issued: 6, direction: 1 }], [{ at: 7, direction: 1 }], 3);
  assert.equal(r.falseAlarms, 1);
  assert.equal(r.missed, 1);
});
test('research target filters independent marks and alternate measurands keep truth hidden', () => {
  const s = initialState();
  assert.equal(view(s).reference, null);
  apply(s, 'brief', brief({ direction: 'up' }));
  apply(s, 'reference', { show: true });
  const up = view(s);
  assert.equal(up.reference.references, 2);
  assert.ok(up.alarms.every((a) => a.direction === 1));
  apply(s, 'brief', brief({ metric: 'spread' }));
  assert.equal(view(s).canScore, false);
  assert.throws(() => apply(s, 'reference', { show: true }), /no independent/);
});
test('sensor series retains ordered readings, private question and unit across a serialization roundtrip', () => {
  const s = initialState();
  apply(s, 'select', { kind: 'custom' });
  const settings = brief({
    name: 'Queue wait',
    unit: 'minutes',
    question: 'When do wait times rise?',
    metric: 'level',
    direction: 'up',
    width: 2,
    threshold: 3,
  });
  const log = apply(s, 'brief', settings);
  assert.ok(!log.activity.includes('Queue'));
  const seq = [4, 4, 4, 8, 8, 8, 4, 4, 4];
  apply(s, 'record', {
    kind: 'custom',
    points: seq.map((value, i) => ({ value, at: 1700000000000 + 1000 * i })),
  });
  assert.throws(
    () => apply(s, 'record', { kind: 'custom', points: [{ at: 1, value: 5 }] }),
    /time order/,
  );
  assert.throws(
    () => apply(s, 'record', { kind: 'runtime', points: [{ at: 1, value: 5 }] }),
    /active signal/,
  );
  assert.throws(() => apply(s, 'brief', { ...settings, unit: 'seconds' }), /unit/);
  const copy = JSON.parse(JSON.stringify(s));
  assert.deepEqual(view(s), view(copy));
  const v = view(copy);
  assert.equal(v.stats.n, 9);
  assert.equal(v.question, settings.question);
  assert.deepEqual(
    v.alarms.map((a) => a.direction),
    [1],
  );
  assert.equal(v.reference, null);
  assert.deepEqual(summarize([1, 3]), { n: 2, mean: 2, sd: 1, min: 1, max: 3 });
  assert.deepEqual(view(initialState()).timestamps, []);
});
test('invalid batches are atomic and unlabeled measurements cannot be scored', () => {
  const s = initialState();
  apply(s, 'select', { kind: 'runtime' });
  assert.throws(() =>
    apply(s, 'record', {
      kind: 'runtime',
      points: [
        { at: 10, value: 1 },
        { at: 12, value: NaN },
      ],
    }),
  );
  assert.deepEqual(view(s).values, []);
  apply(s, 'record', { kind: 'runtime', points: [{ at: 1234, value: 0.23 }] });
  assert.deepEqual(view(s).timestamps, [1234]);
  assert.equal(view(s).canScore, false);
  assert.throws(() => apply(s, 'resetSeries', { kind: 'runtime' }));
  apply(s, 'resetSeries', { kind: 'runtime', confirm: true });
  assert.deepEqual(view(s).timestamps, []);
});
test('two matched researchers get different next settings after opposite feedback on the same offer', () => {
  const states = [initialState(), initialState()];
  const next = states.map((s, i) => {
    apply(s, 'brief', brief());
    apply(s, 'suggest');
    const offer = view(s).suggestion;
    assert.equal(offer.profile, 'Quick');
    assert.throws(() => apply(s, 'rate', { id: 'unissued', reward: 1 }));
    apply(s, 'rate', { id: offer.id, reward: i ? -1 : 1 });
    apply(s, 'rate', { id: offer.id, reward: i ? -1 : 1 });
    assert.equal(view(s).ratings, 1);
    assert.deepEqual(view(s).alarms, view(initialState()).alarms);
    apply(s, 'suggest');
    return view(s).suggestion.profile;
  });
  assert.deepEqual(next, ['Quick', 'Balanced']);
  assert.equal(view(initialState()).ratings, 0);
});
test('rating corrections replace a vote, applying an issued setting is independently explicit', () => {
  const s = initialState();
  apply(s, 'brief', brief());
  const before = view(s);
  apply(s, 'suggest');
  const offer = view(s).suggestion;
  apply(s, 'rate', { id: offer.id, reward: 1 });
  apply(s, 'rate', { id: offer.id, reward: -1 });
  assert.equal(view(s).ratings, 1);
  assert.equal(view(s).suggestion.rating, -1);
  assert.equal(view(s).width, before.width);
  apply(s, 'use', { id: offer.id });
  const applied = view(s);
  assert.equal(applied.width, offer.width);
  assert.ok(applied.suggestion.applied);
  apply(s, 'use', { id: offer.id });
  assert.equal(view(s).width, offer.width);
  assert.deepEqual(
    studentCandidates(s).map((c) => c.id),
    ['balanced', 'quick', 'steady'],
  );
});
test('suggested and saved thresholds stay within the monitoring brief limits', () => {
  for (const [goal, profile, limit, oldThreshold] of [
    ['early', 'Quick', 0.000001, 0.0000008],
    ['quiet', 'Steady', 1e9, 1.25e9],
  ]) {
    const s = initialState();
    apply(s, 'brief', brief({ goal, threshold: limit }));
    apply(s, 'suggest');
    const offer = view(s).suggestion;
    assert.equal(offer.profile, profile);
    assert.equal(offer.threshold, limit);

    // A previous version could persist an out-of-range suggestion or setting.
    s.offers[offer.id].threshold = oldThreshold;
    assert.equal(view(s).suggestion.threshold, limit);
    apply(s, 'use', { id: offer.id });
    assert.equal(s.studies.trend.threshold, limit);
    s.studies.trend.threshold = oldThreshold;
    const threshold = view(s).threshold;
    assert.equal(threshold, limit);
    apply(s, 'brief', brief({ goal, threshold }));
  }
});
test('paced simulation exposes only arrived samples, reopens consistently and resumes without a background process', () => {
  const s = initialState();
  apply(s, 'select', { kind: 'ar' });
  apply(s, 'playback', { mode: 'restart', seed: 123 });
  let v = view(s);
  assert.ok(v.playing && v.stats.n <= 2);
  s.studies.ar.play.since -= 5000;
  apply(s, 'playback', { mode: 'pause' });
  v = view(s);
  assert.ok(!v.playing && v.stats.n >= 51 && v.stats.n < 60);
  const n = v.stats.n;
  apply(s, 'playback', { mode: 'resume' });
  assert.ok(view(s).stats.n >= n);
  assert.deepEqual(view(JSON.parse(JSON.stringify(s))).values, view(s).values);
  apply(s, 'playback', { mode: 'full' });
  assert.equal(view(s).stats.n, LENGTH);
});

test('a gap in real-time sampling cannot manufacture an alert from measurements on opposite sides of the pause', () => {
  const s = initialState();
  apply(s, 'select', { kind: 'runtime' });
  apply(s, 'brief', brief({ metric: 'level', width: 2, threshold: 3 }));
  const points = [
    { at: 1000, value: 4 },
    { at: 2500, value: 4 },
    { at: 4000, value: 4 },
    { at: 14000, value: 12 },
    { at: 15500, value: 12 },
    { at: 17000, value: 12 },
  ];
  assert.equal(apply(s, 'record', { kind: 'runtime', points: points.slice(0, 1) }).activity,
    'Started a browser measurement');
  assert.equal(apply(s, 'record', { kind: 'runtime', points: points.slice(1) }), undefined,
    'Live timing samples must not flood the shared room activity.');
  assert.equal(view(s).alarms.length, 0);
});

test('the paste field rejects missing readings and preserves measured zero, including at the Unix epoch', async () => {
  const { parseReadings } = await import('../public/readings.mjs');
  for (const input of ['1,,3', '1, ,3', '1,2,3,', ',1,2', '1970-01-01T00:00:00Z,']) {
    assert.throws(() => parseReadings(input), /empty reading|number for each reading/);
  }
  assert.deepEqual(
    parseReadings('0, -1, 0.0 2\n0', 0).map((p) => p.value),
    [0, -1, 0, 2, 0],
  );
  const zero = parseReadings('1970-01-01T00:00:00Z,0');
  const following = parseReadings('1', zero[0].at, 999999);
  assert.deepEqual(zero, [{ at: 0, value: 0 }]);
  assert.deepEqual(following, [{ at: 1000, value: 1 }]);
  const state = initialState();
  apply(state, 'select', { kind: 'custom' });
  apply(state, 'record', { kind: 'custom', points: [...zero, ...following] });
  assert.deepEqual(view(state).timestamps, [0, 1000]);
  assert.deepEqual(view(state).values, [0, 1]);
  assert.throws(() => apply(state, 'record', { kind: 'custom', points: zero }), /time order/);
});

test('timestamped readings reject impossible calendar dates and preserve offsets', async () => {
  const { parseReadings } = await import('../public/readings.mjs');
  assert.throws(() => parseReadings('2026-02-30T10:00:00Z,7'), /Check the timestamp/);
  assert.deepEqual(parseReadings('2024-02-29T10:00:00-05:00,7'), [
    { at: Date.parse('2024-02-29T15:00:00Z'), value: 7 },
  ]);
});

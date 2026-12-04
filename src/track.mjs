import { randomUUID } from 'node:crypto';
import { rank, observe } from './bandit.mjs';
import { studies, generate, detect, evaluate, summarize, LENGTH } from './signals.mjs';

export const trackId = 'signals';
export const LIMIT = 600;
const profiles = ['Balanced', 'Quick', 'Steady'];
const gains = { Balanced: [1, 1], Quick: [0.75, 0.8], Steady: [1.35, 1.25] };
const questions = {
  trend: 'When does the signal switch from rising to falling, or back?',
  ar: 'When does the relationship between successive readings change?',
  custom: 'When does the average measurement change?',
  runtime: 'When does the time for the same calculation change?',
};
const metrics = ['slope', 'memory', 'level', 'spread'];
const directions = ['either', 'up', 'down'];
const goals = ['balanced', 'early', 'quiet'];
const minimumThreshold = 0.000001;
const maximumThreshold = 1e9;

function requireOption(value, options, label) {
  if (!options.includes(value)) throw new Error('Choose a valid ' + label + '.');
  return value;
}
function text(value, max, label) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > max)
    throw new Error('Enter a ' + label + ' (1–' + max + ' characters).');
  return value.trim();
}
function number(value, min, max, label, integer = false) {
  if (
    typeof value !== 'number' ||
    !Number.isFinite(value) ||
    value < min ||
    value > max ||
    (integer && !Number.isInteger(value))
  )
    throw new Error('Enter a valid ' + label + ' between ' + min + ' and ' + max + '.');
  return value;
}
const simulated = (kind) => kind === 'trend' || kind === 'ar';

function buildStudy(kind) {
  const base = studies[kind];
  return {
    name: base.name,
    unit: base.unit,
    seed: base.seed ?? null,
    metric: base.metric,
    direction: 'either',
    question: questions[kind],
    goal: 'balanced',
    width: base.width,
    threshold: base.threshold,
    baseWidth: base.width,
    baseThreshold: base.threshold,
    points: [],
    offer: null,
    showReference: false,
    play: { count: LENGTH, since: null },
  };
}
export function initialState() {
  return {
    active: 'trend',
    studies: Object.fromEntries(Object.keys(studies).map((k) => [k, buildStudy(k)])),
    offers: {},
    observations: {},
  };
}
function count(study, now = Date.now()) {
  const { since, count: n } = study.play;
  return since === null ? n : Math.min(LENGTH, n + Math.floor(Math.max(0, now - since) / 100));
}
function trace(kind, s) {
  if (!simulated(kind))
    return { values: s.points.map((p) => p.value), marks: [], count: s.points.length };
  const generated = generate(kind, s.seed),
    n = count(s);
  return {
    values: generated.values.slice(0, n),
    marks: generated.marks.filter((m) => m.at < n),
    count: n,
  };
}
function recommendationOptions(kind, s, values) {
  const stats = summarize(values.slice(-24));
  const roughness = stats.n > 1 ? Math.min(1, stats.sd / (Math.abs(stats.mean) + stats.sd + 1)) : 0;
  return profiles.map((id, i) => {
    const features = Array(18).fill(0);
    const block = [
      1,
      s.goal === 'early' ? 1 : 0,
      s.goal === 'quiet' ? 1 : 0,
      roughness,
      simulated(kind) ? 1 : 0,
      s.metric === 'slope' || s.metric === 'memory' ? 1 : 0,
    ];
    block.forEach((v, j) => {
      features[6 * i + j] = v;
    });
    let prior = 0.12;
    if (
      (s.goal === 'balanced' && id === 'Balanced') ||
      (s.goal === 'early' && id === 'Quick') ||
      (s.goal === 'quiet' && id === 'Steady')
    )
      prior = 0.42;
    return { id, features, prior };
  });
}
function clampWidth(n) {
  return Math.max(2, Math.min(40, Math.round(n)));
}
function clampThreshold(n) {
  return Math.max(minimumThreshold, Math.min(maximumThreshold, n));
}
function relevantMarks(s, marks) {
  return marks.filter(
    (m) => s.direction === 'either' || (s.direction === 'up' ? m.direction > 0 : m.direction < 0),
  );
}
// A paused browser cannot measure the missing period. Never fit two adjacent
// windows across a gap longer than three expected 1.5-second measurements.
function detectTimingSegments(study, values) {
  const alarms = [];
  let start = 0;
  for (let i = 1; i <= values.length; i++) {
    if (i < values.length && study.points[i].at - study.points[i - 1].at <= 4500) continue;
    for (const alarm of detect(values.slice(start, i), study))
      alarms.push({ ...alarm, at: alarm.at + start, issued: alarm.issued + start });
    start = i;
  }
  return alarms;
}
export function view(state) {
  const kind = state.active;
  const study = state.studies[kind];
  const s = { ...study, threshold: clampThreshold(study.threshold) };
  const t = trace(kind, s);
  const simulatedStudy = simulated(kind);
  const alarms = kind === 'runtime' ? detectTimingSegments(s, t.values) : detect(t.values, s);
  const canScore = simulatedStudy && s.metric === studies[kind].metric;
  const marks = relevantMarks(s, t.marks);
  const ref = s.showReference && canScore ? evaluate(alarms, marks, studies[kind].tolerance) : null;
  const offer = state.offers[s.offer];
  return {
    active: kind,
    name: s.name,
    unit: s.unit,
    seed: s.seed,
    question: s.question,
    metric: s.metric,
    direction: s.direction,
    goal: s.goal,
    width: s.width,
    threshold: s.threshold,
    values: t.values,
    timestamps: simulatedStudy ? [] : s.points.map((p) => p.at),
    stats: summarize(t.values),
    alarms,
    simulated: simulatedStudy,
    sourceLimit: simulatedStudy ? LENGTH : LIMIT,
    playing: simulatedStudy && s.play.since !== null && t.count < LENGTH,
    canScore,
    showReference: s.showReference,
    reference: ref,
    marks: ref ? marks : [],
    suggestion: offer
      ? {
          id: offer.id,
          profile: offer.arm.id,
          width: offer.width,
          threshold: clampThreshold(offer.threshold),
          applied: offer.applied,
          rating: state.observations[offer.id]?.reward ?? null,
          offeredAt: offer.time,
          score: offer.arm.score,
          learned: offer.arm.learned,
          exploration: offer.arm.exploration,
        }
      : null,
    ratings: Object.keys(state.observations).length,
  };
}

export function apply(state, action, input = {}) {
  const kind = state.active,
    s = state.studies[kind];
  switch (action) {
    case 'select':
      state.active = requireOption(input.kind, Object.keys(studies), 'signal');
      return;
    case 'brief': {
      const q = text(input.question, 220, 'research question');
      const goal = requireOption(input.goal, goals, 'alert preference');
      const metric = requireOption(input.metric, metrics, 'change type');
      const direction = requireOption(input.direction, directions, 'change direction');
      const w = number(input.width, 2, 40, 'window length', true);
      const threshold = number(input.threshold, minimumThreshold, maximumThreshold, 'minimum change');
      const name = kind === 'custom' ? text(input.name, 48, 'measurement name') : s.name;
      const unit = kind === 'custom' ? text(input.unit, 18, 'unit') : s.unit;
      if (kind === 'custom' && s.points.length && unit !== s.unit)
        throw new Error('Open a new measurement series before changing its unit.');
      Object.assign(s, {
        name,
        unit,
        question: q,
        metric,
        direction,
        goal,
        width: w,
        threshold,
        offer: null,
        baseWidth: w,
        baseThreshold: threshold,
        showReference: false,
      });
      return { activity: 'Saved a monitoring brief' };
    }
    case 'record': {
      if (simulated(kind)) throw new Error('Select a measured signal to record readings.');
      if (input.kind !== kind)
        throw new Error('The active signal changed. Reopen your source and retry.');
      if (!Array.isArray(input.points) || !input.points.length || input.points.length > 100)
        throw new Error('Supply 1–100 numeric readings at a time.');
      if (s.points.length + input.points.length > LIMIT)
        throw new Error('This recording is full. Export it and start a new series.');
      let previous = s.points.at(-1)?.at ?? -1;
      const points = input.points.map((p) => {
        const value = number(p?.value, -1e9, 1e9, 'reading');
        const at = number(p?.at, 0, 8640000000000000, 'timestamp', true);
        if (at <= previous)
          throw new Error('Readings must arrive in strictly increasing time order.');
        previous = at;
        return { at, value };
      });
      const fresh = s.points.length === 0;
      s.points.push(...points);
      // Live timing records every 1.5 seconds; only the start of a series belongs in the room activity.
      if (kind === 'custom') return { activity: 'Added measurements' };
      return fresh ? { activity: 'Started a browser measurement' } : undefined;
    }
    case 'resetSeries':
      if (simulated(kind) || input.kind !== kind || input.confirm !== true)
        throw new Error('Confirm the signal to clear.');
      s.points = [];
      s.offer = null;
      return { activity: 'Started a fresh measurement series' };
    case 'playback': {
      if (!simulated(kind)) throw new Error('Select a simulation to change playback.');
      requireOption(input.mode, ['full', 'restart', 'pause', 'resume'], 'playback mode');
      if (input.mode === 'full' || input.mode === 'restart') {
        if (input.seed !== undefined) s.seed = number(input.seed, 0, 4294967295, 'seed', true);
        s.play = {
          count: input.mode === 'full' ? LENGTH : 1,
          since: input.mode === 'full' ? null : Date.now(),
        };
        s.offer = null;
        s.showReference = false;
      } else {
        const n = count(s);
        s.play = { count: n, since: input.mode === 'pause' || n >= LENGTH ? null : Date.now() };
      }
      return;
    }
    case 'reference':
      if (!simulated(kind) || s.metric !== studies[kind].metric)
        throw new Error('This source and change type have no independent reference labels.');
      s.showReference = input.show === true;
      return;
    case 'suggest': {
      // Each scored option uses the signal, research context and the user's stated preference.
      const sorted = rank(
        recommendationOptions(kind, s, trace(kind, s).values),
        state.observations,
      );
      const arm = sorted[0],
        id = randomUUID();
      const [w, t] = gains[arm.id];
      const offer = {
        id,
        arm,
        kind,
        time: Date.now(),
        width: clampWidth(s.baseWidth * w),
        threshold: clampThreshold(s.baseThreshold * t),
        applied: false,
      };
      state.offers[id] = offer;
      s.offer = id;
      // Keep bounded classroom state; completed feedback lives in observations.
      const keys = Object.keys(state.offers);
      if (keys.length > 100) {
        const active = new Set(Object.values(state.studies).map((item) => item.offer));
        const expired = keys.find((key) => !active.has(key));
        if (expired) delete state.offers[expired];
      }
      return { activity: 'Requested an alert setting' };
    }
    case 'rate':
    case 'use': {
      const offer = state.offers[s.offer];
      if (!offer || offer.id !== input.id || offer.kind !== kind)
        throw new Error('This setting has changed. Request a fresh suggestion.');
      if (action === 'use') {
        if (offer.applied) return;
        s.width = offer.width;
        s.threshold = clampThreshold(offer.threshold);
        offer.applied = true;
        return { activity: 'Applied an alert setting' };
      }
      if (input.reward !== 1 && input.reward !== -1)
        throw new Error('Choose Useful or Not useful.');
      if (state.observations[offer.id]?.reward === input.reward) return;
      observe(state.observations, offer.id, offer.arm, input.reward);
      return { activity: 'Rated an alert setting' };
    }
    default:
      throw new Error('Unknown Signal Monitor action.');
  }
}

export function studentCandidates(state) {
  const kind = state.active,
    study = state.studies[kind];
  return recommendationOptions(kind, study, trace(kind, study).values).map((arm) => ({
    ...arm,
    id: arm.id.toLowerCase(),
    label: arm.id,
  }));
}

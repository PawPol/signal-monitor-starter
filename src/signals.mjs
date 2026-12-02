// The example noise preserves the two recordings used in the original course.
import previewNoise from '../data/preview-noise.json' with { type: 'json' };

export const LENGTH = 330;
export const studies = {
  trend: {
    name: 'Turning trend',
    unit: 'units',
    width: 12,
    threshold: 0.15,
    tolerance: 3,
    metric: 'slope',
    seed: 20261129,
  },
  ar: {
    name: 'Changing memory',
    unit: 'units',
    width: 24,
    threshold: 0.75,
    tolerance: 6,
    metric: 'memory',
    seed: 20261130,
  },
  custom: { name: 'My measurements', unit: 'units', width: 3, threshold: 1, metric: 'level' },
  runtime: { name: 'Browser timing', unit: 'ms', width: 4, threshold: 0.15, metric: 'level' },
};
const tau = 2 * Math.PI;
const sum = (values) => values.reduce((a, b) => a + b, 0);
const mean = (values) => sum(values) / values.length;

function innovations(seed) {
  // A seeded uniform generator and a Box-Muller transform give reproducible Gaussian noise.
  let x = seed >>> 0;
  function uniform() {
    x = (Math.imul(1664525, x) + 1013904223) >>> 0;
    return (x + 1) / 4294967297;
  }
  return Array.from(
    { length: LENGTH },
    () => Math.sqrt(-2 * Math.log(uniform())) * Math.cos(tau * uniform()),
  );
}

export function generate(kind, seed = studies[kind]?.seed) {
  if (kind !== 'trend' && kind !== 'ar') throw new Error('Choose a simulated signal.');
  const noise =
    seed === studies[kind].seed
      ? previewNoise[kind === 'trend' ? 'spectral_trend' : 'tv_ar1']
      : innovations(seed);
  const values = [],
    marks = [],
    model = [];
  if (kind === 'trend') {
    const clock = (t) =>
      -Math.cos((tau * t) / 90) + 0.65 * Math.sin((tau * t) / 55) + 0.4 * Math.cos((tau * t) / 36);
    let level = 0,
      slope = 0.12;
    for (let t = 0; t < LENGTH; t++) {
      if (t) level += slope;
      if (t && clock(t - 1) < 0 && clock(t) >= 0) {
        slope = slope > 0 ? -0.1 : 0.12;
        marks.push({ at: t, direction: Math.sign(slope) });
      }
      model.push(level);
      values.push(level + 0.32 * noise[t]);
    }
  } else {
    for (let t = 0; t < LENGTH; t++) {
      const base = t < 110 ? 0.8 : t < 220 ? -0.65 : 0.25;
      const rho = base + 0.08 * Math.sin((tau * t) / 55);
      model.push(rho);
      if (t === 110 || t === 220) marks.push({ at: t, direction: t === 110 ? -1 : 1 });
      values.push(t ? rho * values[t - 1] + Math.sqrt(1 - rho * rho) * noise[t] : noise[t]);
    }
  }
  return { values, marks, model };
}

function spread(xs) {
  const average = mean(xs);
  return Math.sqrt(mean(xs.map((x) => (x - average) ** 2)));
}
function slope(xs) {
  const center = (xs.length - 1) / 2;
  return sum(xs.map((v, i) => (i - center) * v)) / ((xs.length * (xs.length ** 2 - 1)) / 12);
}
function memory(xs) {
  let product = 0,
    power = 0;
  for (let i = 1; i < xs.length; i++) {
    product += xs[i - 1] * xs[i];
    power += xs[i - 1] ** 2;
  }
  return power ? product / power : null;
}

function hingeError(xs, k) {
  const sides = [
    xs.slice(0, k).map((v, i) => [i - k, v]),
    xs.slice(k + 1).map((v, i) => [i + 1, v]),
  ];
  const stats = sides.map((side) => ({
    x: sum(side.map(([x]) => x)),
    xx: sum(side.map(([x]) => x * x)),
    xy: sum(side.map(([x, y]) => x * y)),
  }));
  const h =
    (sum(xs) - sum(stats.map((s) => (s.x * s.xy) / s.xx))) /
    (xs.length - sum(stats.map((s) => (s.x * s.x) / s.xx)));
  let error = (xs[k] - h) ** 2;
  for (let j = 0; j < 2; j++) {
    const fit = (stats[j].xy - h * stats[j].x) / stats[j].xx;
    for (const [x, y] of sides[j]) error += (y - h - fit * x) ** 2;
  }
  return error;
}
function arError(xs, k) {
  let error = 0;
  for (const part of [xs.slice(0, k), xs.slice(k - 1)]) {
    const coefficient = memory(part) ?? 0;
    for (let j = 1; j < part.length; j++) error += (part[j] - coefficient * part[j - 1]) ** 2;
  }
  return error;
}

// Detection receives observations and settings only. Each alarm can use readings up to 'issued'.
export function detect(values, { metric, width, threshold, direction = 'either' }) {
  const statistic = { slope, memory, level: mean, spread }[metric];
  if (
    !statistic ||
    !Number.isInteger(width) ||
    width < 2 ||
    !Number.isFinite(threshold) ||
    threshold <= 0
  )
    throw new Error('Invalid detector settings.');
  const regression = metric === 'slope' || metric === 'memory';
  const length = 2 * width + (regression ? 1 : 0);
  const alarms = [];
  let active = 0;
  for (let end = length - 1; end < values.length; end++) {
    const offset = end - length + 1,
      block = values.slice(offset, end + 1);
    const before = statistic(block.slice(0, width + (regression ? 1 : 0)));
    const after = statistic(block.slice(width));
    if (before === null || after === null) {
      active = 0;
      continue;
    }
    const delta = after - before,
      sign = Math.sign(delta);
    if (Math.abs(delta) < threshold / 2) active = 0;
    if (Math.abs(delta) < threshold || sign === active) continue;
    active = sign;
    if ((direction === 'up' && sign < 0) || (direction === 'down' && sign > 0)) continue;
    let best = width;
    if (regression) {
      const margin = Math.max(2, Math.floor(width / 2));
      let error = Infinity;
      for (let i = margin; i < block.length - margin; i++) {
        const fit = metric === 'slope' ? hingeError(block, i) : arError(block, i);
        if (fit < error) {
          error = fit;
          best = i;
        }
      }
    }
    alarms.push({ at: offset + best, issued: end, direction: sign, before, after });
  }
  return alarms;
}

export function evaluate(alarms, marks, tolerance) {
  // Match each reference at most once to an alarm with the same direction.
  // Within a time tolerance, earliest arrivals take the closest remaining mark.
  const taken = new Set(),
    matches = [];
  for (const alarm of alarms) {
    const eligible = marks.filter(
      (m) =>
        !taken.has(m.at) &&
        alarm.direction === m.direction &&
        m.at <= alarm.issued &&
        Math.abs(alarm.at - m.at) <= tolerance,
    );
    eligible.sort((a, b) => Math.abs(a.at - alarm.at) - Math.abs(b.at - alarm.at));
    if (!eligible.length) continue;
    const truth = eligible[0].at;
    taken.add(truth);
    matches.push({ truth, estimated: alarm.at, issued: alarm.issued });
  }
  return {
    matches,
    falseAlarms: alarms.length - matches.length,
    missed: marks.length - matches.length,
    references: marks.length,
    tolerance,
  };
}

export function summarize(values) {
  if (!values.length) return { n: 0, mean: null, sd: null, min: null, max: null };
  const average = mean(values);
  return {
    n: values.length,
    mean: average,
    sd: Math.sqrt(mean(values.map((x) => (x - average) ** 2))),
    min: Math.min(...values),
    max: Math.max(...values),
  };
}

// Shared-parameter LinUCB. Each account keeps its own observations.
// An observation belongs to a displayed decision, with context frozen at display time.
export const EXPLORATION = 0.65;
export const MAX_OBSERVATIONS = 256;
const MAX_DIMENSION = 32;

function checkVector(vector, dimension) {
  if (!Array.isArray(vector) || !vector.length || vector.length > MAX_DIMENSION ||
      (dimension !== undefined && vector.length !== dimension)) {
    throw new Error('Use the same 1–32 features for every option.');
  }
  for (const value of vector) {
    if (!Number.isFinite(value) || Math.abs(value) > 1024) {
      throw new Error('Every feature must be a finite, scaled number.');
    }
  }
}

function checkArm(arm, dimension) {
  if (!arm || typeof arm.id !== 'string' || !arm.id.trim() || arm.id.length > 512) {
    throw new Error('Each option needs a short ID.');
  }
  checkVector(arm.features, dimension);
  const prior = arm.prior === undefined ? 0 : arm.prior;
  if (!Number.isFinite(prior) || Math.abs(prior) > 1024) {
    throw new Error('The starting score must be a finite, scaled number.');
  }
  return prior;
}

function checkReward(reward) {
  if (reward !== 1 && reward !== -1) throw new Error('Choose a positive or negative rating.');
}

function checkObservations(observations) {
  if (!observations || typeof observations !== 'object' || Array.isArray(observations) ||
      ![Object.prototype, null].includes(Object.getPrototypeOf(observations))) {
    throw new Error('This recommendation needs a collection of ratings.');
  }
  const rows = Object.entries(observations);
  if (rows.length > MAX_OBSERVATIONS) throw new Error('The rating window is too large.');
  return rows;
}

// One correction replaces the same vote. An exact replay has no effect.
// Keep the latest 256 distinct decisions by insertion sequence, including after JSON serialization.
export function observe(observations, decisionId, arm, reward) {
  if (typeof decisionId !== 'string' || !decisionId.trim() || decisionId.length > 256 ||
      ['__proto__', 'prototype', 'constructor'].includes(decisionId)) {
    throw new Error('Select a displayed decision before rating it.');
  }
  checkReward(reward);
  const rows = checkObservations(observations);
  const prior = checkArm(arm, rows[0]?.[1]?.features?.length);
  if (Object.hasOwn(observations, decisionId)) {
    const row = observations[decisionId];
    if (row.id !== arm.id || (row.prior ?? 0) !== prior ||
        row.features.length !== arm.features.length ||
        row.features.some((value, i) => value !== arm.features[i])) {
      throw new Error('A rating must refer to the original displayed option.');
    }
    row.reward = reward;
    return row;
  }
  let earliestKey;
  let earliest = Infinity;
  let newest = 0;
  for (const [key, row] of rows) {
    const order = row.order ?? 0;
    if (!Number.isSafeInteger(order) || order < 0 || order >= Number.MAX_SAFE_INTEGER) {
      throw new Error('The rating sequence is invalid.');
    }
    if (order < earliest) {
      earliestKey = key;
      earliest = order;
    }
    newest = Math.max(newest, order);
  }
  if (rows.length === MAX_OBSERVATIONS) delete observations[earliestKey];
  const row = {id: arm.id, features: [...arm.features], prior, reward, order: newest + 1};
  observations[decisionId] = row;
  return row;
}

function dot(left, right) {
  return left.reduce((sum, v, i) => sum + v * right[i], 0);
}

// Compute the lower triangle L of A = L Lᵀ. The identity ridge keeps A positive definite.
function lowerFactor(matrix) {
  const lower = matrix.map(row => row.map(() => 0));
  for (let i = 0; i < matrix.length; i++) {
    for (let j = 0; j <= i; j++) {
      let residual = matrix[i][j];
      for (let k = 0; k < j; k++) residual -= lower[i][k] * lower[j][k];
      lower[i][j] = i === j ? Math.sqrt(residual) : residual / lower[j][j];
    }
  }
  return lower;
}

function forwardSolve(lower, vector) {
  const out = [];
  for (let i = 0; i < vector.length; i++) {
    let residual = vector[i];
    for (let j = 0; j < i; j++) residual -= lower[i][j] * out[j];
    out.push(residual / lower[i][i]);
  }
  return out;
}

// score(x) = stated fit + xᵀ A⁻¹ b + alpha * sqrt(xᵀ A⁻¹ x).
// Fit the correction with residual ratings (reward - stated fit at decision time).
export function rank(arms, observations = {}) {
  if (!Array.isArray(arms) || arms.length > 256) throw new Error('Rank at most 256 eligible options.');
  const rows = checkObservations(observations);
  if (!arms.length) return [];
  checkArm(arms[0]);
  const dimension = arms[0].features.length;
  const matrix = Array.from({length: dimension}, (_, i) =>
    Array.from({length: dimension}, (_, j) => i === j ? 1 : 0));
  const target = Array(dimension).fill(0);
  for (const [, row] of rows) {
    if (!row || typeof row !== 'object' || !Array.isArray(row.features)) {
      throw new Error('Record each rating with observe(history, decisionId, arm, reward).');
    }
    const prior = checkArm(row, dimension);
    checkReward(row.reward);
    for (let i = 0; i < dimension; i++) {
      const feature = row.features[i];
      target[i] += (row.reward - prior) * feature;
      for (let j = 0; j <= i; j++) matrix[i][j] += feature * row.features[j];
    }
  }
  const lower = lowerFactor(matrix);
  const fitted = forwardSolve(lower, target);
  const ids = new Set();
  return arms.map(arm => {
    const prior = checkArm(arm, dimension);
    if (ids.has(arm.id)) throw new Error('Each eligible option needs a different ID.');
    ids.add(arm.id);
    const transformed = forwardSolve(lower, arm.features);
    const learned = dot(transformed, fitted);
    const exploration = EXPLORATION * Math.sqrt(dot(transformed, transformed));
    return {...arm, prior, learned, exploration, score: prior + learned + exploration};
  }).sort((a, b) => b.score - a.score); // Stable sort keeps the supplied order on ties.
}

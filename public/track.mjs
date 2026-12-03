import { boot } from './classroom.mjs';
import { parseReadings } from './readings.mjs';

const el = (id) => document.getElementById(id);
const number = (v) =>
  v === null || v === undefined
    ? '—'
    : Number(v.toPrecision(4)).toLocaleString('en-US', { maximumFractionDigits: 6 });
let previous,
  dirty = false,
  sourceKey = '',
  collector = null,
  captureBusy = false,
  refreshing = false;
const descriptions = {
  trend:
    'A simulated sensor rises or falls until a three-wave clock crosses zero. Find bends in the noisy measurements.',
  ar: 'In this AR(1) simulation, each reading partly follows the last. The underlying coefficient stays between −1 and 1, but its strength and sign can change.',
  custom:
    'Choose a name and unit in your monitoring brief, then enter your own numeric readings. Windows count consecutive observations. Check their time spacing when interpreting a slope or dependence.',
  runtime:
    'A real, local measurement of how long a fixed calculation takes on this browser. Other work on the device can change the result. A gap longer than 4.5 seconds starts a fresh detection window.',
};
const metricLabels = {
  slope: 'slope',
  memory: 'dependence on the previous reading',
  level: 'average level',
  spread: 'variation',
};
function message(value = '', error = false) {
  el('sig-message').textContent = value;
  el('sig-message').dataset.error = error ? 'yes' : 'no';
}
function setText(id, text) {
  el(id).textContent = text;
}
function table(headers, rows) {
  const t = document.createElement('table'),
    header = t.createTHead().insertRow(),
    body = t.createTBody();
  for (const title of headers) {
    const th = document.createElement('th');
    th.scope = 'col';
    th.textContent = title;
    header.append(th);
  }
  for (const row of rows) {
    const tr = body.insertRow();
    for (const cell of row) tr.insertCell().textContent = cell;
  }
  return t;
}
const observedTime = new Intl.DateTimeFormat('en-US', {
  month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'UTC',
});
function draw(v) {
  if (!v) return;
  const canvas = el('sig-chart');
  const { width, height } = canvas.getBoundingClientRect();
  if (!width || !height) return;
  const scale = Math.min(2, window.devicePixelRatio || 1);
  const pixelWidth = Math.round(width * scale);
  const pixelHeight = Math.round(height * scale);
  if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
    canvas.width = pixelWidth;
    canvas.height = pixelHeight;
  }
  const ctx = canvas.getContext('2d');
  const palette = getComputedStyle(document.documentElement);
  const chartColor = name => palette.getPropertyValue('--chart-' + name).trim();
  const readingColor = chartColor('reading');
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  ctx.clearRect(0, 0, width, height);
  ctx.font = '600 12px system-ui, sans-serif';
  ctx.fillStyle = chartColor('label');
  canvas.setAttribute('aria-label', v.name + ' with ' + v.stats.n + ' readings and ' +
    v.alarms.length + ' estimated changes. Open Latest readings for the data table.');
  if (!v.values.length) {
    ctx.textAlign = 'center';
    ctx.fillText('Waiting for the first reading', width / 2, height / 2);
    return;
  }

  const low = v.stats.min;
  const high = v.stats.max;
  const padding = Math.max((high - low) * .09, high === low ? .1 : 1e-9);
  const min = low - padding;
  const max = high + padding;
  const ticks = Array.from({ length: 5 }, (_, i) => min + (max - min) * i / 4);
  const tickLabels = ticks.map(value => Number(value.toPrecision(3)).toString());
  const left = Math.ceil(Math.max(...tickLabels.map(label => ctx.measureText(label).width))) + 17;
  const right = width - 15;
  const top = 16;
  const bottom = height - 30;
  const sampleSpan = Math.max(1, v.values.length - 1);
  const x = i => left + (right - left) * i / sampleSpan;
  const y = value => bottom - (value - min) * (bottom - top) / (max - min);
  function line(x1, y1, x2, y2) {
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  }
  ctx.strokeStyle = chartColor('grid');
  ctx.lineWidth = 1;
  ctx.textAlign = 'right';
  ticks.forEach((value, i) => {
    line(left, y(value), right, y(value));
    ctx.fillText(tickLabels[i], left - 7, y(value) + 4);
  });
  for (let i = 0; i <= 4; i++) {
    const column = left + (right - left) * i / 4;
    line(column, top, column, bottom);
  }

  const shade = ctx.createLinearGradient(0, top, 0, bottom);
  shade.addColorStop(0, chartColor('fill') + '35');
  shade.addColorStop(1, chartColor('fill') + '02');
  function traceReadings() {
    v.values.forEach((value, i) => ctx.lineTo(x(i), y(value)));
  }
  ctx.fillStyle = shade;
  ctx.beginPath();
  ctx.moveTo(left, bottom);
  traceReadings();
  ctx.lineTo(x(v.values.length - 1), bottom);
  ctx.closePath();
  ctx.fill();
  function marks(events, color, style) {
    ctx.strokeStyle = color;
    ctx.setLineDash(style);
    for (const event of events) line(x(event.at), top, x(event.at), bottom);
    ctx.setLineDash([]);
  }
  marks(v.marks, chartColor('reference'), [1, 4]);
  marks(v.alarms, chartColor('alert'), [5, 4]);
  ctx.strokeStyle = readingColor;
  ctx.lineWidth = 2;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(left, y(v.values[0]));
  traceReadings();
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(x(v.values.length - 1), y(v.values.at(-1)), 4, 0, 2 * Math.PI);
  ctx.fillStyle = readingColor;
  ctx.fill();
  ctx.strokeStyle = chartColor('surface');
  ctx.stroke();

  ctx.fillStyle = chartColor('label');
  ctx.textAlign = 'left';
  ctx.fillText('Sample 0', left, bottom + 19);
  ctx.textAlign = 'right';
  if (v.values.length > 1) {
    ctx.fillText('Sample ' + (v.values.length - 1), right, bottom + 19);
  }
}

function renderReading(v) {
  const status = el('sig-source-status');
  const live = v.active === 'runtime' && Boolean(collector);
  status.dataset.status = live ? 'live' : 'recorded';
  if (v.simulated) status.textContent = v.playing ? 'Playing simulation' : 'Simulation';
  else if (v.active === 'runtime') status.textContent = live ? 'Measuring live' : 'Browser measurement';
  else status.textContent = 'Manual readings';
  setText('sig-latest-value', number(v.values.at(-1)));
  setText('sig-latest-unit', v.stats.n ? v.unit : '');
  const displayedTime = el('sig-latest-time');
  const timestamp = v.timestamps.at(-1);
  if (Number.isFinite(timestamp)) {
    const time = document.createElement('time');
    time.dateTime = new Date(timestamp).toISOString();
    time.textContent = observedTime.format(timestamp) + ' UTC';
    displayedTime.replaceChildren(time);
  } else {
    displayedTime.textContent = v.stats.n ? 'Sample ' + (v.stats.n - 1) : 'No readings yet';
  }
}
function stopCapture() {
  clearInterval(collector);
  collector = null;
  el('sig-collect').textContent = 'Start live measurement';
  el('sig-collect').setAttribute('aria-pressed', 'false');
  if (previous?.active === 'runtime') renderReading(previous);
}
function render(v) {
  const changed = sourceKey !== v.active;
  if (changed) {
    dirty = false;
    stopCapture();
  }
  sourceKey = v.active;
  previous = v;
  el('sig-navigation').hidden = false;
  setText('sig-trace-name', v.name);
  renderReading(v);
  setText('sig-source-copy', descriptions[v.active]);
  el('sig-kind').value = v.active;
  if (!dirty || changed) {
    for (const [field, value] of Object.entries({
      question: v.question,
      metric: v.metric,
      direction: v.direction,
      goal: v.goal,
      width: v.width,
      threshold: Number(v.threshold.toPrecision(8)),
      name: v.name,
      unit: v.unit,
    }))
      el('sig-' + field).value = value;
  }
  if (changed || !el('sig-seed').matches(':focus')) el('sig-seed').value = v.seed ?? '';
  el('sig-custom-fields').hidden = v.active !== 'custom';
  el('sig-playbar').hidden = !v.simulated;
  el('sig-observations').hidden = v.active !== 'custom';
  el('sig-runtime-box').hidden = v.active !== 'runtime';
  el('sig-reset').hidden = v.simulated || !v.stats.n;
  el('sig-export').disabled = !v.stats.n;
  el('sig-pause').hidden = !v.simulated || v.stats.n === v.sourceLimit;
  setText('sig-pause', v.playing ? 'Pause replay' : 'Resume replay');
  el('sig-truth-legend').hidden = !v.reference;
  const metrics = el('sig-metrics');
  metrics.replaceChildren();
  for (const [title, value] of [
    ['Readings', v.stats.n],
    ['Mean', number(v.stats.mean)],
    ['Standard dev.', number(v.stats.sd)],
    ['Alerts', v.alarms.length],
  ]) {
    const wrap = document.createElement('div'),
      label = document.createElement('small'),
      output = document.createElement('strong');
    label.textContent = title;
    output.textContent = value;
    wrap.append(label, output);
    metrics.append(wrap);
  }
  draw(v);
  const recent = v.values.slice(-8).map((value, i) => {
    const idx = v.values.length - Math.min(v.values.length, 8) + i;
    return [
      idx,
      v.simulated ? idx + ' s' : new Date(v.timestamps[idx]).toISOString(),
      number(value) + ' ' + v.unit,
    ];
  });
  el('sig-recent').replaceChildren(table(['Sample', 'Time', 'Reading'], recent.reverse()));
  const summary =
    'Two adjacent windows compare ' +
    metricLabels[v.metric] +
    '. The estimated change uses observations available by the alert sample.';
  setText('sig-detector-summary', summary);
  const alarms = el('sig-alarms');
  alarms.replaceChildren();
  if (v.alarms.length)
    alarms.append(
      table(
        ['Estimated sample', 'Alert sample', 'Direction'],
        v.alarms
          .slice(-6)
          .reverse()
          .map((a) => [a.at, a.issued, a.direction > 0 ? 'Increase' : 'Decrease']),
      ),
    );
  else
    alarms.textContent = v.stats.n
      ? 'No matching alerts at these settings.'
      : 'Add readings to look for a change.';
  el('sig-reference').disabled = !v.canScore;
  setText(
    'sig-reference',
    v.reference ? 'Hide reference changes' : 'Compare with reference changes',
  );
  setText(
    'sig-reference-hint',
    v.canScore
      ? 'Independent labels come from the simulated signal. During replay, counts cover only readings received so far.'
      : v.simulated
        ? 'Choose the original model’s change type to compare against its reference marks.'
        : 'A measured series has no independent reference labels.',
  );
  const score = el('sig-score');
  score.replaceChildren();
  if (v.reference) {
    const p = document.createElement('p');
    p.textContent =
      v.reference.matches.length +
      ' matched · ' +
      v.reference.falseAlarms +
      ' false alerts · ' +
      v.reference.missed +
      ' missed (within ' +
      v.reference.tolerance +
      ' samples).';
    score.append(
      p,
      table(
        ['True change', 'Estimated', 'First alert'],
        v.reference.matches.map((m) => [m.truth, m.estimated, m.issued]),
      ),
    );
  }
  const offer = v.suggestion;
  el('sig-offer').hidden = !offer;
  if (offer) {
    setText('sig-offer-title', offer.profile);
    setText(
      'sig-offer-explanation',
      'Window ' + offer.width + ' · Minimum change ' + number(offer.threshold),
    );
    el('sig-vote-up').setAttribute('aria-pressed', String(offer.rating === 1));
    el('sig-vote-down').setAttribute('aria-pressed', String(offer.rating === -1));
    el('sig-use').disabled = offer.applied;
    setText('sig-use', offer.applied ? 'Applied' : 'Apply setting');
    setText(
      'sig-offer-status',
      (offer.rating === null
        ? 'Awaiting your rating.'
        : offer.rating === 1
          ? 'Rated useful.'
          : 'Rated not useful.') +
        ' Learned score adjustment ' +
        number(offer.learned) +
        '. ' +
        v.ratings +
        ' saved rating' +
        (v.ratings === 1 ? '.' : 's.'),
    );
  }
}
const api = boot({ render });
async function act(action, data = {}, notice = '') {
  try {
    const v = await api.act(action, data);
    message(notice);
    return v;
  } catch (err) {
    message(err.message || 'The action could not be saved.', true);
    return null;
  }
}
function on(id, event, fn) {
  el(id).addEventListener(event, fn);
}
function syncTheme() {
  const root = document.documentElement;
  const destination = root.dataset.theme === 'light' ? 'dark' : 'light';
  const background = getComputedStyle(root).getPropertyValue('--page').trim();
  document.querySelector('meta[name="theme-color"]').content = background;
  el('theme-toggle').setAttribute('aria-label', 'Switch to ' + destination + ' mode');
  setText('sig-theme-label', destination === 'dark' ? 'Dark mode' : 'Light mode');
  draw(previous);
}
on('theme-toggle', 'click', () => {
  const root = document.documentElement;
  root.dataset.theme = root.dataset.theme === 'light' ? 'dark' : 'light';
  try {
    localStorage.setItem('signal-monitor-theme', root.dataset.theme);
  } catch {
    // The theme still works for this page when browser storage is blocked.
  }
  syncTheme();
});
syncTheme();
on('sig-kind', 'change', () => {
  dirty = false;
  void act('select', { kind: el('sig-kind').value });
});
on('sig-brief', 'input', () => {
  dirty = true;
});
on('sig-brief', 'submit', async (e) => {
  e.preventDefault();
  const data = {};
  for (const k of ['question', 'metric', 'direction', 'goal', 'name', 'unit'])
    data[k] = el('sig-' + k).value;
  for (const k of ['width', 'threshold']) data[k] = Number(el('sig-' + k).value);
  const v = await act('brief', data, 'Monitoring brief saved.');
  if (v) {
    dirty = false;
    render(v);
  }
});
on('sig-reference', 'click', () => act('reference', { show: !previous.showReference }));
on('sig-suggest', 'click', () => act('suggest', {}, 'A setting is ready to review.'));
on('sig-use', 'click', async () => {
  const v = await act('use', { id: previous.suggestion.id }, 'Detector settings applied.');
  if (v) {
    dirty = false;
    render(v);
  }
});
on('sig-vote-up', 'click', () =>
  act('rate', { id: previous.suggestion.id, reward: 1 }, 'Rating saved.'),
);
on('sig-vote-down', 'click', () =>
  act('rate', { id: previous.suggestion.id, reward: -1 }, 'Rating saved.'),
);
on('sig-full', 'click', () =>
  act('playback', { mode: 'full', seed: Number(el('sig-seed').value) }, 'Full recording loaded.'),
);
on('sig-play', 'click', () =>
  act(
    'playback',
    { mode: 'restart', seed: Number(el('sig-seed').value) },
    'Replaying ten simulated readings per second.',
  ),
);
on('sig-pause', 'click', () => act('playback', { mode: previous.playing ? 'pause' : 'resume' }));
on('sig-reset', 'click', () => {
  if (window.confirm('Clear this signal’s readings? Download the CSV first to keep a copy.')) {
    stopCapture();
    void act('resetSeries', { kind: previous.active, confirm: true }, 'Ready for new readings.');
  }
});
on('sig-observations', 'submit', async (e) => {
  e.preventDefault();
  try {
    const points = parseReadings(el('sig-values').value, previous.timestamps.at(-1) ?? null);
    if (await act('record', { kind: 'custom', points }, 'Recorded ' + points.length + ' readings.'))
      el('sig-values').value = '';
  } catch (err) {
    message(err.message, true);
  }
});
async function sampleTiming() {
  if (previous?.active !== 'runtime' || document.hidden || el('app').hidden) {
    stopCapture();
    return;
  }
  if (captureBusy) return;
  captureBusy = true;
  try {
    let result = 0;
    const start = performance.now();
    for (let i = 1; i <= 25000; i++) result += Math.sqrt(i);
    const value = performance.now() - start;
    if (
      result > 0 &&
      !(await act('record', { kind: 'runtime', points: [{ at: Date.now(), value }] }))
    )
      stopCapture();
  } finally {
    captureBusy = false;
  }
}
on('sig-collect', 'click', () => {
  if (collector) {
    stopCapture();
    return;
  }
  collector = setInterval(sampleTiming, 1500);
  setText('sig-collect', 'Stop live measurement');
  el('sig-collect').setAttribute('aria-pressed', 'true');
  renderReading(previous);
  void sampleTiming();
});
on('sig-export', 'click', () => {
  const v = previous;
  const rows = [
    'sample,time,value',
    ...v.values.map((value, i) =>
      [i, v.simulated ? i : new Date(v.timestamps[i]).toISOString(), value].join(','),
    ),
  ];
  const url = URL.createObjectURL(new Blob([rows.join('\n') + '\n'], { type: 'text/csv' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'signal-' + v.active + '-readings.csv';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) stopCapture();
});
new ResizeObserver(() => draw(previous)).observe(el('sig-chart').parentElement);
setInterval(async () => {
  if (!previous?.playing || refreshing || document.hidden || el('app').hidden) return;
  refreshing = true;
  try {
    await api.refresh();
  } catch (err) {
    message(err.message, true);
  } finally {
    refreshing = false;
  }
}, 800);
document.addEventListener('classroom:signout', () => {
  stopCapture();
  previous = null;
  dirty = false;
  sourceKey = '';
  el('sig-navigation').hidden = true;
  el('sig-brief').reset();
  el('sig-values').value = '';
  message();
});

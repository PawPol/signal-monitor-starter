// Parse the plain-text field before sending a batch. A comma separates fields;
// whitespace can also separate readings. A missing value always needs attention.
export function parseReadings(input, previousTime = null, now = Date.now()) {
  const rows = input.trim();
  if (!rows) throw new Error('Enter at least one reading.');

  if (/^\d{4}-/.test(rows)) {
    return rows.split(/\r?\n/).map((line) => {
      const parts = line.split(',');
      if (parts.length !== 2 || !/(?:Z|[+-]\d{2}:\d{2})$/i.test(parts[0].trim())) {
        throw new Error('Use an ISO timestamp with timezone, then a comma and a number.');
      }
      const timestamp = parts[0].trim();
      const day = timestamp.slice(0, 10);
      const midnight = new Date(day + 'T00:00:00Z');
      const at = Date.parse(timestamp);
      if (
        !Number.isFinite(at) ||
        !Number.isFinite(midnight.getTime()) ||
        midnight.toISOString().slice(0, 10) !== day
      ) {
        throw new Error('Check the timestamp on each line.');
      }
      return { at, value: reading(parts[1].trim()) };
    });
  }

  const values = rows.split(',').flatMap((field) => {
    const trimmed = field.trim();
    if (!trimmed)
      throw new Error('A comma has an empty reading. Enter a number or remove the extra comma.');
    return trimmed.split(/\s+/).map(reading);
  });
  const first = previousTime === null ? now - (values.length - 1) * 1000 : previousTime + 1000;
  return values.map((value, i) => ({ at: first + i * 1000, value }));
}

function reading(token) {
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(token)) {
    throw new Error('Supply a number for each reading. Use 0 for a measured zero.');
  }
  const value = Number(token);
  if (!Number.isFinite(value)) throw new Error('Each reading must be finite.');
  return value;
}

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { csvCell, daysCSV, weightsCSV, toCSV, inRange, presetRange, checkRange, rangeCounts, rangeFileName, dataSpan, RANGE_PRESETS } from '../src/core/csv.js';
import { normalize } from '../src/core/schema.js';

test('csvCell neutralises spreadsheet formulas', () => {
  assert.equal(csvCell('=1+1'), "'=1+1");
  assert.equal(csvCell('+44 123'), "'+44 123");
  assert.equal(csvCell('-cmd'), "'-cmd");
  assert.equal(csvCell('@SUM(A1)'), "'@SUM(A1)");
  assert.equal(csvCell('\t=x'), "'\t=x");
});

test('csvCell leaves real numbers alone, including negatives', () => {
  assert.equal(csvCell(5), '5');
  assert.equal(csvCell(-3.5), '-3.5');
  assert.equal(csvCell(0), '0');
});

test('csvCell quotes commas, quotes and newlines', () => {
  assert.equal(csvCell('a,b'), '"a,b"');
  assert.equal(csvCell('say "hi"'), '"say ""hi"""');
  assert.equal(csvCell('line1\nline2'), '"line1\nline2"');
  assert.equal(csvCell('=A,B'), '"\'=A,B"'); // both rules together
});

test('csvCell handles null/undefined', () => {
  assert.equal(csvCell(null), '');
  assert.equal(csvCell(undefined), '');
});

test('toCSV joins rows', () => {
  assert.equal(toCSV([['a', 'b'], [1, 'x,y']]), 'a,b\n1,"x,y"\n');
});

test('daysCSV has a column per habit and sanitises free text', () => {
  const data = normalize({
    version: 3,
    days: {
      '2026-10-20': {
        checks: { walk: true },
        amounts: { walk: 3500 },
        sleep: { bed: '23:00', wake: '07:00' },
        food: { dinner: '=HYPERLINK("x")' },
        note: 'good, tired',
      },
      '2026-10-19': {}, // no data: skipped
    },
  });
  const lines = daysCSV(data).trim().split('\n');
  assert.equal(lines.length, 2);
  assert.ok(lines[0].includes('Evening walk (steps)'));
  assert.ok(lines[0].includes('Squats (reps)'));
  assert.ok(lines[1].startsWith('2026-10-20,1,5,1,3500,'));
  assert.ok(lines[1].includes('8.00'));
  assert.ok(lines[1].includes(`"'=HYPERLINK(""x"")"`));
  assert.ok(lines[1].endsWith('"good, tired"'));
});

test('weightsCSV uses the waist unit in the header', () => {
  const data = normalize({ settings: { waistUnit: 'cm' }, weights: [{ date: '2026-10-16', kg: 70, waist: 94 }, { date: '2026-10-23', kg: 69.5 }] });
  assert.equal(weightsCSV(data), 'date,weight_kg,waist_cm\n2026-10-16,70,94\n2026-10-23,69.5,\n');
});

/* ---------- exporting just a period ---------- */

const period = () => normalize({
  version: 3,
  settings: { waistUnit: 'cm' },
  days: {
    '2026-11-30': { checks: { walk: true }, note: 'before' },
    '2026-12-01': { checks: { walk: true }, note: 'first' },
    '2026-12-02': {}, // nothing logged: never exported, never counted
    '2026-12-03': { checks: { walk: true }, note: 'middle' },
    '2026-12-05': { note: 'last' },
    '2026-12-06': { note: 'after' },
  },
  weights: [
    { date: '2026-11-28', kg: 71 },
    { date: '2026-12-01', kg: 70.5, waist: 90 },
    { date: '2026-12-05', kg: 70 },
    { date: '2026-12-09', kg: 69 },
  ],
});
const dates = (csv) => csv.trim().split('\n').slice(1).map((l) => l.split(',')[0]);

test('a range includes both of its end dates and nothing outside', () => {
  assert.deepEqual(dates(daysCSV(period(), { from: '2026-12-01', to: '2026-12-05' })), ['2026-12-01', '2026-12-03', '2026-12-05']);
  assert.deepEqual(dates(daysCSV(period(), { from: '2026-12-03', to: '2026-12-03' })), ['2026-12-03'], 'a single day works');
  assert.deepEqual(dates(daysCSV(period(), { from: '2026-12-04', to: '2026-12-04' })), [], 'an empty period gives just the header');
  assert.deepEqual(dates(weightsCSV(period(), { from: '2026-12-01', to: '2026-12-05' })), ['2026-12-01', '2026-12-05']);
});

test('no range, or an open-ended one, still exports what it did before', () => {
  assert.equal(daysCSV(period()), daysCSV(period(), {}));
  assert.equal(dates(daysCSV(period())).length, 5);
  assert.deepEqual(dates(daysCSV(period(), { from: '2026-12-03' })), ['2026-12-03', '2026-12-05', '2026-12-06']);
  assert.deepEqual(dates(daysCSV(period(), { to: '2026-12-01' })), ['2026-11-30', '2026-12-01']);
  assert.equal(dates(weightsCSV(period())).length, 4);
  assert.equal(inRange('2026-12-01', {}), true);
  assert.equal(inRange('2026-12-01', { from: '2026-12-02' }), false);
});

test('a period keeps the same columns and values as the full export', () => {
  const full = daysCSV(period()).trim().split('\n');
  const part = daysCSV(period(), { from: '2026-12-03', to: '2026-12-05' }).trim().split('\n');
  assert.equal(part[0], full[0]);
  assert.deepEqual(part.slice(1), full.filter((l) => l.startsWith('2026-12-03') || l.startsWith('2026-12-05')));
  assert.equal(weightsCSV(period(), { from: '2026-12-01', to: '2026-12-01' }), 'date,weight_kg,waist_cm\n2026-12-01,70.5,90\n');
});

test('rangeCounts matches what would be exported', () => {
  assert.deepEqual(rangeCounts(period(), { from: '2026-12-01', to: '2026-12-05' }), { days: 3, weighIns: 2 });
  assert.deepEqual(rangeCounts(period(), { from: '2026-12-02', to: '2026-12-02' }), { days: 0, weighIns: 0 });
  assert.deepEqual(rangeCounts(period(), { from: '2020-01-01', to: '2030-01-01' }), { days: 5, weighIns: 4 });
  for (const r of [{ from: '2026-11-29', to: '2026-12-03' }, { from: '2026-12-05', to: '2026-12-31' }]) {
    assert.equal(rangeCounts(period(), r).days, dates(daysCSV(period(), r)).length);
    assert.equal(rangeCounts(period(), r).weighIns, dates(weightsCSV(period(), r)).length);
  }
});

test('presets count back from today, across month and year ends and leap years', () => {
  assert.deepEqual(presetRange('week', '2026-12-08'), { from: '2026-12-02', to: '2026-12-08' });
  assert.deepEqual(presetRange('week', '2026-12-03'), { from: '2026-11-27', to: '2026-12-03' });
  assert.deepEqual(presetRange('month', '2026-12-08'), { from: '2026-11-09', to: '2026-12-08' });
  assert.deepEqual(presetRange('thisMonth', '2026-12-08'), { from: '2026-12-01', to: '2026-12-08' });
  assert.deepEqual(presetRange('thisMonth', '2026-12-01'), { from: '2026-12-01', to: '2026-12-01' });
  assert.deepEqual(presetRange('lastMonth', '2026-12-08'), { from: '2026-11-01', to: '2026-11-30' });
  assert.deepEqual(presetRange('lastMonth', '2027-01-15'), { from: '2026-12-01', to: '2026-12-31' });
  assert.deepEqual(presetRange('lastMonth', '2028-03-10'), { from: '2028-02-01', to: '2028-02-29' });
  assert.deepEqual(presetRange('lastMonth', '2027-03-10'), { from: '2027-02-01', to: '2027-02-28' });
  assert.deepEqual(presetRange('week', '2028-03-02'), { from: '2028-02-25', to: '2028-03-02' }, 'across a leap day');
  assert.throws(() => presetRange('nope', '2026-12-08'));
  for (const p of RANGE_PRESETS) assert.equal(checkRange(presetRange(p.id, '2026-12-08', period())), null, p.id);
});

test('"Everything" spans the first to the last thing logged, and never ends before today', () => {
  assert.deepEqual(dataSpan(period()), { first: '2026-11-28', last: '2026-12-09' }, 'a weigh-in counts as well as a logged day');
  assert.deepEqual(presetRange('all', '2026-12-08', period()), { from: '2026-11-28', to: '2026-12-09' }, 'a later-dated entry is not cut off');
  assert.deepEqual(presetRange('all', '2027-01-01', period()), { from: '2026-11-28', to: '2027-01-01' });
  const empty = normalize({});
  assert.equal(dataSpan(empty), null);
  assert.deepEqual(presetRange('all', '2026-12-08', empty), { from: '2026-12-08', to: '2026-12-08' });
  assert.deepEqual(presetRange('all', '2026-12-08'), { from: '2026-12-08', to: '2026-12-08' }, 'works without data too');
});

test('checkRange rejects missing, impossible and reversed dates', () => {
  assert.equal(checkRange({ from: '2026-12-01', to: '2026-12-05' }), null);
  assert.equal(checkRange({ from: '2026-12-05', to: '2026-12-05' }), null);
  assert.match(checkRange({ from: '', to: '2026-12-05' }), /both dates/);
  assert.match(checkRange({ from: '2026-12-01', to: '' }), /both dates/);
  assert.match(checkRange({ from: '2026-02-30', to: '2026-03-05' }), /both dates/);
  assert.match(checkRange({}), /both dates/);
  assert.match(checkRange({ from: '2026-12-06', to: '2026-12-05' }), /after/);
});

test('exported files are named after their period', () => {
  assert.equal(rangeFileName('daily-log', { from: '2026-11-01', to: '2026-11-30' }), 'steady-daily-log-2026-11-01_to_2026-11-30.csv');
  assert.equal(rangeFileName('weigh-ins', { from: '2026-12-01', to: '2026-12-01' }), 'steady-weigh-ins-2026-12-01_to_2026-12-01.csv');
});

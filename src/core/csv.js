// CSV export. Cells that start with = + - @ (or tab/CR) are prefixed with an
// apostrophe so Excel/Sheets can't run user-typed text as a formula
// ("CSV injection"). Numbers are written as-is.

import { score, hasData } from './habits.js';
import { sleepHours } from './sleep.js';
import { MEAL_KEYS } from './schema.js';
import { dayCalories } from './calories.js';
import { addDays, isISODate } from './dates.js';

export function csvCell(value) {
  if (value == null) return '';
  let s = typeof value === 'string' && /^[=+\-@\t\r]/.test(value) ? `'${value}` : String(value);
  if (/[",\n\r]/.test(s)) s = `"${s.replace(/"/g, '""')}"`;
  return s;
}

export const toCSV = (rows) => `${rows.map((r) => r.map(csvCell).join(',')).join('\n')}\n`;

/* ---------- exporting just a period ---------- */

/** Is `date` inside the range, ends included? A missing end means no limit. ISO dates compare correctly as text. */
export const inRange = (date, { from, to } = {}) => (!from || date >= from) && (!to || date <= to);

/** Quick ranges offered in the export sheet. */
export const RANGE_PRESETS = [
  { id: 'week', label: 'Last 7 days' },
  { id: 'month', label: 'Last 30 days' },
  { id: 'thisMonth', label: 'This month' },
  { id: 'lastMonth', label: 'Last month' },
  { id: 'all', label: 'Everything' },
];

/** First and last date that has anything logged (days with data, or weigh-ins), or null if nothing is. */
export function dataSpan(data) {
  const dates = [...Object.keys(data.days).filter((d) => hasData(data.days[d])), ...data.weights.map((w) => w.date)].sort();
  return dates.length ? { first: dates[0], last: dates[dates.length - 1] } : null;
}

/** The { from, to } for a preset, counted back from today (so "last 7 days" is today and the six before it). */
export function presetRange(id, todayISO, data) {
  const monthStart = `${todayISO.slice(0, 8)}01`;
  switch (id) {
    case 'week': return { from: addDays(todayISO, -6), to: todayISO };
    case 'month': return { from: addDays(todayISO, -29), to: todayISO };
    case 'thisMonth': return { from: monthStart, to: todayISO };
    case 'lastMonth': { const end = addDays(monthStart, -1); return { from: `${end.slice(0, 8)}01`, to: end }; }
    case 'all': {
      const span = data ? dataSpan(data) : null;
      return { from: span ? span.first : todayISO, to: span && span.last > todayISO ? span.last : todayISO };
    }
    default: throw new Error(`Unknown range preset: ${id}`);
  }
}

/** A message if the range can't be used, else null. */
export function checkRange({ from, to } = {}) {
  if (!isISODate(from) || !isISODate(to)) return 'Pick both dates.';
  if (from > to) return 'The “From” date is after the “To” date.';
  return null;
}

/** How much a range would export: days that have entries, and weigh-ins. */
export function rangeCounts(data, range) {
  return {
    days: Object.keys(data.days).filter((d) => inRange(d, range) && hasData(data.days[d])).length,
    weighIns: data.weights.filter((w) => inRange(w.date, range)).length,
  };
}

export const rangeFileName = (kind, { from, to }) => `steady-${kind}-${from}_to_${to}.csv`;

export function daysCSV(data, range = {}) {
  const habits = data.habits;
  const head = ['date', 'habits_done', 'habits_total'];
  for (const h of habits) {
    head.push(h.label);
    if (h.unit) head.push(`${h.label} (${h.unit})`);
  }
  head.push('bedtime', 'wake_time', 'sleep_hours', ...MEAL_KEYS, 'kcal_eaten_est', 'kcal_burned_est', 'note');

  const rows = [head];
  for (const date of Object.keys(data.days).sort()) {
    if (!inRange(date, range)) continue;
    const day = data.days[date];
    if (!hasData(day)) continue;
    const { done, total } = score(data, date);
    const row = [date, done, total];
    for (const h of habits) {
      row.push(day.checks?.[h.id] ? 1 : 0);
      if (h.unit) row.push(day.amounts?.[h.id]);
    }
    const hrs = sleepHours(day.sleep?.bed, day.sleep?.wake);
    row.push(day.sleep?.bed, day.sleep?.wake, hrs != null ? hrs.toFixed(2) : '');
    for (const k of MEAL_KEYS) row.push(day.food?.[k]);
    const c = dayCalories(data, date);
    row.push(c.eaten?.kcal, c.burn?.total);
    row.push(day.note);
    rows.push(row);
  }
  return toCSV(rows);
}

export function weightsCSV(data, range = {}) {
  return toCSV([
    ['date', 'weight_kg', `waist_${data.settings.waistUnit}`],
    ...data.weights.filter((w) => inRange(w.date, range)).map((w) => [w.date, w.kg, w.waist]),
  ]);
}

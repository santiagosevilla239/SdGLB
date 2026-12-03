export type DemandPoint = {
  day: string;
  branch: string;
  flavor: string;
  flavorId?: string;
  isDaireaux?: boolean;
  branchId?: string;
  netKg?: number;
  weighed?: number;
  series: 'requested' | 'opened' | 'shipped';
  count: number;
};

const calendar = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'America/Argentina/Buenos_Aires', year: 'numeric', month: '2-digit', day: '2-digit',
});

export function argentinaDay(timestamp: string | Date) {
  return calendar.format(new Date(timestamp));
}

export function periodKey(day: string, period: 'week' | 'month') {
  if (period === 'month') return day.slice(0, 7);
  const date = new Date(day + 'T00:00:00Z');
  date.setUTCDate(date.getUTCDate() - (date.getUTCDay() + 6) % 7);
  return date.toISOString().slice(0, 10);
}

export function demandSeries(points: DemandPoint[], period: 'week' | 'month', branch: string, flavor: string) {
  const rows = new Map<string, { period: string; requested: number; opened: number; shipped: number }>();
  for (const point of points) {
    if ((branch && point.branch !== branch) || (flavor && point.flavor !== flavor)) continue;
    const key = periodKey(point.day, period);
    const row = rows.get(key) ?? { period: key, requested: 0, opened: 0, shipped: 0 };
    row[point.series] += point.count;
    rows.set(key, row);
  }
  return [...rows.values()].sort((a, b) => a.period.localeCompare(b.period))
    .map(row => ({ ...row, demand: row.requested + row.opened }));
}

export const forecastWeeks = 4;

export type DispatchWeek = {
  week: string;
  branch: string;
  flavor: string;
  flavorId?: string;
  branchId?: string;
  shipped: number | null;
  trend: number | null;
  forecast: number | null;
};

function shiftWeek(day: string, weeks: number) {
  const date = new Date(day + 'T00:00:00Z');
  date.setUTCDate(date.getUTCDate() + weeks * 7);
  return date.toISOString().slice(0, 10);
}

export function isoWeekId(monday: string) {
  const thursday = new Date(monday + 'T00:00:00Z');
  thursday.setUTCDate(thursday.getUTCDate() + 3);
  const year = thursday.getUTCFullYear();
  const week = Math.ceil(((+thursday - Date.UTC(year, 0, 1)) / 86400000 + 1) / 7);
  return `${year}-S${String(week).padStart(2, '0')}`;
}

export function dispatchWeeks(points: DemandPoint[], today = argentinaDay(new Date())): DispatchWeek[] {
  const current = periodKey(today, 'week');
  const groups = new Map<string, { branch: string; flavor: string; flavorId?: string; branchId?: string; counts: Map<string, number> }>();
  for (const point of points) {
    if (point.series !== 'shipped') continue;
    const week = periodKey(point.day, 'week');
    if (week > current) continue;
    const key = JSON.stringify([point.branchId ?? point.branch, point.flavorId ?? point.flavor]);
    const group = groups.get(key) ?? { branch: point.branch, flavor: point.flavor, flavorId: point.flavorId, branchId: point.branchId, counts: new Map() };
    group.counts.set(week, (group.counts.get(week) ?? 0) + point.count);
    groups.set(key, group);
  }

  const rows: DispatchWeek[] = [];
  for (const { branch, flavor, flavorId, branchId, counts } of groups.values()) {
    const first = [...counts.keys()].sort()[0];
    let observedWeeks = 0;
    let level = 0;
    let slope = 0;
    let trend: number | null = null;
    for (let week = first; week < current; week = shiftWeek(week, 1)) {
      const shipped = counts.get(week) ?? 0;
      // The first recorded week may have started midway through the week.
      if (week !== first) {
        observedWeeks++;
        if (observedWeeks === 1) {
          level = shipped;
        } else if (observedWeeks === 2) {
          slope = shipped - level;
          level = shipped;
        } else {
          const previousLevel = level;
          level = 0.4 * shipped + 0.6 * (level + slope);
          slope = 0.2 * (level - previousLevel) + 0.8 * slope;
        }
        if (observedWeeks >= 4) trend = Math.max(0, level);
      }
      rows.push({ week, branch, flavor, flavorId, branchId, shipped, trend, forecast: null });
    }
    if (counts.has(current)) rows.push({ week: current, branch, flavor, flavorId, branchId, shipped: counts.get(current)!, trend: null, forecast: null });
    if (trend === null) continue;
    for (let ahead = 1; ahead <= forecastWeeks; ahead++) {
      rows.push({ week: shiftWeek(current, ahead), branch, flavor, flavorId, branchId, shipped: null, trend: null, forecast: Math.max(0, level + (ahead + 1) * slope) });
    }
  }

  return rows.sort((a, b) => a.week.localeCompare(b.week) || a.branch.localeCompare(b.branch) || a.flavor.localeCompare(b.flavor));
}

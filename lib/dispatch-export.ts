import { isoWeekId, periodKey, type DemandPoint, type DispatchWeek } from './factory-demand';

export const dispatchHeaders = [
  'Semana ISO', 'Inicio de semana', 'Código de sucursal', 'Sucursal',
  'Código de sabor', 'Sabor', 'Familia', 'Baldes despachados',
  'Kg netos medidos', 'Kg estimados', 'Kg totales despachados',
  'Promedio kg/balde', 'Baldes pesados del promedio', 'Origen del promedio',
  'Tendencia (baldes)', 'Pronóstico (baldes)', 'Pronóstico (kg)', 'Método', 'Fecha de corte',
];

export function dispatchExportRows(points: DemandPoint[], rows: DispatchWeek[], today: string) {
  const currentWeek = periodKey(today, 'week');
  const byFlavor = new Map<string, { kg: number; weighed: number }>();
  const byDispatch = new Map<string, { kg: number; weighed: number }>();
  const add = (map: typeof byFlavor, key: string, point: DemandPoint) => {
    const totals = map.get(key) ?? { kg: 0, weighed: 0 };
    totals.kg += point.netKg ?? 0;
    totals.weighed += point.weighed ?? 0;
    map.set(key, totals);
  };
  for (const point of points) {
    if (point.series !== 'shipped' || point.day > today) continue;
    const week = periodKey(point.day, 'week');
    const flavor = point.flavorId ?? point.flavor;
    add(byDispatch, JSON.stringify([week, point.branchId ?? point.branch, flavor]), point);
    if (week < currentWeek) add(byFlavor, flavor, point);
  }
  return rows.map(row => {
    const flavor = row.flavorId ?? row.flavor;
    const measured = byDispatch.get(JSON.stringify([row.week, row.branchId ?? row.branch, flavor]));
    const sample = byFlavor.get(flavor);
    const hasSample = !!sample?.weighed;
    const average = sample?.weighed ? sample.kg / sample.weighed : 5.5;
    const estimated = row.shipped === null ? null : (row.shipped - (measured?.weighed ?? 0)) * average;
    return [
      isoWeekId(row.week), row.week, row.branchId, row.branch, row.flavorId, row.flavor, null,
      row.shipped, measured?.weighed ? measured.kg : null, estimated,
      estimated === null ? null : (measured?.kg ?? 0) + estimated,
      average, sample?.weighed ?? 0, hasSample ? 'Pesajes de semanas cerradas' : 'Supuesto inicial',
      row.trend, row.forecast, row.forecast === null ? null : row.forecast * average,
      row.forecast === null ? null : 'Holt lineal', today,
    ];
  });
}

import type { AccessReportRow } from './report-csv';

/** AAAA-MM-DD vira DD/MM; AAAA-MM (período "Tudo") vira MM/AAAA. */
export const seriesLabel = (key: string): string => {
  const [year, month, day] = key.split('-');
  return day ? `${day}/${month}` : `${month}/${year}`;
};

/** Tamanho da barra, em % do maior valor. */
export const barSize = (value: number, max: number): number => (max > 0 ? (value / max) * 100 : 0);

export const mostActive = (rows: AccessReportRow[], limit: number): AccessReportRow[] =>
  rows.filter(row => row.accessCount > 0)
    .sort((a, b) => b.accessCount - a.accessCount || a.name.localeCompare(b.name, 'pt-BR'))
    .slice(0, limit);

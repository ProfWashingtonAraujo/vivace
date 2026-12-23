export interface AccessReportRow {
  id: string;
  name: string;
  /** AAAA-MM-DD; vazio nos cadastros anteriores ao relatório. */
  registeredOn: string;
  accessUntil: string;
  /** Instante ISO da última entrada; vazio se nunca entrou. */
  lastAccess: string;
  accessCount: number;
}

export interface AccessReport {
  totals: { registered: number; active: number; ended: number; endingSoon: number };
  patients: AccessReportRow[];
  /** Por dia (AAAA-MM-DD) ou, em "Tudo", por mês (AAAA-MM). */
  series: { key: string; count: number }[];
}

export const reportDay = (day: string): string => (day ? day.split('-').reverse().join('/') : '—');

export const reportMoment = (moment: string): string => {
  if (!moment) return 'Nunca entrou';
  const parts = new Intl.DateTimeFormat('pt-BR', {
    timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
  }).formatToParts(new Date(moment));
  const part = (type: string) => parts.find(item => item.type === type)?.value ?? '';
  return `${part('day')}/${part('month')}/${part('year')} ${part('hour')}:${part('minute')}`;
};

// Nome começando com = + - @ viraria fórmula ao abrir na planilha.
const cell = (value: string): string => {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[;"\r\n']/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

// Ponto e vírgula e BOM: é o que o Excel em português abre direto, com acentos.
export const reportCsv = (rows: AccessReportRow[]): string => '\ufeff' + [
  ['Paciente', 'Cadastro', 'Prazo de acesso', 'Último acesso', 'Acessos'],
  ...rows.map(row => [cell(row.name), reportDay(row.registeredOn), row.accessUntil ? reportDay(row.accessUntil) : 'Sem prazo', reportMoment(row.lastAccess), String(row.accessCount)])
].map(line => line.join(';') + '\r\n').join('');

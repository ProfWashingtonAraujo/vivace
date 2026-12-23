// Prazo de acesso do paciente. O dia de hoje conta como o primeiro, e o ultimo dia vale
// inteiro. Datas como AAAA-MM-DD; '' e sem prazo.
export const ACCESS_ENDED_MESSAGE = 'Seu período de acesso terminou. Fale com a equipe.';
export const MAX_ACCESS_DAYS = 365;

const shift = (day, offset) => new Date(Date.parse(`${day}T12:00:00Z`) + offset * 86_400_000).toISOString().slice(0, 10);

export const validAccessDays = days => days === null || (Number.isInteger(days) && days >= 1 && days <= MAX_ACCESS_DAYS);

export const accessUntil = (days, today) => (days === null ? '' : shift(today, days - 1));

export const dayBefore = day => shift(day, -1);

export const dayAfter = (day, offset) => shift(day, offset);

// Serie do relatorio. counts: [{ key, count }] por dia (AAAA-MM-DD) ou, com days null, por mes
// (AAAA-MM). Preenche com zero os pontos sem acesso.
export const accessSeries = (counts, { days, today }) => {
  const byKey = new Map(counts.map(item => [item.key, item.count]));
  let keys = [];
  if (days === null) {
    const first = [...byKey.keys()].sort()[0];
    for (let month = first; month && month <= today.slice(0, 7); month = shift(`${month}-28`, 7).slice(0, 7)) keys.push(month);
  } else {
    keys = Array.from({ length: days }, (_, index) => shift(today, index + 1 - days));
  }
  return keys.map(key => ({ key, count: byKey.get(key) ?? 0 }));
};

export const accessEnded = (until, today) => Boolean(until) && until < today;

export const validateAccess = input => {
  const body = input && typeof input === 'object' && !Array.isArray(input) ? input : {};
  if (body.ended === true) return body.days === undefined ? { ok: true, ended: true } : { ok: false };
  return body.days !== undefined && validAccessDays(body.days) ? { ok: true, days: body.days } : { ok: false };
};

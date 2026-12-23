// Prazo de acesso do paciente. O dia de hoje conta como o primeiro, e o ultimo dia vale
// inteiro. Datas como AAAA-MM-DD; '' e sem prazo.
export const ACCESS_ENDED_MESSAGE = 'Seu período de acesso terminou. Fale com a equipe.';
export const MAX_ACCESS_DAYS = 365;

const shift = (day, offset) => new Date(Date.parse(`${day}T12:00:00Z`) + offset * 86_400_000).toISOString().slice(0, 10);

export const validAccessDays = days => days === null || (Number.isInteger(days) && days >= 1 && days <= MAX_ACCESS_DAYS);

export const accessUntil = (days, today) => (days === null ? '' : shift(today, days - 1));

export const dayBefore = day => shift(day, -1);

export const accessEnded = (until, today) => Boolean(until) && until < today;

export const validateAccess = input => {
  const body = input && typeof input === 'object' && !Array.isArray(input) ? input : {};
  if (body.ended === true) return body.days === undefined ? { ok: true, ended: true } : { ok: false };
  return body.days !== undefined && validAccessDays(body.days) ? { ok: true, days: body.days } : { ok: false };
};

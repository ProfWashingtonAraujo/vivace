import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { accessUntil, validateAccess } from '../lib/access.mjs';

describe('prazo de acesso', () => {
  it('o dia de hoje conta como o primeiro, atravessando mes e ano', () => {
    assert.equal(accessUntil(1, '2026-12-23'), '2026-12-23');
    assert.equal(accessUntil(3, '2026-12-23'), '2026-12-25');
    assert.equal(accessUntil(10, '2026-12-30'), '2027-01-08');
    assert.equal(accessUntil(null, '2026-12-23'), '');
  });

  it('aceita dias de 1 a 365, sem prazo (null) ou encerrar; recusa o resto', () => {
    assert.deepEqual(validateAccess({ days: 5 }), { ok: true, days: 5 });
    assert.deepEqual(validateAccess({ days: null }), { ok: true, days: null });
    assert.deepEqual(validateAccess({ ended: true }), { ok: true, ended: true });
    for (const body of [{}, { days: 0 }, { days: 366 }, { days: 2.5 }, { days: '3' }, { ended: false }, { ended: true, days: 3 }, null]) {
      assert.equal(validateAccess(body).ok, false, JSON.stringify(body));
    }
  });
});

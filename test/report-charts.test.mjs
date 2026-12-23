import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { accessSeries } from '../lib/access.mjs';
import { seriesLabel, barSize, mostActive } from '../src/app/report-charts.ts';

describe('serie de acessos', () => {
  it('7 dias: um ponto por dia, com zero nos dias sem acesso', () => {
    const series = accessSeries([{ key: '2026-12-22', count: 3 }, { key: '2026-12-10', count: 9 }], { days: 7, today: '2026-12-23' });
    assert.deepEqual(series.map(point => point.key), ['2026-12-17', '2026-12-18', '2026-12-19', '2026-12-20', '2026-12-21', '2026-12-22', '2026-12-23']);
    assert.deepEqual(series.map(point => point.count), [0, 0, 0, 0, 0, 3, 0]);
  });
  it('tudo: um ponto por mes, do primeiro acesso ate hoje, atravessando o ano', () => {
    const series = accessSeries([{ key: '2026-11', count: 2 }, { key: '2027-01', count: 1 }], { days: null, today: '2027-02-03' });
    assert.deepEqual(series, [{ key: '2026-11', count: 2 }, { key: '2026-12', count: 0 }, { key: '2027-01', count: 1 }, { key: '2027-02', count: 0 }]);
  });
  it('tudo sem nenhum acesso: serie vazia', () => {
    assert.deepEqual(accessSeries([], { days: null, today: '2026-12-23' }), []);
  });
});

describe('graficos do relatorio', () => {
  it('rotula dia e mes', () => {
    assert.equal(seriesLabel('2026-12-07'), '07/12');
    assert.equal(seriesLabel('2027-01'), '01/2027');
  });
  it('barra proporcional ao maior valor, sem dividir por zero', () => {
    assert.equal(barSize(5, 10), 50);
    assert.equal(barSize(0, 0), 0);
  });
  it('lista quem mais entrou, sem quem nao entrou, com limite e ordem estavel por nome', () => {
    const rows = [['Caio', 1], ['Bia', 4], ['Ana', 1], ['Davi', 0]].map(([name, accessCount]) => ({ name, accessCount }));
    assert.deepEqual(mostActive(rows, 2).map(row => row.name), ['Bia', 'Ana']);
    assert.deepEqual(mostActive(rows, 10).map(row => row.name), ['Bia', 'Ana', 'Caio']);
  });
});

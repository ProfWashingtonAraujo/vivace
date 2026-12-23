import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { reportCsv } from '../src/app/report-csv.ts';

describe('planilha do relatorio de acessos', () => {
  const row = { id: 'p', name: 'Ana; "Nina"', registeredOn: '2026-12-23', accessUntil: '', lastAccess: '2026-12-23T12:05:00.000Z', accessCount: 2 };

  it('separa por ponto e virgula, escapa aspas e usa data e hora de Sao Paulo', () => {
    assert.equal(reportCsv([row]), '\ufeffPaciente;Cadastro;Prazo de acesso;Último acesso;Acessos\r\n"Ana; ""Nina""";23/12/2026;Sem prazo;23/12/2026 09:05;2\r\n');
  });

  it('nome que comeca como formula nao vira formula na planilha', () => {
    for (const name of ['=1+1', '+a', '-a', '@a']) assert.ok(reportCsv([{ ...row, name }]).includes(`"'${name}"`), name);
  });

  it('quem nunca entrou e cadastro antigo aparecem sem data', () => {
    assert.ok(reportCsv([{ ...row, registeredOn: '', lastAccess: '', accessCount: 0 }]).includes(';—;Sem prazo;Nunca entrou;0'));
  });
});

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { evolutionFileName, evolutionHtml } from '../src/app/evolution-print.ts';

const patient = {
  name: 'Ana <Souza>', age: 47, procedure: 'Mastopexia', surgeryDate: '2026-12-22', hospital: 'Hospital Santo Antonio',
  surgeon: 'Rafaely Carvalho (COREN 1)', surgeonName: 'Dra. Helena', cpf: '111.111.111-11', surgeonPhone: '88900001111'
};
const signer = { name: 'Rafaely Carvalho', crmCoren: 'COREN-CE 079.963' };
const notes = [
  { id: 'n2', author: 'Rafaely', date: '25/12/2026 09:00', text: 'segunda' },
  { id: 'n1', author: 'Rafaely', date: '24/12/2026 10:33', text: 'primeira\nPA: 107/77 <script>' }
];

describe('documento de evolucao clinica', () => {
  const html = evolutionHtml(patient, notes, signer);

  it('traz paciente, cirurgia, cirurgiao e assinatura', () => {
    for (const piece of ['47 anos', 'Mastopexia', '22/12/2026', 'Hospital Santo Antonio', 'Dra. Helena', 'Rafaely Carvalho · COREN-CE 079.963']) assert.ok(html.includes(piece), piece);
  });
  it('ordena da mais antiga para a mais recente', () => assert.ok(html.indexOf('primeira') < html.indexOf('segunda')));
  it('o texto digitado nunca vira marcacao', () => {
    assert.ok(html.includes('Ana &lt;Souza&gt;') && html.includes('&lt;script&gt;') && !html.includes('<script>'));
  });
  it('nao leva CPF nem telefone', () => assert.ok(!html.includes('111.111') && !html.includes('88900001111')));
  it('sem cirurgiao informado usa quem acompanha', () => {
    assert.ok(evolutionHtml({ ...patient, surgeonName: undefined }, notes, signer).includes('Rafaely Carvalho (COREN 1)'));
  });
  it('nome de arquivo sem caracteres proibidos', () => {
    assert.equal(evolutionFileName('Ana / "Souza"', '2026-12-24'), 'Evolucao - Ana Souza - 2026-12-24');
  });
});

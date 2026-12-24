import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { patientFormProblem } from '../src/app/patient-form-problem.ts';

const ok = {
  username: 'ana', name: 'Ana', age: 30, gender: 'Feminino', email: 'ana@email.com', phone: '8899', cpf: '000', procedure: 'Cirurgia',
  surgeryDate: '2026-12-22', dischargeDate: '2026-12-22', hospital: 'Hospital', password: 'senha-segura', passwordConfirmation: 'senha-segura'
};
const problem = (changes, options = {}) => patientFormProblem({ ...ok, ...changes }, { editing: false, accessDays: null, ...options });

describe('o que impede salvar o paciente', () => {
  it('cadastro completo: nada', () => assert.equal(problem({}), ''));
  it('diz quais campos faltam', () => {
    assert.equal(problem({ name: ' ', gender: '', age: NaN, surgeryDate: '' }), 'Preencha: Nome completo, Idade, Gênero, Data da cirurgia.');
  });
  it('senha e confirmacao diferentes, ou curta', () => {
    assert.equal(problem({ passwordConfirmation: 'senha-segur' }), 'A senha e a confirmação não coincidem.');
    assert.equal(problem({ password: '123', passwordConfirmation: '123' }), 'A senha deve ter pelo menos 8 caracteres.');
  });
  it('senha obrigatoria no cadastro novo e opcional na edicao', () => {
    const empty = { password: '', passwordConfirmation: '' };
    assert.equal(problem(empty), 'Preencha: Senha, Confirmar senha.');
    assert.equal(problem(empty, { editing: true }), '');
  });
  it('usuario obrigatorio so no cadastro novo, e no formato certo', () => {
    assert.equal(problem({ username: '' }), 'Preencha: Nome de usuário.');
    assert.equal(problem({ username: '', password: '', passwordConfirmation: '' }, { editing: true }), '');
    assert.equal(problem({ username: 'ana maria' }), 'O nome de usuário usa de 3 a 30 letras sem acento, números, ponto, hífen ou sublinhado.');
    assert.equal(problem({ username: 'Ana.M' }), '');
  });
  it('e-mail sem formato valido', () => assert.equal(problem({ email: 'ana@' }), 'Confira o e-mail do paciente.'));
  it('quantidade de dias invalida', () => {
    for (const accessDays of [0, 366, NaN, 1.5]) assert.equal(problem({}, { accessDays }), 'Informe uma quantidade de dias entre 1 e 365.');
    assert.equal(problem({}, { accessDays: 3 }), '');
  });
});

interface PatientFormValues {
  username: string; name: string; age: number; gender: string; email: string; phone: string; cpf: string; procedure: string;
  surgeryDate: string; dischargeDate: string; hospital: string; password: string; passwordConfirmation: string;
}

const LABELS: [keyof PatientFormValues, string][] = [
  ['name', 'Nome completo'], ['cpf', 'CPF'], ['age', 'Idade'], ['gender', 'Gênero'], ['procedure', 'Procedimento'],
  ['hospital', 'Hospital'], ['surgeryDate', 'Data da cirurgia'], ['dischargeDate', 'Data da alta'],
  ['email', 'E-mail'], ['phone', 'Telefone'], ['password', 'Senha'], ['passwordConfirmation', 'Confirmar senha'],
  ['username', 'Nome de usuário']
];

/** O que impede salvar, em uma frase; vazio quando está tudo certo. accessDays null é sem prazo. */
export const patientFormProblem = (
  model: PatientFormValues,
  { editing, accessDays }: { editing: boolean; accessDays: number | null }
): string => {
  const keepsPassword = editing && !model.password && !model.passwordConfirmation;
  const missing = LABELS.filter(([key]) => {
    if (keepsPassword && (key === 'password' || key === 'passwordConfirmation')) return false;
    if (editing && key === 'username') return false;
    const value = model[key];
    return typeof value === 'number' ? !Number.isFinite(value) : !value?.trim();
  });
  if (missing.length) return `Preencha: ${missing.map(([, label]) => label).join(', ')}.`;
  if (model.username.trim() && !/^[a-z0-9._-]{3,30}$/i.test(model.username.trim())) return 'O nome de usuário usa de 3 a 30 letras sem acento, números, ponto, hífen ou sublinhado.';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(model.email.trim())) return 'Confira o e-mail do paciente.';
  if (!keepsPassword && model.password.length < 8) return 'A senha deve ter pelo menos 8 caracteres.';
  if (!keepsPassword && model.password !== model.passwordConfirmation) return 'A senha e a confirmação não coincidem.';
  if (accessDays !== null && !(Number.isInteger(accessDays) && accessDays >= 1 && accessDays <= 365)) return 'Informe uma quantidade de dias entre 1 e 365.';
  return '';
};

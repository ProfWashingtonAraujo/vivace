import type { Patient } from '../types';

type ClinicalNote = Patient['clinicalNotes'][number];

type Sheet = Pick<Patient, 'name' | 'age' | 'procedure' | 'surgeryDate' | 'hospital' | 'surgeon' | 'surgeonName'>;
export interface Signer { name: string; crmCoren: string }

const escape = (value: string): string =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const day = (value: string): string => (value ? value.split('-').reverse().join('/') : 'Não informada');

/** Documento para o médico. notes vem da mais nova para a mais antiga, como no prontuário. */
export const evolutionHtml = (patient: Sheet, notes: ClinicalNote[], signer: Signer): string => {
  const fields: [string, string][] = [
    ['Paciente', `${patient.name}, ${patient.age} anos`],
    ['Cirurgia', patient.procedure],
    ['Data', [day(patient.surgeryDate), patient.hospital].filter(Boolean).join(' · ')],
    ['Cirurgião', patient.surgeonName || patient.surgeon]
  ];
  return `<h1>VIVACE · Evolução clínica</h1>
<dl>${fields.map(([label, value]) => `<dt>${label}</dt><dd>${escape(value)}</dd>`).join('')}</dl>
${[...notes].reverse().map(note => `<article><h2>${escape(note.date)} · ${escape(note.author)}</h2><p>${escape(note.text)}</p></article>`).join('\n')}
<footer>${escape([signer.name, signer.crmCoren].filter(Boolean).join(' · '))}</footer>`;
};

/** Vira o nome sugerido em "Salvar como PDF". */
export const evolutionFileName = (patientName: string, today: string): string =>
  `Evolucao - ${patientName.replace(/[\\/:*?"<>|]/g, '').replace(/\s+/g, ' ').trim()} - ${today}`;

export const printEvolution = (html: string, fileName: string): void => {
  document.getElementById('print-area')?.remove();
  const area = document.createElement('div');
  area.id = 'print-area';
  area.innerHTML = html;
  document.body.append(area);
  const title = document.title;
  document.title = fileName;
  window.addEventListener('afterprint', () => {
    area.remove();
    document.title = title;
  }, { once: true });
  window.print();
};

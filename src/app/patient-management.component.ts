import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { form, FormField, required, submit } from '@angular/forms/signals';
import { AlertSeverity, Patient } from '../types';
import { patientFormProblem } from './patient-form-problem';
import { VivaceService } from './vivace.service';

interface PatientFormModel {
  username: string;
  name: string;
  age: number;
  gender: string;
  email: string;
  phone: string;
  cpf: string;
  procedure: string;
  surgeryDate: string;
  dischargeDate: string;
  hospital: string;
  surgeonName: string;
  surgeonPhone: string;
  password: string;
  passwordConfirmation: string;
}

@Component({
  selector: 'vivace-patient-management',
  standalone: true,
  imports: [FormField, NgTemplateOutlet],
  templateUrl: './patient-management.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class PatientManagementComponent {
  readonly vivace = inject(VivaceService);
  readonly feedbackMessage = signal('');
  readonly feedbackError = signal(false);
  readonly editingPatientId = signal<string | null>(null);
  private editingPatientVersion?: number;
  readonly formOpen = signal(false);
  readonly showPassword = signal(false);
  readonly searchQuery = signal('');
  readonly filteredPatients = computed(() => {
    const query = this.searchQuery().trim().toLowerCase();
    const list = this.vivace.patients();
    return query
      ? list.filter(item => [item.name, item.username, item.procedure, item.hospital, item.cpf, item.email, item.phone].some(value => (value ?? '').toLowerCase().includes(query)))
      : list;
  });
  // Prazo de acesso escolhido no cadastro: '' (sem prazo), '3', '5', '10' ou 'outro'.
  readonly accessChoice = signal('');
  readonly accessOtherDays = signal(15);
  private readonly chosenAccessDays = computed(() => {
    const choice = this.accessChoice();
    if (this.editingPatientId() || choice === '') return null;
    return choice === 'outro' ? this.accessOtherDays() : Number(choice);
  });
  readonly saveAttempted = signal(false);
  /** Depois da primeira tentativa, acompanha o que ainda falta, junto do botão. */
  readonly formProblem = computed(() => this.saveAttempted()
    ? patientFormProblem(this.patientModel(), { editing: Boolean(this.editingPatientId()), accessDays: this.chosenAccessDays() })
    : '');
  readonly patientAvatar = signal('');
  readonly processingAvatar = signal(false);
  readonly avatarError = signal('');
  readonly patientModel = signal<PatientFormModel>(this.emptyPatient());
  readonly patientForm = form(this.patientModel, path => {
    required(path.name);
    required(path.age);
    required(path.gender);
    required(path.email);
    required(path.phone);
    required(path.cpf);
    required(path.procedure);
    required(path.surgeryDate);
    required(path.dischargeDate);
    required(path.hospital);
  });

  savePatient(event: Event): void {
    event.preventDefault();
    this.saveAttempted.set(true);
    if (this.formProblem()) return;
    const accessDays = this.chosenAccessDays();
    void submit(this.patientForm, async () => {
      const editingId = this.editingPatientId();
      const { passwordConfirmation: _, ...patient } = this.patientModel();
      const saved = editingId
        ? await this.vivace.updatePatientRegistration(editingId, patient, this.patientAvatar(), this.editingPatientVersion)
        : await this.vivace.addPatient(patient, this.patientAvatar(), accessDays);
      if (!saved) return; // o aviso do motivo vem do serviço; o formulário fica aberto
      this.cancelPatientEdit();
      this.showFeedback(editingId ? 'Paciente atualizado com sucesso.' : 'Paciente cadastrado com sucesso.');
    });
  }

  startNewPatient(): void {
    this.cancelPatientEdit();
    this.formOpen.set(true);
  }

  accessLabel(until: string): string {
    const [year, month, day] = until.split('-');
    return this.accessEnded(until) ? 'Acesso encerrado' : `Acesso até ${day}/${month}/${year}`;
  }

  accessEnded(until: string): boolean {
    return until < new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
  }

  async renewAccess(patient: Patient, select: HTMLSelectElement): Promise<void> {
    const choice = select.value;
    select.value = 'renovar';
    let other = 0;
    if (choice === 'outro') {
      const answer = window.prompt(`Liberar o acesso de ${patient.name} por quantos dias, contando hoje?`);
      if (answer === null) return;
      other = Number(answer);
    }
    const days = this.daysFrom(choice, other);
    if (days === undefined) return;
    if (await this.vivace.setPatientAccess(patient.id, days)) {
      this.showFeedback(days === null ? 'Acesso liberado sem prazo.' : `Acesso liberado por ${days} ${days === 1 ? 'dia' : 'dias'}, contando hoje.`);
    }
  }

  async endAccess(patient: Patient): Promise<void> {
    if (!window.confirm(`Encerrar agora o acesso de ${patient.name}? O cadastro e o histórico são mantidos.`)) return;
    if (await this.vivace.setPatientAccess(patient.id, 'end')) this.showFeedback('Acesso encerrado.');
  }

  // null é sem prazo; undefined é quantidade inválida (já avisada).
  private daysFrom(choice: string, other: number): number | null | undefined {
    if (choice === '') return null;
    const days = choice === 'outro' ? other : Number(choice);
    if (Number.isInteger(days) && days >= 1 && days <= 365) return days;
    this.showFeedback('Informe uma quantidade de dias entre 1 e 365.', true);
    return undefined;
  }

  statusLabel(status: AlertSeverity): string {
    return status === 'critico' ? 'Alerta crítico' : status === 'atencao' ? 'Atenção' : 'Estável';
  }

  statusClasses(status: AlertSeverity): string {
    return status === 'critico' ? 'bg-[#FFE5E0] text-[#C2412D]' : status === 'atencao' ? 'bg-[#FEF3C7] text-[#92400E]' : 'bg-[#D1FAE5] text-[#065F46]';
  }

  editPatient(patient: Patient): void {
    this.saveAttempted.set(false);
    this.showPassword.set(false);
    this.formOpen.set(true);
    this.editingPatientId.set(patient.id);
    this.editingPatientVersion = patient.version;
    this.patientModel.set({
      username: patient.username ?? '',
      name: patient.name,
      age: patient.age,
      gender: patient.gender,
      email: patient.email,
      phone: patient.phone,
      cpf: patient.cpf,
      procedure: patient.procedure,
      surgeryDate: patient.surgeryDate,
      dischargeDate: patient.dischargeDate,
      hospital: patient.hospital,
      surgeonName: patient.surgeonName ?? '',
      surgeonPhone: patient.surgeonPhone ?? '',
      password: '',
      passwordConfirmation: ''
    });
    this.patientAvatar.set(patient.avatar);
    this.avatarError.set('');
  }

  cancelPatientEdit(): void {
    this.formOpen.set(false);
    this.saveAttempted.set(false);
    this.showPassword.set(false);
    this.editingPatientId.set(null);
    this.patientModel.set(this.emptyPatient());
    this.accessChoice.set('');
    this.accessOtherDays.set(15);
    this.patientAvatar.set('');
    this.avatarError.set('');
  }

  async selectAvatar(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;

    this.avatarError.set('');
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      this.avatarError.set('Escolha uma imagem JPEG, PNG ou WebP.');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      this.avatarError.set('A foto deve ter no máximo 5 MB.');
      return;
    }

    this.processingAvatar.set(true);
    try {
      this.patientAvatar.set(await this.compressAvatar(file));
    } catch {
      this.avatarError.set('Não foi possível processar a foto. Tente outra imagem.');
    } finally {
      this.processingAvatar.set(false);
    }
  }

  async deletePatient(patient: Patient): Promise<void> {
    if (!window.confirm(`Excluir o cadastro de ${patient.name}?`)) return;
    if (!await this.vivace.deletePatient(patient.id, patient.version)) return;
    if (this.editingPatientId() === patient.id) this.cancelPatientEdit();
    this.showFeedback('Paciente excluído com sucesso.');
  }

  private showFeedback(message: string, error = false): void {
    this.feedbackMessage.set(message);
    this.feedbackError.set(error);
    window.setTimeout(() => this.feedbackMessage.set(''), 3000);
  }

  private emptyPatient(): PatientFormModel {
    return {
      username: '', name: '', age: 18, gender: '', email: '', phone: '', cpf: '', procedure: '',
      surgeryDate: '', dischargeDate: '', hospital: '', surgeonName: '', surgeonPhone: '', password: '', passwordConfirmation: ''
    };
  }

  private compressAvatar(file: File): Promise<string> {
    return new Promise((resolve, reject) => {
      const image = new Image();
      const source = URL.createObjectURL(file);
      image.onload = () => {
        const size = Math.min(image.width, image.height);
        const canvas = document.createElement('canvas');
        canvas.width = 512;
        canvas.height = 512;
        const context = canvas.getContext('2d');
        if (!context) {
          URL.revokeObjectURL(source);
          reject(new Error('Canvas unavailable'));
          return;
        }
        context.drawImage(image, (image.width - size) / 2, (image.height - size) / 2, size, size, 0, 0, 512, 512);
        URL.revokeObjectURL(source);
        resolve(canvas.toDataURL('image/jpeg', 0.82));
      };
      image.onerror = () => {
        URL.revokeObjectURL(source);
        reject(new Error('Invalid image'));
      };
      image.src = source;
    });
  }
}

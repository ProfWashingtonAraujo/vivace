export type UserRole = 'professional' | 'patient' | 'admin';

export type AlertSeverity = 'estavel' | 'atencao' | 'critico';

export interface TimelineEvent {
  id: string;
  date: string;
  dayLabel: string; // e.g. "D+0", "D+1", "D+3"
  title: string;
  description: string;
  author: string;
  type: 'cirurgia' | 'alta' | 'checkin' | 'curativo' | 'mensagem' | 'medicacao';
}

export interface WoundPhoto {
  id: string;
  date: string;
  dayLabel: string;
  imageUrl: string;
  patientNotes?: string;
  reviewedBy?: string;
  reviewedAt?: string;
  reviewStatus: 'pendente' | 'avaliado_adequado' | 'requer_atencao';
  reviewFeedback?: string;
}

export interface MedicationItem {
  /** Versão da linha no banco; sobe só quando o conteúdo muda. Preenchida pelo servidor. */
  version?: number;
  id: string;
  name: string;
  dose: string;
  frequency: string;
  purpose: string;
  times: string[]; // e.g. ["08:00", "16:00", "00:00"]
  instructions: string;
  takenToday: { [time: string]: boolean };
}

export interface DailyCheckIn {
  id: string;
  date: string;
  dayLabel: string;
  painLevel: number; // 0-10
  temperature: number; // °C
  spo2?: number | null; // % (opcional: nem todo paciente tem oxímetro)
  systolic?: number | null; // mmHg (opcional, vem junto com a diastólica)
  diastolic?: number | null;
  pulse?: number | null; // bpm (opcional)
  mobilityScore: 'repouso_absoluto' | 'caminha_pouco' | 'caminha_bem' | 'plena';
  symptoms: string[];
  notes?: string;
  mood: 'otimo' | 'bem' | 'desconfortavel' | 'preocupado' | 'com_dor';
  photoUploaded?: boolean;
}

export interface ChatMessage {
  id: string;
  sender: 'paciente' | 'equipe';
  senderName: string;
  timestamp: string;
  text: string;
  isRead: boolean;
}

export interface PostOpInstruction {
  /** Versão da linha no banco; sobe só quando o conteúdo muda. Preenchida pelo servidor. */
  version?: number;
  id: string;
  category: 'curativo' | 'alimentacao' | 'atividade' | 'higiene' | 'alerta' | 'medicacao';
  title: string;
  content: string;
  iconName: string;
  important?: boolean;
}

export interface Patient {
  /** Versão da linha no banco; sobe só quando o conteúdo muda. Preenchida pelo servidor. */
  version?: number;
  id: string;
  name: string;
  age: number;
  gender: string;
  avatar: string;
  email: string;
  password?: string;
  phone: string;
  cpf: string;
  procedure: string;
  surgeryDate: string;
  dischargeDate: string;
  /** Nome de usuário do portal. Ausente nos cadastros antigos. */
  username?: string;
  /** Último dia de acesso ao portal (AAAA-MM-DD). Ausente: sem prazo. */
  accessUntil?: string;
  hospital: string;
  surgeon: string;
  /** Cirurgião responsável, quando não é quem acompanha no sistema. */
  surgeonName?: string;
  /** Só a equipe recebe. */
  surgeonPhone?: string;
  anesthesiaType: string;
  allergies: string[];
  status: AlertSeverity;
  postOpDay: number;
  lastCheckInTime: string;
  currentPain: number;
  currentTemp: number;
  currentSpo2?: number | null;
  checkInReopened?: boolean;
  bloodPressure: string;
  heartRate: number;
  woundReviewPending: boolean;
  medicationAdherencePercent: number;
  emergencyContact: {
    name: string;
    phone: string;
    relationship: string;
  };
  timeline: TimelineEvent[];
  woundPhotos: WoundPhoto[];
  medications: MedicationItem[];
  checkIns: DailyCheckIn[];
  messages: ChatMessage[];
  instructions: PostOpInstruction[];
  clinicalNotes: {
    id: string;
    author: string;
    date: string;
    text: string;
  }[];
}

export interface ProfessionalUser {
  /** Versão da linha no banco; sobe só quando o conteúdo muda. Preenchida pelo servidor. */
  version?: number;
  id: string;
  name: string;
  role: string;
  crmCoren: string;
  avatar: string;
  email: string;
  password?: string;
  specialty: string;
}

export interface AdminUser {
  /** Versão da linha no banco; sobe só quando o conteúdo muda. Preenchida pelo servidor. */
  version?: number;
  id: string;
  name: string;
  /** Nome curto usado para entrar no painel de cadastros. */
  username: string;
  email: string;
  /** Super administrador: o único que cria e apaga administradores. */
  isSuper?: boolean;
  /** Foto: vazio (mostra a inicial), https ou imagem em data URL. */
  avatar?: string;
  password?: string;
}

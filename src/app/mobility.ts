import { DailyCheckIn } from '../types';

export const mobilityLabels: Record<DailyCheckIn['mobilityScore'], string> = {
  repouso_absoluto: 'Repouso absoluto',
  caminha_pouco: 'Caminhou pouco',
  caminha_bem: 'Caminhou bem',
  plena: 'Boa disposição'
};

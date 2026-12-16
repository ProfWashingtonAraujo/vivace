// Na Vercel a landing é a página inicial e o aplicativo mora em /entrar (ver vercel.json).
// A troca é feita depois do build para que o ng serve continue como está.
import { existsSync, renameSync } from 'node:fs';
import { join } from 'node:path';

export const arrangePages = dir => {
  const app = join(dir, 'index.html');
  const landing = join(dir, 'landing.html');
  // Conferir antes de renomear: sem a landing, o site ficaria sem página inicial.
  for (const file of [app, landing]) {
    if (!existsSync(file)) throw new Error(`vercel-pages: ${file} não existe no build`);
  }
  renameSync(app, join(dir, 'entrar.html'));
  renameSync(landing, app);
};

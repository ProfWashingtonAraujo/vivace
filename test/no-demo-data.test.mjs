// O app começava com os pacientes de demonstração e só os trocava quando a API
// respondia: a equipe via pessoas fictícias e, se a resposta falhasse, elas ficavam
// na tela como se fossem reais. Esta verificação impede os dados de exemplo de
// voltarem ao pacote do site.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'node:test';

const source = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'src');

describe('o site nao carrega dados de demonstracao', () => {
  it('nenhum arquivo do app importa os dados de exemplo', () => {
    for (const name of readdirSync(source, { recursive: true }).filter(file => file.endsWith('.ts'))) {
      const text = readFileSync(join(source, name), 'utf8');
      assert.ok(!/from '[^']*mockData'/.test(text), `${name} importa mockData`);
    }
  });
});

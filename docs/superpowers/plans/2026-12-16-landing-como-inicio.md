# Landing como página inicial: plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `/` abre a landing e `/entrar` abre o sistema, na Vercel.

**Architecture:** O build da Vercel, depois do `ng build`, renomeia em `dist/browser` o `index.html` do aplicativo para `entrar.html` e o `landing.html` para `index.html`. O `vercel.json` reescreve `/entrar` e redireciona `/landing.html`.

**Tech Stack:** Angular 21, Node (`node --test`), Vercel.

**Spec:** `docs/superpowers/specs/2026-12-16-landing-como-inicio-design.md`

## Global Constraints

- Visual da landing (fora o botão), tela de login, API e CSP não mudam.
- Texto do botão: `Entrar`.
- `ng serve` continua como hoje. Em desenvolvimento, `/` abre o sistema e a landing fica em `/landing.html`.
- Nada é enviado ao GitHub sem autorização (o push na `main` publica sozinho).

## Review Focus

- `/entrar/` com barra no final: a página carrega com estilos e scripts.
- Celular de 360px de largura: logo, Entrar e WhatsApp cabem no topo sem rolagem lateral.
- `/landing.html?utm_source=x` (link de campanha): chega em `/`.
- Quem marcou "Lembrar neste dispositivo": `/entrar` abre direto o painel.
- `landing.html` ausente no build: o build falha, em vez de publicar o site sem página inicial.

---

### Task 1: Páginas e endereços

**Files:**
- Create: `scripts/vercel-pages.mjs`, `test/vercel-pages.test.mjs`
- Modify: `scripts/build-vercel.mjs`, `vercel.json`, `index.html`

**Interfaces:**
- Produces: `arrangePages(dir: string): void`; endereço `/entrar`.

- [ ] **Step 1: Escrever os testes que falham** em `test/vercel-pages.test.mjs`, usando uma pasta temporária (`mkdtempSync`):

```js
test('a landing vira a inicial e o aplicativo vira entrar.html', () => {
  // dir com index.html = 'app' e landing.html = 'landing'
  arrangePages(dir);
  assert.equal(readFileSync(join(dir, 'index.html'), 'utf8'), 'landing');
  assert.equal(readFileSync(join(dir, 'entrar.html'), 'utf8'), 'app');
  assert.equal(existsSync(join(dir, 'landing.html')), false);
});
test('sem landing.html falha e não mexe no aplicativo', () => {
  // dir só com index.html = 'app'
  assert.throws(() => arrangePages(dir), /landing\.html/);
  assert.equal(readFileSync(join(dir, 'index.html'), 'utf8'), 'app');
});
test('vercel.json reescreve /entrar e redireciona /landing.html', () => {
  assert.deepEqual(config.rewrites, [{ source: '/entrar', destination: '/entrar.html' }]);
  assert.deepEqual(config.redirects, [{ source: '/landing.html', destination: '/', permanent: false }]);
});
test('o aplicativo resolve os arquivos a partir da raiz', () => {
  assert.match(readFileSync('index.html', 'utf8'), /<base href="\/"/);
});
```

- [ ] **Step 2:** `node --test test/vercel-pages.test.mjs`. Esperado: FALHA (módulo inexistente).
- [ ] **Step 3:** Implementar `arrangePages(dir)` em `scripts/vercel-pages.mjs` (conferir que os dois arquivos existem antes de renomear); chamar em `scripts/build-vercel.mjs` com `join(root, 'dist', 'browser')` só quando o `ng build` terminar com status 0; acrescentar `rewrites` e `redirects` ao `vercel.json`; pôr `<base href="/">` no `<head>` de `index.html`.
- [ ] **Step 4:** `node --test test/vercel-pages.test.mjs test/vercel-headers.test.mjs`. Esperado: PASSA.
- [ ] **Step 5:** `VIVACE_API_URL=https://vivace-api-94bq.onrender.com npm run build:vercel` (Git Bash). Esperado: `dist/browser` com `index.html` (landing) e `entrar.html`, sem `landing.html`.
- [ ] **Step 6: Commit** (arquivos desta tarefa, mais a spec e este plano).

### Task 2: Botão Entrar e links

**Files:**
- Modify: `public/landing.html`, `public/landing-hero.css`
- Test: `test/vercel-pages.test.mjs`

**Interfaces:**
- Consumes: endereço `/entrar` da Task 1.

- [ ] **Step 1: Escrever o teste que falha**

```js
test('a landing leva ao login pelo topo, pelo meio e pelo rodapé', () => {
  const html = readFileSync('public/landing.html', 'utf8');
  assert.equal(html.match(/href="\/entrar"/g)?.length, 3);
  assert.doesNotMatch(html, /href="\/"/);
});
```

- [ ] **Step 2:** `node --test test/vercel-pages.test.mjs`. Esperado: FALHA (0 em vez de 3).
- [ ] **Step 3:** Em `.vh-nav`, agrupar num `div.vh-actions` o novo link `Entrar` (`href="/entrar"`) e o botão do WhatsApp; Entrar é o secundário (contorno na cor `--ink`, mesma altura de 44px). Trocar os dois `href="/"` por `href="/entrar"`.
- [ ] **Step 4:** Rodar o teste. Esperado: PASSA.
- [ ] **Step 5:** Refazer o build do Step 5 da Task 1, servir `dist/browser` localmente e conferir o topo em 360px e 1280px.
- [ ] **Step 6: Commit.**

## Depois do push (só com autorização)

Em https://vivacee.vercel.app conferir `/`, `/entrar`, `/entrar/` e `/landing.html?utm_source=x`.

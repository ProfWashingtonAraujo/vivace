# Login de administrador por usuário: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Administradores entram somente com um nome de usuário.

**Architecture:** Coluna `admins.username` (migração 025) usada por `app_lookup_account`; validação em `lib/people.mjs`; campo no formulário do painel de cadastros.

**Tech Stack:** Node, PostgreSQL, Angular 21 Signal Forms.

**Spec:** docs/superpowers/specs/2026-12-22-usuario-administrador-design.md

## Global Constraints
- `username`: `^[a-z0-9._-]{3,30}$`, único; a entrada é convertida para minúsculas e sem espaços nas pontas.
- Migrações aplicadas não são editadas (checksum); só a 025 nova.
- Profissional e paciente não mudam.
- Testar só no banco local (`127.0.0.1:55432`). Sem push nem publicação.
- Manter o fim de linha que cada arquivo já tem.

## Review Focus
- Usuário digitado com maiúsculas ou espaços deve entrar.
- Banco que já tem admins (produção) recebe usuários sem colisão.
- Banco vazio: o bootstrap cria o admin com usuário `admin`.
- Usuário repetido responde 409 "Usuário já cadastrado", não "Identificador já usado".
- Admin editando só o nome não perde o usuário.

---

### Task 1: Banco, API e login

**Files:**
- Create: `db/migrations/025_admin_username.sql`
- Modify: `lib/people.mjs`, `db/store.mjs`, `db/aggregate.mjs`, `db/import-from-json.mjs`, `db/verify-parity.mjs`
- Test: `test/people.test.mjs`, `test/api.test.mjs`

**Interfaces:**
- Produces: `username: string` em `adminOf`, no corpo de `POST /api/admins` (obrigatório) e `PATCH /api/admins/:id` (opcional).

- [ ] **Step 1: Testes que falham.** Em `people.test.mjs`, `validateAdmin`: `{username:' Ana.Adm '}` vira `'ana.adm'`; `'ab'`, `'com espaco'`, `'a@b.com'` e ausência na criação dão `ok:false`; parcial `{username:'novo'}` devolve só ele. Em `api.test.mjs`: `login('admin')` e `login(' ADMIN ')` dão `role:'admin'`; `admin@vivace.med.br` e `Administrador` dão 401; `POST /api/admins` com usuário repetido dá 409 `Usuário já cadastrado`; `PATCH` só de `name` mantém `username`. Trocar os logins de admin existentes para `'admin'` e incluir `username` nos corpos de admin.
- [ ] **Step 2:** rodar `npm test` e ver falhar pelos novos casos.
- [ ] **Step 3: Migração.** Adiciona `username text`; preenche `adm-1` com `admin`, `washington@vivace.com.br` com `washington`, demais pela parte local do e-mail (minúsculas, só `[a-z0-9._-]`, completada até 3, numerada em colisão); `NOT NULL`, `CHECK`, índice único. Recria `app_lookup_account` (admin casa só por `a.username = w.value`; resto igual à 013, mesmo dono e grants) e `app_bootstrap_admin` (mesma assinatura da 021, grava `username 'admin'`). Definir `app.role`/`app.user_id` antes do UPDATE, como na 021.
- [ ] **Step 4: Código.** `validateAdmin` valida `username`; `people.admin.columns` e o INSERT incluem a coluna; `rethrowPatientError` trata constraint com `username`; `adminOf` devolve `username`; o import grava `admin.username ?? (index === 0 ? 'admin' : 'admin' + (index + 1))`; `verify-parity` ignora `username`.
- [ ] **Step 5:** `npm test` passa.

### Task 2: Tela

**Files:**
- Modify: `src/app/admin-dashboard.component.ts` e `.html`, `src/app/vivace.service.ts`, tipo `AdminUser`, `src/app/auth.component.html`, `README.md`

**Interfaces:**
- Consumes: `username` da Task 1.

- [ ] **Step 1:** campo "Usuário" no formulário de administrador (obrigatório, enviado em criar e editar); a lista mostra `usuário · e-mail`.
- [ ] **Step 2:** na aba Cadastros o placeholder continua `Ex.: admin`; atualizar a tabela de contas e as variáveis de bootstrap no README.
- [ ] **Step 3:** `npm run build` sem erros; no app local, `admin` entra e o e-mail é recusado.

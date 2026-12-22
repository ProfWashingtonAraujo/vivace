# Login de administrador por nome de usuário

## Objetivo
Administradores entram com um nome curto (ex.: `washington`), sem digitar e-mail. (Motivo presumido: praticidade no dia a dia.)

## Regras
- Todo administrador tem `username`, obrigatório e único (sem diferenciar maiúsculas), de 3 a 30 caracteres: letras minúsculas, números, ponto, hífen e sublinhado.
- Administrador entra **somente** com `username`. E-mail e nome completo deixam de autenticar essa conta.
- O e-mail continua no cadastro, como contato.
- Contas atuais: `adm-1` recebe `admin`; `washington@vivace.com.br` recebe `washington`. Outras recebem a parte do e-mail antes do `@`, ajustada ao formato e numerada se repetir.
- Equipe e paciente não mudam.

## Não objetivos
Separar o login por aba na API, mudar o login de profissionais ou pacientes, mudar senhas.

## Abordagens
1. **Coluna `username` em `admins`** (escolhida): explícita e editável na tela de cadastros.
2. Derivar o usuário do e-mail na hora do login: sem migração, mas muda junto com o e-mail e pode repetir.
3. Só usar o nome completo, que já funciona: não atende o pedido de um nome curto.

## Riscos
- Nomes como `admin` são fáceis de adivinhar e podem ser bloqueados por tentativas erradas (5 falhas, 15 minutos).
- Publicação: a API aplica a migração ao iniciar no Render, e o front é publicado pela Vercel. Entre os dois deploys, a tela antiga continua funcionando, porque envia o mesmo campo `username`.

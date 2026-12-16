# Landing como página inicial (aprovado em 2026-12-16)

## Intenção
Quem chega de fora conhece o aluguel das poltronas antes de ver um login.

## O que muda
- `/` abre a landing page.
- `/entrar` abre a tela de login, ou o painel para quem já está conectado.
- `/landing.html` redireciona para `/`, para não quebrar links já enviados.
- A landing ganha o botão **Entrar** no topo, ao lado do WhatsApp.
- "Entrar no Vivace" e "Área do paciente e da equipe" passam a apontar para `/entrar`.

## Não muda
O visual da landing (fora o botão), a tela de login, a API e a CSP.

## Efeito aceito
Quem salvou o endereço principal nos favoritos verá a landing e precisará clicar em **Entrar**.

## Abordagens
- **A (escolhida):** dois endereços, landing e aplicativo como páginas separadas. Mudança pequena.
- **B:** um endereço só, com o aplicativo mostrando a landing a visitantes. Exige reescrever a
  landing dentro do aplicativo e a deixa mais pesada.

## A cargo de quem implementa
Como o build nomeia os dois arquivos HTML. `ng serve` e o build da Vercel precisam funcionar.

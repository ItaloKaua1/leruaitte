# Registro de decisões (ADR)

Um ADR registra uma decisão que foi cara de tomar e seria cara de refazer. Serve para
responder "por que isso é assim?" meses depois, sem depender da memória de ninguém.

**Não documentamos tudo.** Um ADR se justifica quando a decisão (a) muda a forma do
sistema, (b) tinha alternativa defensável, ou (c) é difícil de reverter. Escolha de
nome de variável não entra. Escolha de tipo de chave primária entra.

## Formato

Arquivo `NNNN-titulo-em-kebab-case.md`, com estas seções e nada mais:

- **Status** — Proposto · Aceito · Substituído por NNNN · Revogado
- **Contexto** — a situação e as forças em jogo, sem a decisão ainda
- **Decisão** — o que foi decidido, em voz ativa
- **Alternativas** — o que foi descartado e por quê (a parte mais útil, depois)
- **Consequências** — o que ganhamos, o que perdemos, o que vigiar

ADR não se reescreve. Mudou de ideia? Novo ADR, e o antigo vira "Substituído por".
O histórico é o valor — um ADR editado até ficar certo não ensina nada.

## Decisões

| # | Decisão | Status |
| --- | --- | --- |
| [0001](0001-monolito-modular.md) | Monolito modular com módulos de domínio | Aceito |
| [0002](0002-identificadores-snowflake.md) | Identificadores snowflake em `BIGINT` | Aceito |
| [0003](0003-barramento-de-eventos.md) | Barramento de eventos atrás de interface | Aceito |
| [0004](0004-mensagens-particionadas.md) | `messages` particionada por `RANGE (id)` | Aceito |
| [0005](0005-autenticacao-jwt-refresh.md) | JWT curto + refresh opaco rotativo | Aceito |
| [0006](0006-protocolo-do-gateway.md) | Protocolo WebSocket próprio | Aceito |
| [0007](0007-idioma-do-codigo.md) | Código em inglês, produto em pt-BR | Aceito |

## Em aberto

Decisões reconhecidas e deliberadamente adiadas, com o gatilho que as reabre:

| Assunto | Gatilho |
| --- | --- |
| Onde hospedar | Quando houver data de primeira produção |
| SFU de voz (LiveKit, mediasoup, Janus) | Início da fase 2 |
| Storage de objetos para anexos | Quando anexo entrar no escopo |
| Biblioteca de estado do front | Antes da primeira tela com dados do servidor |
| Busca full-text dedicada | Quando `tsvector` parar de atender |

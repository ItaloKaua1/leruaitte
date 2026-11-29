# Documentação do Leruaitte

Plataforma de comunidades com conversa em texto e voz. Esta pasta é a fonte de verdade
sobre **como o sistema é construído e por quê**. O `CLAUDE.md` da raiz continua sendo a
fonte de verdade sobre **convenções de código e design system**.

## Arquitetura

| Documento | Responde |
| --- | --- |
| [01 — Visão geral](arquitetura/01-visao-geral.md) | Que peças existem, como se falam, quais princípios regem |
| [02 — Domínio](arquitetura/02-dominio.md) | Que conceitos existem e quais regras valem sobre eles |
| [03 — Modelo de dados](arquitetura/03-modelo-de-dados.md) | Tabelas, chaves, índices, o que cresce sem limite |
| [04 — Tempo real](arquitetura/04-tempo-real.md) | WebSocket, fan-out, presença, entrega e reconexão |
| [05 — API e contratos](arquitetura/05-api-e-contratos.md) | Formato de rota, erro, paginação, versionamento |
| [06 — Segurança](arquitetura/06-seguranca.md) | Autenticação, sessões, permissões, limites de uso |
| [07 — Escala e evolução](arquitetura/07-escala-e-evolucao.md) | Onde quebra primeiro e o que fazer em cada fase |
| [08 — Estrutura do código](arquitetura/08-estrutura-do-codigo.md) | Onde cada arquivo mora, no back e no front |

## Decisões

[Registro de decisões (ADR)](adr/README.md) — cada decisão relevante com contexto,
alternativas descartadas e consequências.

## Entrega

[Roadmap](roadmap.md) — fatias de entrega, da primeira à voz.

## Premissas desta direção

Decidido em 2026-11-29, revisável:

- **Natureza do projeto:** prática de engenharia de software. O objetivo é construir,
  testar e entender cada parte de um produto de ponta — não levar um produto ao mercado.
- **Horizonte de escala:** a arquitetura é **desenhada** para milhares de pessoas
  simultâneas; a operação não é **implementada** nesse nível.
- **Escopo do v1:** autenticação, comunidades, canais de texto em tempo real, presença.
  Voz (Varanda) é fase 2, mas já tem lugar reservado no desenho.
- **Hospedagem:** indefinida. Os documentos descrevem containers e dependências sem
  amarrar provedor; a escolha vira um ADR quando houver clareza.
- **Banco em desenvolvimento:** o Postgres do `docker-compose.yml`, não um servidor
  instalado na máquina. O ambiente é versionado junto com o código.

### Desenhar para escala sem construir para escala

Essa distinção organiza a pasta inteira, e não é meio-termo — é a parte difícil de
acertar.

**O que é desenho** (vale sempre, custa pouco): a escolha do tipo de ID, a tabela
particionada, a fronteira entre módulos, o barramento atrás de interface, o protocolo
com sequência e retomada. Essas decisões são quase impossíveis de reverter depois — e
tomá-las bem é justamente a habilidade que se está exercitando.

**O que é operação** (fica desenhado e não construído): PgBouncer, réplica de leitura,
particionamento do Redis, autoescalamento, backup com restauração testada. São
respostas a carga real. Implementar sem carga é cerimônia — e, pior, não ensina nada,
porque não há gargalo para observar.

Em cada documento, o que é operação está marcado por fase. **Fase 1 em diante é
material de leitura e referência, não lista de tarefas** — exceto quando você quiser
montar o cenário de propósito para ver o gargalo acontecer, que é um exercício legítimo
e o [roadmap](roadmap.md) reserva espaço para ele.

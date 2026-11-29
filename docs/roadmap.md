# Roadmap

Fatias verticais: cada uma atravessa banco, API e interface, e termina em algo que uma
pessoa consegue usar. Nenhuma fatia é "a semana do back-end".

A ordem não é negociável nas três primeiras — cada uma é pré-requisito da seguinte.

## Fatia 0 — Fundação

Nada visível. É a base de que todas as outras dependem, e é a única fatia que se
justifica sem entregar tela.

- `core/snowflake.py` — gerador, com `WORKER_ID` obrigatório fora de desenvolvimento
- `core/errors.py` — exceções de domínio e handler `problem+json`
- `core/logging.py` — log estruturado com `request_id`
- `core/permissions.py` — bitmask e cálculo efetivo, com tabela de casos no teste
- `modules/realtime/bus.py` — `EventBus` + `InMemoryEventBus`
- Estrutura `app/modules/` ([ADR 0001](adr/0001-monolito-modular.md)) e `CLAUDE.md`
  atualizado junto
- Primeira migração Alembic, com a DDL de particionamento escrita à mão

**Pronta quando:** `ruff check . && ruff format --check . && pytest` passa, o cálculo de
permissão tem tabela de casos verde, e `alembic upgrade head` cria o banco do zero numa
máquina limpa.

## Fatia 1 — Entrar

Uma pessoa cria conta, entra e volta no dia seguinte sem refazer login.

- `users`, `sessions` e os endpoints de `/auth`
- Rotação de refresh, com **a janela de carência para abas concorrentes**
  ([ADR 0005](adr/0005-autenticacao-jwt-refresh.md), ponto 1 do "vigiar")
- `GET`/`PATCH /users/me`
- Front: telas de cadastro e entrada, cliente HTTP com refresh automático no `401`
- Limite de uso em `/auth/login` e `/auth/register`

**Pronta quando:** dá para cadastrar, sair, voltar e continuar logado; e o teste de duas
abas renovando ao mesmo tempo não desloga ninguém.

## Fatia 2 — Ter um lugar

Comunidade existe, tem canais, e dá para convidar gente.

- `communities`, `memberships`, `roles`, `channel_groups`, `channels`, `invites`
- Criação de comunidade em uma transação: dono + `@todos` + `#boas-vindas` + `#papo-geral`
- Permissões aplicadas de verdade nas rotas
- Entrar por convite
- Front: barra de comunidades, barra lateral com grupos, criar comunidade e canal

**Pronta quando:** duas contas diferentes conseguem estar na mesma comunidade, e quem
não tem permissão recebe `404` onde o recurso não é visível, não `403`.

## Fatia 3 — Conversar

O produto passa a ser o produto. É a fatia mais pesada, e é onde a arquitetura é
cobrada.

- `messages` particionada, com `nonce` e deduplicação
- `GET`/`POST /channels/{id}/messages`, paginação por cursor
- `modules/realtime/gateway.py`: `HELLO` → `IDENTIFY` → `READY`, heartbeat, `SUBSCRIBE`
- `MESSAGE_CREATE` publicado no barramento e entregue
- `RESUME` com buffer local
- Front: lista com rolagem infinita, composição com envio otimista reconciliado pelo
  `nonce`, reconexão com jitter e recuo exponencial
- Contrapressão: fila de saída com teto, fechamento em `4008`

**Pronta quando:** dois navegadores no mesmo canal se veem em tempo real; derrubar o
servidor no meio da conversa não perde mensagem nem duplica; e o teste de reconexão
reconcilia pelo HTTP sem buraco.

**Atenção:** é aqui que a regra "o gateway é best-effort, o Postgres é a verdade" é
testada pela primeira vez. Se essa fatia sair com a entrega dependendo do evento, todo
o resto do desenho perde o sentido.

## Fatia 4 — Estar junto

O que diferencia conversa de caixa de entrada.

- Presença no Redis, com TTL e heartbeat; agregação de no máximo um evento por pessoa
  a cada 5s
- `typing:` com TTL de 8s
- `read_states` e contador de não lidas derivado
- Edição e exclusão de mensagem
- Front: indicadores de presença com **cor e forma** (`●` `◐` `⊖` `○`), não lidas,
  "fulano está digitando"

**Pronta quando:** nenhum estado de presença depende só de cor, e fechar o navegador
derruba a presença sozinho, por expiração — sem evento de saída limpo.

## Fatia 5 — Enxergar

A fatia que justifica todas as decisões anteriores: é onde o desenho encontra a
realidade e você descobre quais das suas previsões estavam erradas.

Não é "preparar para produção" — é **montar o aparato de medição e usar**.

- `RedisEventBus` ligado, **segunda réplica no ar** — o primeiro momento em que o
  barramento deixa de ser teoria ([ADR 0003](adr/0003-barramento-de-eventos.md))
- Métricas em `/metrics` e um painel com as cinco métricas-ouro
  ([07 — Escala](arquitetura/07-escala-e-evolucao.md))
- Log estruturado com `request_id` propagado do HTTP até o frame do gateway
- Job de criação de partição, rodando e observável
- Os [exercícios](arquitetura/07-escala-e-evolucao.md#exercícios) 1, 3 e 5 — pool,
  fan-out e varredura de partição

**Pronta quando:** você consegue apontar no painel onde o tempo foi gasto numa
requisição lenta, e os três exercícios estão com número anotado — previsão e medida,
lado a lado.

> Faça a previsão **por escrito, antes de medir**. O valor do exercício está na
> distância entre o que você esperava e o que aconteceu; sem o registro, essa distância
> some e fica só a sensação de que "deu certo".

**O que fica fora, de propósito:** backup com restauração testada, alertas, plantão,
autoescalamento. São disciplina de operação de produto, não de arquitetura — e o
[07](arquitetura/07-escala-e-evolucao.md#o-que-não-vale-implementar) explica o critério.

## Fase 2 — Depois do v1

Em ordem de valor percebido, não de facilidade:

| O quê | Observação |
| --- | --- |
| Varanda (voz) | SFU dedicado; sinalização pelo gateway, mídia fora da aplicação |
| Anexos | Storage de objetos + CDN; a tabela guarda só o ponteiro |
| Reações | Particionadas junto com `messages` |
| Busca | `tsvector` no Postgres primeiro; dedicado só se parar de atender |
| Mensagem direta | Repensar o modelo de canal sem comunidade |
| Notificação push | Exige service worker e decisão sobre o que notificar |

## Como medir que está indo bem

Em cada fatia, três perguntas:

1. **Dá para usar de ponta a ponta?** Se a resposta depende de rodar um `curl`, a fatia
   não acabou.
2. **O que quebraria com cem vezes mais gente?** Se não houver resposta, falta medir.
3. **Alguma fronteira do [ADR 0001](adr/0001-monolito-modular.md) foi violada?** Um
   `from app.modules.X.models import` dentro de outro módulo é dívida que só aparece na
   fase 2, quando for tarde.

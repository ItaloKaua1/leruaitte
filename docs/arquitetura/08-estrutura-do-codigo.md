# 08 — Estrutura do código

A estrutura do back-end abaixo substituiu a convenção anterior
(`app/api/<recurso>.py` com `models/` e `schemas/` paralelos) em 2026-11-29, pelo
[ADR 0001](../adr/0001-monolito-modular.md). O `CLAUDE.md` foi atualizado junto e é
quem vale no dia a dia; este documento explica o porquê.

## Back-end

```
leru-back/
  app/
    main.py                 cria o FastAPI, middlewares, registra o router v1
    core/
      config.py             Settings — única porta de entrada de configuração
      security.py           argon2 + JWT (já existe, não mexer)
      snowflake.py          gerador de id
      errors.py             exceções de domínio + handler problem+json
      logging.py            log estruturado, request_id
      permissions.py        bitmask e o cálculo efetivo
    db/
      base.py               DeclarativeBase + import de todo model
      session.py            engine, SessionLocal, get_db
    modules/
      identity/             User, Session, registro, login, refresh
      communities/          Community, Membership, Role, Invite
      channels/             ChannelGroup, Channel, PermissionOverride
      messages/             Message, ReadState
      realtime/
        protocol.py         opcodes, envelope, schemas dos eventos
        bus.py              EventBus (Protocol) + InMemory + Redis
        presence.py         presença e "digitando" no Redis
        gateway.py          o endpoint /gateway e o ciclo da conexão
    api/
      v1.py                 agrega os routers dos módulos sob /api/v1
      deps.py               dependências transversais (sessão atual, permissão)
  alembic/
  tests/
```

Cada módulo de domínio tem os mesmos quatro arquivos, sempre com o mesmo papel:

| Arquivo | Responsabilidade | Nunca |
| --- | --- | --- |
| `models.py` | Tabelas SQLAlchemy | Conhecer HTTP |
| `schemas.py` | Pydantic de entrada e saída | Ser o mesmo objeto do model |
| `service.py` | Regra de negócio, transações | Levantar `HTTPException` |
| `router.py` | `APIRouter`, status, validação | Conter regra de negócio |

### As quatro regras

1. **`router` não decide nada.** Ele traduz HTTP para chamada de serviço e serviço de
   volta para HTTP. Se há um `if` de regra de negócio num router, ele está no lugar
   errado.
2. **`service` não conhece HTTP.** Levanta exceção de domínio
   (`PermissionDenied`, `ChannelNotFound`); `core/errors.py` traduz para
   `problem+json`. É o que permite chamar o mesmo serviço a partir do gateway, que não
   tem requisição HTTP nenhuma.
3. **Módulo importa módulo pelo `service`, nunca pelo `models`.** `messages` chama
   `channels.service.get_channel_for_write(...)`; não faz `JOIN` em `channels` direto.
   Esta é a costura que torna a extração de um serviço possível — e a primeira a ser
   violada quando alguém tem pressa.
4. **Todo model novo é importado em `db/base.py`**, senão o `alembic --autogenerate`
   não enxerga a tabela. Regra que já está no `CLAUDE.md` e continua valendo.

### Por que não continuar com `app/api/<recurso>.py`

Funciona bem até o terceiro recurso. A partir daí, uma mudança em "mensagens" toca
`api/messages.py`, `models/message.py`, `schemas/message.py` e `services/message.py` —
quatro pastas distantes para um conceito só. Agrupar por domínio mantém junto o que
muda junto, e é o que torna "extrair o gateway" uma operação de mover pasta em vez de
uma arqueologia.

## Front-end

```
leru-front/src/
  main.tsx
  app/
    App.tsx               shell: barra de comunidades, lateral, conteúdo
    providers.tsx         query client, auth, gateway
    routes.tsx
  features/
    auth/                 telas de entrada, sessão, refresh
    communities/          criar, entrar, barra de comunidades
    channels/             barra lateral, grupos, criar canal
    messages/             lista, composição, envio otimista
    presence/             indicadores e estado próprio
  shared/
    api/
      client.ts           fetch + refresh automático no 401
      types.gen.ts        GERADO do OpenAPI — nunca editar à mão
    realtime/
      gateway.ts          conexão, heartbeat, resume, reconexão
      events.ts           tipos dos eventos
    ui/                   componentes do design system
    hooks/
  styles/
    tokens.css            fonte de verdade visual (já existe)
```

### As quatro regras

1. **`shared/ui` só usa token.** Nenhum hex, px solto, fonte ou raio literal dentro de
   componente — a regra do `CLAUDE.md`, aplicada estruturalmente. Se um componente
   precisa de valor que não existe em `tokens.css`, a conversa é sobre o design system,
   não sobre o componente.
2. **`features/` não conversa com `features/`.** O que é compartilhado sobe para
   `shared/`. Cruzamento entre features é como front vira bola de barbante.
3. **`types.gen.ts` é gerado**, não escrito. Tipo de API escrito à mão diverge do
   servidor em silêncio, e o erro aparece como dado faltando em produção.
4. **Estado do servidor e estado de UI são coisas diferentes.** Cache de dados do
   servidor com invalidação e refetch; estado de interface (canal aberto, modal) local.
   Misturar os dois num store global é o que produz a tela que não atualiza.

### Dependências propostas

Não instaladas. Precisam de decisão antes de entrar:

| O quê | Para quê | Alternativa |
| --- | --- | --- |
| TanStack Query | Cache do servidor, refetch, invalidação | `useEffect` + estado à mão |
| Zustand | Estado de UI e do gateway | Context API |
| React Router | Rotas | — |
| `openapi-typescript` | Gerar `types.gen.ts` | Escrever à mão (não recomendado) |

## Testes

| Camada | O que cobre | Como |
| --- | --- | --- |
| Unidade | Cálculo de permissão, snowflake, protocolo | Puro, sem banco |
| Serviço | Regra de negócio, transação | Postgres de teste, transação revertida |
| API | Contrato, status, formato de erro | `TestClient` com a fixture `client` |
| Gateway | Handshake, resume, assinatura, contrapressão | Cliente WS de teste |

Três coisas precisam de teste por tabela de casos, porque errar ali é silencioso e caro:

- **Cálculo de permissão** — cada combinação de cargo e sobrescrita;
- **Paginação por cursor** — `before`, `after`, vazio, limite, fronteira de partição;
- **Deduplicação por `nonce`** — reenvio simultâneo não pode criar duas mensagens.

Antes de considerar qualquer tarefa pronta, o que a CI roda:

```
# em leru-back/
ruff check . && ruff format --check . && pytest

# em leru-front/
npm run lint && npm run build
```

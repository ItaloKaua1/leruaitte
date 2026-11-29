# 03 — Modelo de dados

PostgreSQL 16. Esquema gerido por Alembic; o SQL abaixo é a intenção — o que vale é a
migração gerada a partir dos models SQLAlchemy.

## Regras transversais

- **Toda chave primária é `BIGINT` snowflake**, gerada na aplicação, nunca `SERIAL`.
  Ordenável no tempo, carrega o instante de criação, serve de cursor de paginação e não
  vaza contagem de registros. Ver [ADR 0002](../adr/0002-identificadores-snowflake.md).
- **Todo instante é `TIMESTAMPTZ`, sempre em UTC.** Fuso é apresentação; o banco não
  sabe de fuso de ninguém.
- **`created_at` não existe onde há snowflake.** A data sai do `id`. Guardar as duas
  coisas é guardar a mesma informação duas vezes e deixar as duas divergirem.
  Exceção: `updated_at`/`edited_at`, que são informação nova.
- **Exclusão é lógica onde a conversa depende do registro** (`User`, `Message`,
  `Community`) e física onde não depende (`Session`, `Invite`, `PermissionOverride`).
- **A integridade mora no banco.** Toda invariante do [domínio](02-dominio.md) que pode
  virar `UNIQUE`, `CHECK` ou `FOREIGN KEY` vira. Validação no Pydantic é mensagem de
  erro boa; constraint é garantia.

## Identidade

```sql
CREATE TABLE users (
    id              BIGINT PRIMARY KEY,
    email           TEXT NOT NULL,
    handle          TEXT NOT NULL,
    display_name    TEXT NOT NULL,
    password_hash   TEXT NOT NULL,
    avatar_url      TEXT,
    deactivated_at  TIMESTAMPTZ,
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT users_handle_format CHECK (handle ~ '^[a-z0-9_]{3,32}$'),
    CONSTRAINT users_display_name_len CHECK (char_length(display_name) BETWEEN 1 AND 64)
);

CREATE UNIQUE INDEX users_email_key ON users (lower(email));
CREATE UNIQUE INDEX users_handle_key ON users (handle);

CREATE TABLE sessions (
    id                  BIGINT PRIMARY KEY,
    user_id             BIGINT NOT NULL REFERENCES users ON DELETE CASCADE,
    refresh_token_hash  TEXT NOT NULL,
    user_agent          TEXT,
    ip                  INET,
    expires_at          TIMESTAMPTZ NOT NULL,
    revoked_at          TIMESTAMPTZ,
    last_used_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX sessions_refresh_key ON sessions (refresh_token_hash);
CREATE INDEX sessions_user_idx ON sessions (user_id) WHERE revoked_at IS NULL;
CREATE INDEX sessions_expiry_idx ON sessions (expires_at) WHERE revoked_at IS NULL;
```

O refresh token é guardado **hasheado** (SHA-256 — não precisa de argon2, porque é um
segredo de 256 bits aleatórios, não uma senha humana). Vazamento do banco não entrega
sessão a ninguém.

## Comunidade

```sql
CREATE TABLE communities (
    id          BIGINT PRIMARY KEY,
    owner_id    BIGINT NOT NULL REFERENCES users,
    name        TEXT NOT NULL,
    slug        TEXT NOT NULL,
    icon_url    TEXT,
    deleted_at  TIMESTAMPTZ,
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT communities_name_len CHECK (char_length(name) BETWEEN 1 AND 64)
);

CREATE UNIQUE INDEX communities_slug_key ON communities (slug) WHERE deleted_at IS NULL;

CREATE TABLE memberships (
    id            BIGINT PRIMARY KEY,
    community_id  BIGINT NOT NULL REFERENCES communities ON DELETE CASCADE,
    user_id       BIGINT NOT NULL REFERENCES users ON DELETE CASCADE,
    nickname      TEXT,
    UNIQUE (community_id, user_id)
);

-- "minhas comunidades" é a consulta mais quente do login
CREATE INDEX memberships_user_idx ON memberships (user_id);

CREATE TABLE roles (
    id            BIGINT PRIMARY KEY,
    community_id  BIGINT NOT NULL REFERENCES communities ON DELETE CASCADE,
    name          TEXT NOT NULL,
    permissions   BIGINT NOT NULL DEFAULT 0,
    position      INT NOT NULL DEFAULT 0,
    is_default    BOOLEAN NOT NULL DEFAULT FALSE
);

-- o cargo @todos: exatamente um por comunidade
CREATE UNIQUE INDEX roles_default_key ON roles (community_id) WHERE is_default;

CREATE TABLE membership_roles (
    membership_id  BIGINT NOT NULL REFERENCES memberships ON DELETE CASCADE,
    role_id        BIGINT NOT NULL REFERENCES roles ON DELETE CASCADE,
    PRIMARY KEY (membership_id, role_id)
);
```

## Canais

```sql
CREATE TABLE channel_groups (
    id            BIGINT PRIMARY KEY,
    community_id  BIGINT NOT NULL REFERENCES communities ON DELETE CASCADE,
    name          TEXT NOT NULL,          -- "CONVERSAS", "SALAS DE VOZ"
    position      INT NOT NULL DEFAULT 0
);

CREATE TABLE channels (
    id            BIGINT PRIMARY KEY,
    community_id  BIGINT NOT NULL REFERENCES communities ON DELETE CASCADE,
    group_id      BIGINT REFERENCES channel_groups ON DELETE SET NULL,
    kind          TEXT NOT NULL,
    slug          TEXT NOT NULL,
    topic         TEXT,
    position      INT NOT NULL DEFAULT 0,
    deleted_at    TIMESTAMPTZ,
    CONSTRAINT channels_kind_check CHECK (kind IN ('text', 'voice')),
    CONSTRAINT channels_slug_format CHECK (slug ~ '^[a-z0-9-]{1,48}$')
);

CREATE UNIQUE INDEX channels_slug_key
    ON channels (community_id, slug) WHERE deleted_at IS NULL;
CREATE INDEX channels_sidebar_idx
    ON channels (community_id, position) WHERE deleted_at IS NULL;

CREATE TABLE permission_overrides (
    id            BIGINT PRIMARY KEY,
    channel_id    BIGINT NOT NULL REFERENCES channels ON DELETE CASCADE,
    subject_type  TEXT NOT NULL,          -- 'role' | 'member'
    subject_id    BIGINT NOT NULL,
    allow         BIGINT NOT NULL DEFAULT 0,
    deny          BIGINT NOT NULL DEFAULT 0,
    CONSTRAINT overrides_subject_check CHECK (subject_type IN ('role', 'member')),
    CONSTRAINT overrides_disjoint CHECK (allow & deny = 0),
    UNIQUE (channel_id, subject_type, subject_id)
);

CREATE TABLE invites (
    id            BIGINT PRIMARY KEY,
    community_id  BIGINT NOT NULL REFERENCES communities ON DELETE CASCADE,
    channel_id    BIGINT REFERENCES channels ON DELETE SET NULL,
    created_by    BIGINT NOT NULL REFERENCES users,
    code          TEXT NOT NULL,
    max_uses      INT,
    uses          INT NOT NULL DEFAULT 0,
    expires_at    TIMESTAMPTZ
);

CREATE UNIQUE INDEX invites_code_key ON invites (code);
```

`allow & deny = 0` é a constraint que impede o estado contraditório — a sobrescrita que
permite e nega a mesma coisa ao mesmo tempo. O cálculo de permissão não precisa
desempatar, porque o empate não pode existir.

## Mensagens

A única tabela que cresce sem teto. Particionada por `RANGE (id)` desde o primeiro dia,
porque converter uma tabela grande em particionada depois exige reescrita completa.
Ver [ADR 0004](../adr/0004-mensagens-particionadas.md).

```sql
CREATE TABLE messages (
    id          BIGINT NOT NULL,
    channel_id  BIGINT NOT NULL,
    author_id   BIGINT NOT NULL,
    content     TEXT NOT NULL,
    nonce       TEXT,
    edited_at   TIMESTAMPTZ,
    deleted_at  TIMESTAMPTZ,
    PRIMARY KEY (id),
    CONSTRAINT messages_content_len CHECK (char_length(content) <= 4000)
) PARTITION BY RANGE (id);

-- uma partição por mês; os limites são snowflakes do primeiro instante de cada mês
CREATE TABLE messages_2026_12 PARTITION OF messages
    FOR VALUES FROM (/* snowflake de 2026-12-01 */) TO (/* snowflake de 2027-01-01 */);
```

Índices criados **na tabela-mãe** — o Postgres propaga para cada partição, presente e
futura:

```sql
-- "últimas N mensagens do canal" e paginação por cursor, no mesmo índice
CREATE INDEX messages_channel_idx ON messages (channel_id, id DESC);

-- deduplicação de reenvio após queda de rede
CREATE UNIQUE INDEX messages_nonce_key ON messages (channel_id, nonce)
    WHERE nonce IS NOT NULL;
```

Três pontos, sendo um deles um trade-off aceito de olhos abertos:

1. **Não há `FOREIGN KEY` em `messages`.** `channel_id` e `author_id` são validados na
   aplicação. FK em tabela particionada de alto volume cobra em toda escrita e complica
   o descarte de partições antigas. A integridade declarada vale o custo nas outras
   tabelas, não nesta.

2. **O índice único de `nonce` é local a cada partição.** Um reenvio que cruzasse a
   virada do mês escaparia da deduplicação. A janela real de retry é de segundos;
   aceitamos. Se um dia incomodar, a guarda vira um `SET NX` no Redis com TTL curto.

3. **Criar partição é tarefa agendada**, nunca manual. Um job mensal cria a partição do
   mês seguinte com antecedência. Partição faltando é erro de escrita em produção — por
   isso roda adiantado e alerta se falhar.

## Estado de leitura

```sql
CREATE TABLE read_states (
    user_id               BIGINT NOT NULL REFERENCES users ON DELETE CASCADE,
    channel_id            BIGINT NOT NULL REFERENCES channels ON DELETE CASCADE,
    last_read_message_id  BIGINT NOT NULL,
    mention_count         INT NOT NULL DEFAULT 0,
    PRIMARY KEY (user_id, channel_id)
);
```

`last_read_message_id` **não tem FK** para `messages`, de propósito: a mensagem que
marca a posição pode ser arquivada ou apagada, e isso não deve invalidar o marcador — é
uma coordenada na linha do tempo, não uma referência a um registro vivo.

Não lidas são derivadas (`COUNT(*) WHERE channel_id = ? AND id > ?`), nunca
incrementadas. Contador incremental diverge e nunca mais volta ao certo sozinho.

## Fases seguintes

Reservados no desenho, fora do v1:

| Tabela | Fase | Observação |
| --- | --- | --- |
| `attachments` | 2 | Arquivo vai para storage de objetos; a tabela guarda só o ponteiro |
| `reactions` | 2 | `(message_id, user_id, emoji)`; particionada junto com `messages` |
| `message_search` | 3 | `tsvector` materializado, atualizado por trigger |
| `audit_log` | 3 | Ações administrativas da comunidade, append-only |

## Consultas que precisam ser rápidas

O esquema acima existe para servir estas cinco. Toda mudança de índice se justifica
contra esta lista.

| Consulta | Caminho | Alvo p95 |
| --- | --- | --- |
| Minhas comunidades no login | `memberships_user_idx` | < 10 ms |
| Barra lateral de uma comunidade | `channels_sidebar_idx` | < 10 ms |
| Últimas 50 do canal | `messages_channel_idx`, uma partição | < 20 ms |
| Delta desde o `id` X (reconexão) | `messages_channel_idx` | < 20 ms |
| Permissão efetiva de um membro | cargos + sobrescritas, em cache no gateway | < 5 ms |

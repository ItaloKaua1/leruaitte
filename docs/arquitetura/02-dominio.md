# 02 — Domínio

## Vocabulário

O produto fala português; o código fala inglês ([ADR 0007](../adr/0007-idioma-do-codigo.md)).
Esta tabela é a ponte — e é normativa: não invente sinônimo dos dois lados.

| Produto (UI, pt-BR) | Código | O que é |
| --- | --- | --- |
| Pessoa / conta | `User` | Quem entra na plataforma |
| Sessão | `Session` | Um login ativo, revogável |
| Comunidade | `Community` | O espaço que agrega canais e gente |
| Membro | `Membership` | O vínculo de uma pessoa com uma comunidade |
| Cargo | `Role` | Conjunto nomeado de permissões dentro da comunidade |
| Canal | `Channel` | Onde a conversa acontece (texto ou voz) |
| Varanda | `Channel` com `kind = "voice"` | Sala de voz |
| Grupo de canais | `ChannelGroup` | `CONVERSAS`, `SALAS DE VOZ` na barra lateral |
| Mensagem | `Message` | Uma fala num canal de texto |
| Convite | `Invite` | Link que dá entrada numa comunidade |
| Presença | `Presence` | Estado efêmero: disponível, ausente, não perturbe, offline |
| Marcador de leitura | `ReadState` | Até onde a pessoa leu em cada canal |

## Mapa

```mermaid
erDiagram
    USER ||--o{ SESSION : "abre"
    USER ||--o{ MEMBERSHIP : "participa via"
    COMMUNITY ||--o{ MEMBERSHIP : "tem"
    COMMUNITY ||--o{ ROLE : "define"
    COMMUNITY ||--o{ CHANNEL_GROUP : "organiza"
    CHANNEL_GROUP ||--o{ CHANNEL : "agrupa"
    COMMUNITY ||--o{ CHANNEL : "contém"
    COMMUNITY ||--o{ INVITE : "emite"
    MEMBERSHIP }o--o{ ROLE : "recebe"
    CHANNEL ||--o{ MESSAGE : "guarda"
    USER ||--o{ MESSAGE : "escreve"
    CHANNEL ||--o{ PERMISSION_OVERRIDE : "ajusta"
    MEMBERSHIP ||--o{ READ_STATE : "marca"
```

## Regras

### User
- Identificado por `id` (snowflake). `email` é único e serve para login; `handle` é
  único, em caixa baixa, e serve para menção.
- `display_name` é livre, pode repetir, pode ter acento e emoji. É o que a UI mostra.
- Nunca apagamos `User` em cascata: desativar (`deactivated_at`) preserva a integridade
  das conversas que a pessoa deixou. Mensagem de conta desativada continua existindo,
  atribuída a um perfil anônimo na leitura.

### Community
- Tem um `owner_id`. Dono é sempre membro e sempre tem todas as permissões — não é
  um cargo, é uma condição verificada antes do cálculo de permissão.
- Criar comunidade cria, no mesmo commit: o `Membership` do dono, o cargo `@todos`
  (permissões padrão, aplicado a todo mundo implicitamente) e os canais de boas-vindas
  (`#boas-vindas`, `#papo-geral`).

### Channel
- `kind` ∈ `text` | `voice`. A distinção é de domínio, não de tabela: as duas moram em
  `channels`, porque compartilham permissão, ordem e grupo.
- `slug` é único **dentro da comunidade**, em caixa baixa, sem acento, com hífen
  (`ideias-e-projetos`). O `#` é apresentação, não dado — nunca armazenado.
- `position` define a ordem na barra lateral. Reordenar é um `PATCH` em lote no grupo,
  não N requisições.

### Membership
- É a entidade, não a lista. Carrega `nickname` (apelido só naquela comunidade),
  `joined_at` e os cargos.
- Chave única `(community_id, user_id)`. Sair e voltar cria um `Membership` novo —
  `joined_at` é a data da entrada atual, por design.

### Role e permissões
- Permissão é **bitmask em `BIGINT`** ([06 — Segurança](06-seguranca.md)), não lista de
  strings. Cabe num inteiro, compara com um `AND`, e cresce até 63 permissões sem
  mudar o esquema.
- O valor efetivo é calculado, nesta ordem:
  1. União dos cargos do membro (inclui `@todos`);
  2. Sobrescritas do canal para cada cargo (nega, depois permite);
  3. Sobrescrita do canal para o membro específico (nega, depois permite);
  4. Dono da comunidade e `ADMINISTRATOR` curto-circuitam tudo.
- **O cálculo mora em um lugar só** (`app/modules/communities/permissions.py`) e é
  testado por tabela de casos. Permissão espalhada por rota é como esse tipo de sistema
  vaza.

### Message
- Imutável no essencial: `channel_id` e `author_id` nunca mudam. `content` pode ser
  editado (guarda `edited_at`), apagar é lógico (`deleted_at`).
- `id` é snowflake — carrega o tempo, define a ordem e serve de cursor. Não existe
  `ORDER BY created_at`; a ordem é a do `id`.
- `nonce` é um identificador gerado pelo cliente. Único por `(channel_id, nonce)`,
  garante que reenvio após queda de rede não duplique a fala.
- Limite de tamanho: 4000 caracteres. É regra de domínio, validada no Pydantic e
  repetida como `CHECK` no banco.

### Presence
- **Não tem tabela.** Vive no Redis com TTL, renovado por heartbeat do WebSocket.
- Estados: `available`, `away`, `dnd`, `offline`. O mapeamento para marca visual
  (`●`, `◐`, `⊖`, `○`) é do design system e não pode ser só cor.
- `offline` é a ausência de registro, não um registro com valor. Presença expira sozinha
  quando a conexão morre sem fechar direito.

### ReadState
- Guarda, por `(user_id, channel_id)`, o `last_read_message_id`. A contagem de não lidas
  é derivada: mensagens do canal com `id > last_read_message_id`.
- Derivar em vez de contar incrementalmente evita o contador que diverge e nunca mais
  volta ao certo. O custo é uma query indexada; aceitável porque o índice
  `(channel_id, id)` já existe.

## Invariantes

Coisas que o sistema não pode permitir, em nenhuma ordem de eventos:

1. Uma mensagem num canal de uma comunidade da qual o autor não é membro.
2. Um `Membership` sem o cargo `@todos` efetivo.
3. Uma comunidade sem dono (transferir é uma operação atômica, não "remover e atribuir").
4. Dois canais com o mesmo `slug` na mesma comunidade.
5. Um `Message.id` menor que o de uma mensagem anterior do mesmo canal (ordem é o `id`).
6. Um token de acesso válido para uma sessão revogada
   ([06 — Segurança](06-seguranca.md) explica por que isso exige tempo de vida curto).

As de 1 a 4 são garantidas por constraint no banco, não só por código — estão no
[modelo de dados](03-modelo-de-dados.md).

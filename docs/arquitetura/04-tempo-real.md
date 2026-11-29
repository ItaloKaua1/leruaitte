# 04 — Tempo real

O gateway é o que faz o Leruaitte parecer vivo. Também é a parte mais fácil de errar,
porque o erro só aparece com gente de verdade conectada.

**A regra que organiza tudo neste documento:** o gateway é *best-effort*. Ele entrega
rápido, e às vezes não entrega. A garantia de que nada se perde está no Postgres e no
REST, não aqui. Isso é escolha, não limitação — e é o que permite que o fan-out seja
barato. Ver [ADR 0003](../adr/0003-barramento-de-eventos.md).

## Protocolo

Uma conexão WebSocket em `/gateway`. Todo frame é JSON com o mesmo envelope:

```json
{ "op": 0, "t": "MESSAGE_CREATE", "s": 42, "d": { } }
```

| Campo | Quem usa | O que é |
| --- | --- | --- |
| `op` | ambos | Opcode — o tipo de frame |
| `t` | servidor | Nome do evento, só quando `op = 0` |
| `s` | servidor | Sequência da sessão, incrementa a cada `DISPATCH` |
| `d` | ambos | Carga útil |

### Opcodes

| `op` | Nome | Direção | Quando |
| --- | --- | --- | --- |
| 0 | `DISPATCH` | servidor → cliente | Um evento aconteceu |
| 1 | `HELLO` | servidor → cliente | Primeiro frame; traz `heartbeat_interval` |
| 2 | `IDENTIFY` | cliente → servidor | Autentica a conexão |
| 3 | `READY` | servidor → cliente | Sessão aberta; traz `session_id` e estado inicial |
| 4 | `HEARTBEAT` | cliente → servidor | Sinal de vida |
| 5 | `HEARTBEAT_ACK` | servidor → cliente | Reconhecimento |
| 6 | `RESUME` | cliente → servidor | Retomar sessão após queda |
| 7 | `RESUMED` | servidor → cliente | Retomada aceita |
| 8 | `RECONNECT` | servidor → cliente | Reconecte — deploy, rebalanceamento |
| 9 | `INVALID_SESSION` | servidor → cliente | Não dá para retomar; identifique de novo |
| 10 | `SUBSCRIBE` | cliente → servidor | Passar a observar canais |
| 11 | `UNSUBSCRIBE` | cliente → servidor | Parar de observar |
| 12 | `PRESENCE_UPDATE` | cliente → servidor | Mudar o próprio estado de presença |

### Eventos (`op = 0`)

`MESSAGE_CREATE` · `MESSAGE_UPDATE` · `MESSAGE_DELETE` · `TYPING_START` ·
`PRESENCE_UPDATE` · `CHANNEL_CREATE` · `CHANNEL_UPDATE` · `CHANNEL_DELETE` ·
`MEMBER_JOIN` · `MEMBER_LEAVE` · `MEMBER_UPDATE` · `ROLE_UPDATE` ·
`VOICE_STATE_UPDATE` (fase 2)

## Abertura da conexão

```mermaid
sequenceDiagram
    participant C as Cliente
    participant G as Gateway
    participant P as Postgres
    participant R as Redis

    C->>G: WSS /gateway
    G-->>C: HELLO { heartbeat_interval: 25000 }
    C->>G: IDENTIFY { token, subscriptions: [...] }
    G->>P: valida token, carrega comunidades e permissões
    G->>R: registra presença (SETEX 60s)
    G->>R: SUBSCRIBE community:{id} ...
    G-->>C: READY { session_id, user, communities, channels, read_states }
    loop a cada 25s
        C->>G: HEARTBEAT { s: <última sequência> }
        G->>R: renova TTL da presença
        G-->>C: HEARTBEAT_ACK
    end
```

**O token vai no frame `IDENTIFY`, nunca na query string.** Query string aparece em log
de proxy, em histórico de navegador e em `Referer`. Um token de acesso em log é um token
vazado.

Conexão que não manda `IDENTIFY` em 10 segundos é fechada. Conexão que perde dois
heartbeats seguidos é fechada. Fechar cedo é barato; conexão zumbi segurando memória
não é.

## Assinaturas

Uma pessoa pode ser membro de 50 comunidades com 20 canais cada. Entregar tudo para
todos é o caminho mais curto para o gateway virar o gargalo.

A conexão assina:

- **Todas as suas comunidades**, no nível de comunidade — eventos de membro, cargo,
  canal e presença. Volume baixo, e é o que mantém a barra lateral correta.
- **Apenas os canais abertos na tela** — tipicamente um, às vezes dois. `MESSAGE_CREATE`
  e `TYPING_START` só chegam para esses.

Canal fechado não entrega mensagem; entrega o contador de não lidas, derivado no cliente
a partir do evento de comunidade. Trocar de canal é um `SUBSCRIBE`/`UNSUBSCRIBE`, e o
histórico vem por HTTP.

## Fan-out entre réplicas

```mermaid
graph LR
    A1["API réplica 1"] -->|PUBLISH channel:99| R[("Redis")]
    R -->|evento| G1["Gateway réplica 1<br/>conexões: ana, bia"]
    R -->|evento| G2["Gateway réplica 2<br/>conexões: caio"]
    G1 --> C1["ana"]
    G1 --> C2["bia"]
    G2 --> C3["caio"]
```

Cada réplica do gateway mantém, em memória, um mapa `tópico → conexões locais`. Ela
assina no Redis **apenas os tópicos que tem localmente**, e cancela a assinatura quando
a última conexão daquele tópico sai. Réplica sem ninguém de uma comunidade não recebe
nada daquela comunidade.

O barramento fica atrás de uma interface:

```python
class EventBus(Protocol):
    async def publish(self, topic: str, event: Event) -> None: ...
    async def subscribe(self, topic: str) -> AsyncIterator[Event]: ...
    async def unsubscribe(self, topic: str) -> None: ...
```

Com duas implementações: `InMemoryEventBus` (desenvolvimento, teste, processo único) e
`RedisEventBus` (produção). Trocar é configuração, não refatoração. Ver
[ADR 0003](../adr/0003-barramento-de-eventos.md).

## Reconexão e o que não se perde

Rede cai. Deploy acontece. O cliente **sempre** volta, e volta em dois caminhos:

**Retomada curta (`RESUME`).** O gateway guarda os últimos ~100 frames por sessão em
memória, por até 60 segundos. Se o cliente volta na mesma réplica, dentro da janela, com
o `session_id` e a última sequência vista, ele recebe o que faltou e segue. É o caso
comum de oscilação de rede, e é instantâneo.

**Reconciliação completa (`INVALID_SESSION`).** Fora da janela, em outra réplica, ou
depois de um deploy: o cliente faz `IDENTIFY` de novo e, para cada canal aberto, busca
o delta por HTTP:

```
GET /api/v1/channels/{id}/messages?after=<último id conhecido>
```

Este é o caminho que garante a correção. O `RESUME` é só uma otimização em cima dele.
Por isso o gateway pode perder frames sem perder dados — e por isso não precisamos de
fila durável no meio do fan-out.

O buffer de retomada é por réplica, não compartilhado. Afinidade de sessão no proxy
(`ip_hash` ou cookie) aumenta a taxa de retomada, mas o sistema está correto sem ela.

## Contrapressão

Um cliente lento — aba em segundo plano, rede ruim, canal muito movimentado — não pode
consumir memória do servidor sem limite.

Cada conexão tem uma fila de saída com teto. Estourou:

1. Fecha com código `4008` (`RATE_LIMITED`);
2. O cliente reconecta e reconcilia por HTTP.

Descartar e deixar o cliente reconciliar é sempre melhor que acumular. O caso em que
isso importa é justamente o pico, e é no pico que não há memória sobrando.

## Presença

Nunca toca no Postgres.

| Chave | Valor | TTL |
| --- | --- | --- |
| `presence:{user_id}` | `{status, since, connections}` | 60s, renovado por heartbeat |
| `typing:{channel_id}:{user_id}` | `1` | 8s, sem renovação |

- `offline` é a **ausência da chave**, não um valor. Presença expira sozinha quando a
  conexão morre sem fechar direito — que é como conexão morre na maior parte das vezes.
- Uma pessoa pode ter várias conexões (celular e desktop). `connections` conta; a
  presença só cai quando chega a zero.
- Mudança de presença publica `PRESENCE_UPDATE` em cada `community:{id}` da pessoa.
  Como é o evento de maior volume por pessoa, ele é **agregado**: no máximo um por
  pessoa a cada 5 segundos.
- "Digitando" nunca é persistido e nunca é confirmado. É o evento mais descartável do
  sistema e deve ser o primeiro a cair sob pressão.

## Capacidade

Números de projeto, para serem medidos e corrigidos — não para serem citados como fato.

| Métrica | Estimativa | Observação |
| --- | --- | --- |
| Memória por conexão ociosa | ~20–40 KB | Buffer de retomada incluso |
| Conexões por réplica | ~10.000 | Limitado por memória, não por CPU |
| Eventos/s por réplica | ~20.000 | Fan-out é serialização + `send` |

Com um processo por vCPU e 4 réplicas, o alvo de "milhares simultâneos" fica confortável
— o Redis vira o próximo limite, e o [documento de escala](07-escala-e-evolucao.md)
descreve o que fazer quando chegar lá.

**Serialize o evento uma vez por tópico, não uma vez por conexão.** Num canal com 500
pessoas conectadas na mesma réplica, isso é a diferença entre 1 e 500 serializações
idênticas. É o tipo de detalhe que não aparece em teste local e domina o perfil em
produção.

## Movimento e percepção

O design system pede movimento discreto e respeito ao ritmo de cada um. Isso tem
consequência técnica direta:

- **Mensagem própria aparece na hora**, de forma otimista, reconciliada pelo `nonce`
  quando o `201` do HTTP chega. Nunca esperamos o round-trip do gateway para mostrar o
  que a própria pessoa escreveu.
- **Falha é visível e reversível.** Mensagem que não confirmou em 10s mostra estado de
  erro com `--cor-erro` **e** um ícone de repetir — nunca só a cor.
- **Reconexão é silenciosa enquanto é curta.** Aviso de "reconectando" só depois de 3
  segundos; abaixo disso, a oscilação é resolvida sem assustar ninguém.

# 01 — Visão geral

## O que o Leruaitte é

Uma plataforma de comunidades: pessoas criam uma comunidade, abrem canais de texto
(`#papo-geral`) e salas de voz (Varanda), e conversam em tempo real. O produto vive ou
morre pela latência da conversa e pela sensação de presença — alguém está ali, agora.

Isso define a espinha dorsal técnica: **uma conexão persistente por pessoa, um caminho
de escrita durável, e um fan-out barato para muitos leitores.**

## Princípios

1. **Postgres é a verdade. O tempo real é um atalho.**
   Toda mensagem é persistida antes de ser transmitida. Se o fan-out falhar, o cliente
   reconecta e busca o que perdeu pelo banco. Nenhum dado existe só em memória ou só
   num canal de pub/sub.

2. **Monolito modular, com as costuras já marcadas.**
   Um processo FastAPI hoje, módulos de domínio com fronteiras explícitas. O primeiro
   serviço a ser extraído (o gateway WebSocket) já é desenhado como se fosse separado.
   Ver [ADR 0001](../adr/0001-monolito-modular.md).

3. **Nada de estado de sessão no processo de API.**
   O processo HTTP é descartável e horizontalmente escalável. Estado efêmero
   (presença, assinaturas de canal) vive no gateway e no Redis, com TTL.

4. **Toda escrita é idempotente ou tolera repetição.**
   Rede cai, cliente reenvia. Mensagem leva `nonce` do cliente; o servidor deduplica.

5. **O custo de escala é pago quando chega, não antes — mas a porta fica aberta.**
   Não há Kafka, Cassandra ou Kubernetes no v1. Há IDs ordenáveis, tabela de mensagens
   já particionada e um barramento de eventos atrás de interface — as três coisas que
   são caras de adicionar depois e baratas de adicionar agora.

6. **Nenhum estado depende só de cor** (regra do design system) tem par técnico:
   nenhum estado de produto depende só de cliente. O servidor é sempre a autoridade
   sobre permissão, presença e ordem das mensagens.

## Componentes

```mermaid
graph TB
    subgraph Cliente
        SPA["SPA React/Vite<br/>HTTP + WebSocket"]
    end

    subgraph Borda
        PROXY["Proxy reverso<br/>TLS, roteamento"]
    end

    subgraph Aplicação
        API["API HTTP<br/>FastAPI · sem estado<br/>N réplicas"]
        GW["Gateway WebSocket<br/>FastAPI · com estado de conexão<br/>N réplicas"]
    end

    subgraph Dados
        PG[("PostgreSQL<br/>verdade durável")]
        RD[("Redis<br/>pub/sub · presença · rate limit")]
    end

    SPA -->|REST /api/v1| PROXY
    SPA -->|WSS /gateway| PROXY
    PROXY --> API
    PROXY --> GW
    API --> PG
    API -->|publica eventos| RD
    GW --> PG
    GW <-->|assina eventos| RD
```

**Hoje**, API e Gateway são o mesmo processo (`app/main.py`), e o Redis é substituível
por um barramento em memória. O diagrama descreve o alvo; o
[documento de escala](07-escala-e-evolucao.md) descreve o caminho entre os dois.

### API HTTP
Sem estado. Autentica, valida permissão, escreve no Postgres, publica o evento
resultante no barramento. Escala por réplica. É a única camada que escreve no banco.

### Gateway WebSocket
Mantém a conexão aberta de cada pessoa. Sabe quem está conectado, em que comunidades e
quais canais a pessoa observa. Assina o barramento e entrega eventos às conexões locais.
Não escreve no banco (lê, para autenticar e para o delta de reconexão).

A separação importa porque os dois escalam por motivos diferentes: a API escala com
**requisições por segundo**, o gateway escala com **conexões simultâneas** — e uma
conexão ociosa custa memória, não CPU.

### PostgreSQL
Usuários, comunidades, canais, membros, cargos, mensagens. Mensagens são a única tabela
que cresce sem limite — é a única particionada desde o início
([ADR 0004](../adr/0004-mensagens-particionadas.md)).

### Redis
Três papéis, nenhum deles durável:
- **Pub/sub** do fan-out entre réplicas do gateway;
- **Presença** (`SETEX` por conexão, com heartbeat);
- **Rate limit** (token bucket por usuário e rota).

Perder o Redis degrada o tempo real e derruba a presença. Não perde mensagem.

### Serviço de voz (fase 2)
Varanda roda sobre WebRTC com um SFU dedicado (`livekit` ou equivalente). É um serviço
à parte, com ciclo de vida próprio: sinalização passa pelo gateway, mídia **não** passa
pela nossa aplicação. Decisão adiada até a fase 2, deliberadamente.

## Fluxo: enviar uma mensagem

```mermaid
sequenceDiagram
    participant C as Cliente
    participant A as API HTTP
    participant P as Postgres
    participant R as Redis
    participant G as Gateway
    participant O as Outros clientes

    C->>A: POST /channels/{id}/messages {content, nonce}
    A->>A: valida sessão e permissão de escrita
    A->>P: INSERT message (id snowflake, nonce)
    P-->>A: mensagem persistida
    A-->>C: 201 + mensagem (cliente casa pelo nonce)
    A->>R: PUBLISH channel:{id} MESSAGE_CREATE
    R-->>G: evento
    G->>O: frame WS MESSAGE_CREATE
```

O cliente recebe a confirmação pelo HTTP, não pelo WebSocket. O frame do gateway é para
**os outros**. Quem enviou já pintou a mensagem na tela de forma otimista e a reconcilia
pelo `nonce`. Isso evita o caso clássico de "minha própria mensagem demorou a aparecer".

## O que explicitamente não fazemos agora

| Não | Por quê | Quando reavaliar |
| --- | --- | --- |
| Kubernetes | Operação cara para a fase atual | Quando houver mais de 3 serviços distintos |
| Fila durável (Kafka/RabbitMQ) | Postgres + pub/sub cobrem o caso | Quando houver processamento assíncrono pesado |
| Microsserviços por domínio | Fronteira errada escolhida cedo custa mais que monolito | Quando um módulo tiver perfil de carga próprio |
| Busca full-text dedicada | `tsvector` do Postgres atende bem no começo | Acima de ~50M mensagens ou busca com ranking |
| Cache de leitura (CDN/Redis) | Sem evidência de gargalo de leitura ainda | Quando o p95 de leitura de canal passar de 100ms |

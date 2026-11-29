# 0006 — Protocolo WebSocket próprio

**Status:** Aceito · 2026-11-29

## Contexto

O cliente precisa receber mensagens, presença, "digitando" e mudanças de canal em tempo
real. Já existe um `/ws` de eco em `app/api/ws.py` — esqueleto, sem protocolo.

O que o transporte precisa entregar:

- **Bidirecional** — o cliente assina e desassina canais conforme navega, e informa
  presença;
- **Reconexão barata** — rede cai o tempo todo, e quase sempre volta em segundos;
- **Assinatura seletiva** — alguém em 50 comunidades não pode receber evento dos 1000
  canais;
- **Ordem detectável** — o cliente precisa saber que perdeu algo;
- **Contrapressão** — cliente lento não pode consumir memória do servidor sem limite.

## Decisão

Protocolo próprio sobre WebSocket puro, em `/gateway`. Envelope único:

```json
{ "op": 0, "t": "MESSAGE_CREATE", "s": 42, "d": {} }
```

`op` é o tipo de frame, `t` o nome do evento, `s` a sequência da sessão, `d` a carga.
Os opcodes estão em [04 — Tempo real](../arquitetura/04-tempo-real.md).

Quatro elementos que o protocolo precisa ter, e o porquê de cada um:

- **`HELLO` com `heartbeat_interval` definido pelo servidor** — o ritmo é nosso, e pode
  mudar sob carga sem atualizar o cliente.
- **`IDENTIFY` carrega o token no frame, nunca na query string** — query string entra em
  log de proxy, histórico e `Referer`.
- **`s` + `RESUME`** — o cliente sabe o que perdeu e pede o pedaço, em vez de recarregar
  tudo em cada oscilação.
- **`SUBSCRIBE`/`UNSUBSCRIBE`** — o cliente controla o próprio volume ao navegar.

O `RESUME` é **otimização, não garantia**: buffer de ~100 frames por 60s, local à
réplica. Fora da janela, o cliente reconcilia por HTTP
(`GET /channels/{id}/messages?after=...`). A correção vem do Postgres
([ADR 0003](0003-barramento-de-eventos.md)); o gateway só acelera.

## Alternativas

**Server-Sent Events (SSE).** Mais simples, reconexão nativa, passa em qualquer proxy.
Descartado por ser unidirecional: assinar canal e publicar presença exigiriam um `POST`
paralelo para cada ação, e teríamos dois caminhos para manter em sincronia. Também há o
limite histórico de conexões por domínio em HTTP/1.1.

**Socket.IO.** Traz reconexão, salas e fallback prontos. Descartado por três motivos: o
suporte em Python é periférico (o ecossistema é Node), o fallback por long-polling
esconde problema de rede em vez de expor, e as "salas" assumem um modelo de fan-out que
não é o nosso. Economizaria duas semanas e cobraria em todo problema de produção depois.

**GraphQL Subscriptions.** Descartado: a API é REST, e introduzir GraphQL só para o
tempo real traria um segundo modelo de contrato para manter.

**WebSocket sem protocolo, só JSON solto.** O caminho de menor esforço inicial.
Descartado porque sem sequência não há como detectar perda, sem heartbeat não há como
distinguir conexão morta de conexão ociosa, e sem assinatura o fan-out é global. São as
três coisas que não dá para acrescentar depois sem quebrar todos os clientes.

## Consequências

**Ganhamos:** controle completo sobre volume, reconexão e contrapressão; um transporte
só para tudo; nada escondido atrás de abstração de biblioteca quando algo der errado às
duas da manhã.

**Perdemos:** precisamos escrever e testar o que uma biblioteca daria pronto —
handshake, heartbeat, resume, reconexão com recuo. E manter cliente e servidor em
sincronia, em dois idiomas.

**Vigiar:**

1. **Tempestade de reconexão.** Um deploy reconecta todo mundo ao mesmo tempo. Sem
   jitter e recuo exponencial no cliente, o deploy vira um ataque de negação de serviço
   contra nós mesmos. É o cenário que mais machuca e o que menos é testado antes de
   acontecer sozinho.
2. **Divergência entre `protocol.py` e `events.ts`.** São dois arquivos que precisam
   contar a mesma história. Gerar os tipos do front a partir dos schemas Pydantic dos
   eventos resolve, e vale fazer cedo.
3. **Proxy derrubando conexão ociosa.** Muito proxy fecha WebSocket parado em 60s. O
   `heartbeat_interval` de 25s é curto de propósito — e precisa ser conferido contra o
   timeout real do proxy escolhido quando a hospedagem for decidida.
4. **A tentação de mandar tudo pelo gateway.** Histórico, lista de membros e perfil são
   HTTP, que tem cache, status e paginação. O gateway entrega **mudança**, não estado.

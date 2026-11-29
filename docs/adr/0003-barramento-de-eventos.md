# 0003 — Barramento de eventos atrás de interface

**Status:** Aceito · 2026-11-29

## Contexto

Quando alguém envia uma mensagem, todas as outras conexões que observam aquele canal
precisam receber o evento. Com um processo, é uma chamada de função. Com duas réplicas,
a mensagem escrita pela réplica A precisa alcançar as conexões vividas pela réplica B.

Hoje temos um processo. Em produção teremos vários, porque é assim que se sobrevive a
um deploy sem derrubar todo mundo. Então o problema é certo — só não é agora.

A pergunta real não é "Redis ou não". É: quanta garantia de entrega o fan-out precisa
dar? A resposta define se cabe um pub/sub simples ou se precisamos de fila durável.

## Decisão

**O fan-out é best-effort, atrás de uma interface, com duas implementações.**

```python
class EventBus(Protocol):
    async def publish(self, topic: str, event: Event) -> None: ...
    async def subscribe(self, topic: str) -> AsyncIterator[Event]: ...
    async def unsubscribe(self, topic: str) -> None: ...
```

- `InMemoryEventBus` — desenvolvimento, testes e processo único. Sem Redis na máquina
  de quem desenvolve.
- `RedisEventBus` — produção, sobre Redis Pub/Sub. Entra quando houver a segunda
  réplica.

Escolhido por configuração (`EVENT_BUS=memory|redis`), nunca por `if` espalhado no
código.

**A garantia de entrega não mora aqui.** Mora no Postgres: toda mensagem é persistida
antes de ser publicada, e o cliente reconcilia por HTTP (`GET /channels/{id}/messages?after=...`)
sempre que reconecta. Perder um evento do barramento custa, no pior caso, uma
reconciliação — nunca um dado.

Tópicos: `community:{id}` (membros, cargos, canais, presença) e `channel:{id}`
(mensagens, digitando). Cada réplica assina apenas os tópicos de que tem conexão local.

## Alternativas

**Chamada direta, sem barramento.** Mais simples hoje, e correto enquanto houver um
processo. Descartada porque introduzir o barramento depois significa reescrever o
caminho de entrega — a parte mais sensível do sistema — sob pressão de produção. O custo
de fazer agora é uma interface de três métodos.

**Postgres `LISTEN`/`NOTIFY`.** Tentador: zero infraestrutura nova. Descartado porque
prende uma conexão de banco por réplica assinante, tem limite de 8000 bytes por payload
e faz o banco — nosso recurso mais escasso e mais difícil de escalar — carregar tráfego
de tempo real. Gastar Postgres com o que é efêmero é trocar o recurso caro pelo barato
na direção errada.

**Fila durável (Kafka, RabbitMQ, Redis Streams).** Dá entrega garantida e replay.
Descartada porque a garantia já vem do Postgres: duplicaríamos a durabilidade e
pagaríamos operação de um broker. Replay de evento não é um requisito — reconciliação
por HTTP é mais simples e mais confiável.

**Redis Pub/Sub sem interface, direto no código.** Descartada porque obriga Redis em
cada máquina de desenvolvimento e em cada teste, e amarra o teste de gateway a
infraestrutura externa. O `InMemoryEventBus` torna o teste de fan-out síncrono e rápido.

## Consequências

**Ganhamos:** desenvolvimento e teste sem Redis; a segunda réplica é mudança de
configuração; o Postgres nunca carrega tráfego efêmero; evento perdido degrada
latência, não correção.

**Perdemos:** Redis Pub/Sub não persiste e não confirma entrega. Réplica que cai perde
o que estava em voo. É aceito, e é exatamente o que a reconciliação por HTTP cobre.

**Vigiar:**

1. **A tentação de guardar estado no barramento.** O dia em que alguém decidir que "o
   contador de não lidas pode vir só pelo evento", a garantia quebra em silêncio. Evento
   é notificação, nunca a verdade.
2. **Redis Pub/Sub não escala por particionamento automático** — toda réplica recebe de
   toda a instância. Quando a CPU do Redis virar o limite ([07 — Escala](../arquitetura/07-escala-e-evolucao.md)),
   a saída é particionar por comunidade, e a interface já permite fazer isso sem tocar
   no chamador.
3. **Assinatura órfã:** se o `unsubscribe` falhar quando a última conexão de um tópico
   sai, a réplica continua recebendo tráfego inútil para sempre. Vazamento lento, que
   só aparece sob carga.

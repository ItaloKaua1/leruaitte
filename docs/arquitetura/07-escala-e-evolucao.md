# 07 — Escala e evolução

A arquitetura é desenhada para milhares de pessoas simultâneas. Isso **não** significa
construir para milhares — significa não construir nada que impeça chegar lá.

> **Como ler este documento.** O Leruaitte é um projeto de prática de engenharia: a
> fase 0 é para construir; as fases 1 a 3 são **referência**, não lista de tarefas.
> Elas existem para que cada decisão de hoje seja tomada sabendo o que vem depois — e
> para serem reproduzidas de propósito, em pequeno, quando a intenção for ver um
> gargalo acontecer de verdade. A seção [Exercícios](#exercícios) diz quais valem o
> esforço e o que cada um ensina.

## As três coisas que já estão prontas

Caras de adicionar depois, baratas de adicionar agora. São o que separa "simples" de
"ingênuo":

1. **IDs snowflake** — paginação por cursor, ordenação global, chave de particionamento.
   Trocar o tipo da chave primária de todas as tabelas depois é uma migração de dias.
2. **`messages` particionada desde o início** — converter tabela grande em particionada
   exige reescrever o conteúdo inteiro, com janela de indisponibilidade.
3. **Barramento de eventos atrás de interface** — trocar chamada direta por pub/sub
   depois significa reescrever o caminho de entrega inteiro, que é o mais sensível.

Fora isso, nada é antecipado.

## Fases

### Fase 0 — Agora
Um processo FastAPI, Postgres local, barramento em memória, sem Redis.
Roda na máquina de quem desenvolve e no `docker compose`.

### Fase 1 — Primeira produção · dezenas a centenas simultâneos
```
proxy → [ API+Gateway × 2 ] → Postgres
                            → Redis (pub/sub, presença, rate limit)
```
- API e gateway continuam no mesmo processo; o Redis entra porque duas réplicas já
  precisam de fan-out entre elas.
- Migrações rodam no release, antes do tráfego novo entrar.
- Backup: `pg_dump` diário + WAL contínuo. **Com restauração testada** — backup que
  nunca foi restaurado não é backup, é esperança.
- Observabilidade já de pé: sem ela, as fases seguintes são adivinhação.

### Fase 2 — Crescimento · milhares simultâneos
```
proxy → [ API × N ]      → PgBouncer → Postgres (primário)
      → [ Gateway × M ]              → Postgres (réplica de leitura)
                          → Redis
```
- **Separar o gateway da API.** Elas escalam por motivos diferentes: a API por
  requisições/segundo (CPU), o gateway por conexões (memória). Juntas, uma obriga a
  outra a escalar à toa.
- **PgBouncer** em modo transaction. Cada réplica FastAPI tem seu pool; dez réplicas
  × vinte conexões esgota o `max_connections` muito antes de o Postgres suar.
- **Réplica de leitura** para histórico de mensagens e listagem de membros. Escrita e
  leitura de reconexão continuam no primário — atraso de replicação quebraria o delta.
- Arquivos (avatar, anexo) vão para storage de objetos, servidos por CDN. Nunca pelo
  processo de aplicação.

### Fase 3 — Se chegar lá
- Partições de mensagens antigas movidas para armazenamento frio; `DETACH PARTITION` é
  instantâneo, e é exatamente para isso que o particionamento existe.
- Busca full-text dedicada, quando `tsvector` no Postgres parar de servir.
- Redis particionado por comunidade, se o pub/sub virar o limite.
- SFU de voz, com autoescalamento próprio — o serviço com perfil de custo mais
  diferente de todos.

## Onde quebra primeiro

Em ordem de chegada, pela experiência com sistemas desta forma:

| # | Gargalo | Sintoma | Resposta |
| --- | --- | --- | --- |
| 1 | Pool de conexões do Postgres | `TimeoutError` no pool sob pico | PgBouncer |
| 2 | Memória do gateway | OOM na réplica, conexões caindo em cascata | Separar da API, mais réplicas |
| 3 | Fan-out do Redis | Latência do evento sobe, CPU do Redis em 100% | Particionar tópicos por comunidade |
| 4 | `messages_channel_idx` | Escrita lenta no canal mais movimentado | Já particionado; revisar índice |
| 5 | Leitura de histórico | p95 de GET messages passa de 100 ms | Réplica de leitura |
| 6 | Tamanho do `READY` | Login lento para quem tem muitas comunidades | Carregar canais sob demanda |

O item 6 é o mais subestimado: quem é membro de 50 comunidades recebe um `READY`
enorme, e o custo cai sobre a pessoa mais engajada da plataforma. A correção é mandar a
lista de comunidades e **só os canais da comunidade aberta**, buscando o resto conforme
a navegação.

## O que medir

Sem isto, a tabela acima é opinião.

**Ouro (vai no painel, define se está tudo bem):**

| Métrica | Alvo |
| --- | --- |
| Latência de `POST /messages` (p95) | < 150 ms |
| Latência do evento: commit → frame no cliente (p95) | < 200 ms |
| Taxa de erro 5xx | < 0,1 % |
| Conexões WebSocket ativas | — (capacidade) |
| Reconexões por minuto | Picos indicam instabilidade |

**Diagnóstico:** uso do pool de conexões, duração de query por rota, tamanho da fila de
saída por conexão, taxa de acerto de `RESUME`, latência do pub/sub, memória por réplica
do gateway.

**Como:** log estruturado em JSON com `request_id` propagado até o frame do gateway,
métricas em formato Prometheus em `/metrics` (fora do `/api/v1` e fora da internet),
tracing distribuído só quando houver mais de um serviço — antes disso não paga o custo.

O **alvo de latência do evento é o número que importa**. É ele que define se a conversa
parece viva. Todo o resto é meio.

## Exercícios

Esta é a parte que transforma a tabela acima de opinião em conhecimento — e o motivo
pelo qual as fases seguintes estão documentadas mesmo sem serem construídas.

O truque é que **nenhum gargalo precisa de escala real para ser observado**. Todos
aparecem numa máquina só, se você estreitar o recurso certo de propósito. O ciclo é
sempre o mesmo, e é nele que está o aprendizado:

> montar o cenário → **prever** o que vai quebrar → medir → aplicar a correção → medir
> de novo

Prever antes de medir é o passo que a maioria pula, e é o único que ensina a calibrar
intuição. Errar a previsão vale mais que acertar.

| # | Exercício | Como estreitar | O que ensina | Custo |
| --- | --- | --- | --- | --- |
| 1 | **Esgotar o pool** | `max_connections=20` no Postgres, subir 3 réplicas | Por que PgBouncer existe; que o limite chega antes da CPU | Baixo |
| 2 | **Conexões ociosas** | 5 mil conexões WS, tráfego zero | O número real de memória por conexão — a estimativa deste doc vira medida | Baixo |
| 3 | **Fan-out burro** | 300 conexões num canal, serializando por conexão | A diferença entre serializar 1 vez e 300 vezes, em números | Baixo |
| 4 | **Tempestade de reconexão** | Matar uma réplica com tudo conectado | Por que jitter e recuo exponencial não são detalhe | Médio |
| 5 | **Varredura de partição** | `EXPLAIN` com e sem `channel_id` no filtro | *Partition pruning* na prática; que particionar pode piorar | Baixo |
| 6 | **Deploy sem queda** | Reiniciar réplicas em sequência, conectado | Que o `RESUME` é otimização e o HTTP é a garantia | Médio |

Os exercícios 1, 3 e 5 são os que mais pagam: custam uma tarde cada, e cada um derruba
uma intuição errada que quase todo mundo carrega.

O exercício 4 é o mais instrutivo de todos, porque é o único em que **a correção não
está no servidor.** O servidor está correto; quem precisa mudar é o cliente, esperando
um intervalo aleatório antes de reconectar. Sem jitter, um deploy vira um ataque de
negação de serviço contra a própria aplicação — e é um comportamento que nenhum teste
unitário jamais pega.

### O que não vale implementar

Para a natureza deste projeto, estes ficam no papel, e é decisão consciente:

| Item | Por quê |
| --- | --- |
| Backup com restauração testada | É disciplina de operação, não de arquitetura |
| Autoescalamento | Precisa de carga real e variável para fazer sentido |
| Redis particionado | Só depois de o exercício 3 mostrar o Redis saturando |
| Multi-região | Nenhum aprendizado novo pelo custo que cobra |
| Monitoramento com alerta e plantão | O painel ensina; o alerta só interrompe o jantar |

O **painel de métricas, esse vale** — e vale cedo. Não para vigiar produção, mas porque
sem ele os seis exercícios acima não têm leitura: você vê que ficou lento e não sabe
onde. Medição é pré-requisito de todos eles.

## Custo de cada decisão adiada

Para quando a tentação de antecipar aparecer:

| Decisão adiada | Custo de adiar | Custo de antecipar |
| --- | --- | --- |
| Separar o gateway | Baixo — é um `import` e um `Dockerfile` | Dois deploys desde o dia um |
| PgBouncer | Baixo — é um container e uma string de conexão | Mais uma peça para operar |
| Réplica de leitura | Médio — exige separar as queries | Complexidade sem ganho |
| Kubernetes | Baixo enquanto forem 2 serviços | Alto, permanente |
| Sharding de Postgres | **Alto** — reescreve o acesso a dados | Altíssimo |
| Trocar o tipo do ID | **Altíssimo** | — já feito, de propósito |

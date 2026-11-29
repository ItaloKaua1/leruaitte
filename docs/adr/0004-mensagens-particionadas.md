# 0004 — `messages` particionada por `RANGE (id)`

**Status:** Aceito · 2026-11-29

## Contexto

`messages` é a única tabela do Leruaitte que cresce sem teto. Todas as outras são
limitadas por quantidade de gente ou de canais; mensagens crescem com o tempo e com o
uso, para sempre.

Uma comunidade ativa de mil pessoas gera na ordem de 10 mil mensagens por dia. Em dois
anos, dezenas de milhões de linhas, com dois índices cada.

O ponto decisivo: **`ALTER TABLE` não converte tabela comum em particionada.** É preciso
criar a nova, copiar tudo, trocar os nomes — com indisponibilidade proporcional ao
tamanho. Fazer no dia zero custa uma migração a mais. Fazer depois custa uma madrugada
e um plano de contingência.

## Decisão

`messages` nasce particionada por `RANGE (id)`, com **uma partição por mês**. Como o ID
é snowflake ([ADR 0002](0002-identificadores-snowflake.md)), particionar por ID é
particionar por tempo — os limites de cada partição são os snowflakes do primeiro
instante de cada mês.

```sql
CREATE TABLE messages (...) PARTITION BY RANGE (id);

CREATE TABLE messages_2026_12 PARTITION OF messages
    FOR VALUES FROM (/* snowflake de 2026-12-01 */) TO (/* snowflake de 2027-01-01 */);
```

Com três consequências assumidas:

1. **Índices na tabela-mãe**, propagados: `(channel_id, id DESC)` para histórico e
   cursor; único parcial `(channel_id, nonce)` para deduplicação.
2. **Sem `FOREIGN KEY`.** `channel_id` e `author_id` são validados na aplicação. FK em
   tabela particionada de alto volume cobra em toda escrita e atrapalha o `DETACH` de
   partições antigas.
3. **Criar partição é tarefa agendada**, nunca manual: um job mensal cria a do mês
   seguinte com antecedência e alerta se falhar.

## Alternativas

**Tabela única, sem partição.** Simples, e o Postgres aguenta dezenas de milhões de
linhas bem. Descartada só pelo custo de converter depois: é a única opção aqui cuja
reversão exige indisponibilidade.

**Partição por `HASH (channel_id)`.** Distribui a escrita entre partições e permitiria
um `UNIQUE (channel_id, nonce)` global de verdade. Descartada porque elimina a razão
principal de particionar: com hash, mensagens antigas e novas ficam misturadas em toda
partição, e não há como arquivar ou descartar por idade. O ganho de distribuição é
menor que o de manutenção, porque a consulta quente já é servida por
`(channel_id, id DESC)` em qualquer um dos dois desenhos.

**Partição por `RANGE (created_at)`.** Equivalente em efeito, mas exigiria a coluna
`created_at` — que o snowflake torna redundante — e a chave primária teria de incluí-la.
Particionar pelo ID dá o mesmo resultado com uma coluna a menos.

**Armazenamento dedicado (Cassandra, ScyllaDB).** É para onde sistemas deste tipo vão em
escala muito maior. Descartado: um banco a mais para operar, sem transação com o resto
do domínio, para um volume que o Postgres atende com folga por anos.

## Consequências

**Ganhamos:** cada consulta de canal toca uma ou duas partições, não a tabela inteira
(*partition pruning*); `VACUUM` e `REINDEX` trabalham por partição; arquivar o passado
é `DETACH PARTITION`, instantâneo; o índice quente fica pequeno o bastante para caber em
memória.

**Perdemos:** mais objetos no banco; o `autogenerate` do Alembic não entende
particionamento — a DDL vai à mão na migração; e a unicidade de `nonce` passa a ser
local a cada partição.

**Vigiar:**

1. **Partição faltando é erro de escrita em produção**, e acontece à meia-noite do dia
   primeiro. O job roda adiantado e precisa de alerta próprio. É a falha mais provável
   desta decisão.
2. **Consulta sem `channel_id` nem faixa de `id` varre todas as partições** — pior que a
   tabela única. Toda consulta nova em `messages` precisa ser olhada com `EXPLAIN`.
3. **Reenvio na virada do mês escapa da deduplicação.** A janela real de retry é de
   segundos; aceito. Se incomodar, a guarda vira `SET NX` no Redis com TTL curto.
4. **A primeira migração define a epoch.** Mudar a epoch do snowflake depois invalida
   todos os limites de partição já criados.

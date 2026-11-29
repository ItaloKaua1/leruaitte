# 0002 — Identificadores snowflake em `BIGINT`

**Status:** Aceito · 2026-11-29

## Contexto

Toda tabela precisa de chave primária, e `messages` vai crescer sem teto. A escolha do
tipo de ID amarra quatro coisas de uma vez: tamanho do índice, estratégia de paginação,
chave de particionamento e se o ID pode ser gerado sem ida ao banco.

Trocar o tipo da chave primária depois é uma migração de dias com indisponibilidade —
é a decisão mais difícil de reverter do projeto inteiro.

## Decisão

**Snowflake de 64 bits, gerado na aplicação, armazenado em `BIGINT`.**

```
 1 bit   sinal, sempre 0 (mantém o número positivo)
41 bits  milissegundos desde a epoch do Leruaitte (2026-01-01T00:00:00Z) — ~69 anos
10 bits  id do worker, de 0 a 1023 — vem de LERUAITTE_WORKER_ID
12 bits  sequência dentro do mesmo milissegundo — 4096 ids/ms/worker
```

Em `app/core/snowflake.py`, com relógio monotônico e espera ativa se a sequência
estourar dentro do mesmo milissegundo.

Consequências diretas no resto do desenho:
- `created_at` não existe onde há snowflake — a data sai do ID.
- Paginação é por cursor sobre o ID (`before` / `after`), nunca por `offset`.
- `messages` particiona por `RANGE (id)`, que é range de tempo ([ADR 0004](0004-mensagens-particionadas.md)).
- **O ID viaja como string no JSON.** `Number` em JavaScript perde precisão acima de
  2^53; um snowflake passa disso desde o primeiro dia.

## Alternativas

**`BIGSERIAL` / `IDENTITY`.** Barato e simples, mas: exige ida ao banco para saber o ID
(atrapalha o envio otimista e a inserção em lote), vaza a contagem de registros
("quantos usuários esse app tem?") e é enumerável por quem quiser raspar o conteúdo.

**UUIDv4.** Gerável no cliente, não vaza nada, mas é aleatório: 16 bytes por índice, e
inserção em posição aleatória do B-tree fragmenta a página. Em tabela de alto volume de
escrita, isso é exatamente o pior caso. E não serve de cursor ordenado.

**UUIDv7 / ULID.** Resolvem a ordenação e são ordenáveis no tempo — a alternativa de
verdade. Descartados por dois motivos: ocupam 128 bits contra 64 (o dobro em cada índice
e em cada chave estrangeira, e `messages` é a tabela com mais índice por linha), e a
precisão de milissegundo com componente aleatório não dá garantia de unicidade por
worker sem coordenação — o snowflake dá, com a sequência.

Se a coordenação de `WORKER_ID` virar um estorvo operacional de verdade, UUIDv7 é o
substituto natural, e este ADR é substituído.

## Consequências

**Ganhamos:** ID conhecido antes do `INSERT` (essencial para o envio otimista e para
publicar o evento no mesmo fluxo), ordem global sem coluna extra, cursor de graça, chave
de particionamento de graça, metade do espaço de índice de um UUID.

**Perdemos:** cada processo que gera ID precisa de um `WORKER_ID` distinto. Dois
processos com o mesmo worker e no mesmo milissegundo geram colisão.

**Vigiar:**

1. **`WORKER_ID` duplicado** é a falha séria desta decisão, e ela é silenciosa — aparece
   como violação de PK esporádica, difícil de diagnosticar. O valor vem do ambiente; o
   deploy precisa garantir unicidade (índice ordinal do StatefulSet, do container, ou
   reserva no Redis no startup). **Não tem padrão em produção:** sem `WORKER_ID`
   definido, a aplicação não sobe.
2. **Relógio voltando atrás** (NTP) gera ID menor que o anterior. O gerador detecta e
   espera o relógio alcançar, em vez de emitir ID fora de ordem.
3. **Serialização do ID como número** em qualquer ponto novo do contrato. É o bug mais
   provável desta decisão, e se manifesta tarde, como "a mensagem some ao recarregar".

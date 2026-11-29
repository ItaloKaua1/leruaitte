# 0001 — Monolito modular com módulos de domínio

**Status:** Aceito · 2026-11-29

## Contexto

O Leruaitte tem duas cargas com perfis muito diferentes: requisições HTTP (CPU, curtas,
sem estado) e conexões WebSocket (memória, longas, com estado). O alvo é milhares de
pessoas simultâneas, e o time é pequeno.

A estrutura atual (`app/api/<recurso>.py`, com `models/` e `schemas/` paralelos) funciona
para dois ou três recursos. O v1 já tem seis domínios: identidade, comunidades, canais,
mensagens, permissões e tempo real.

As forças em jogo:
- Microsserviços agora custam deploy, rede, observabilidade distribuída e transações
  distribuídas — para um time pequeno, antes de haver qualquer carga medida.
- Um monolito sem fronteira interna vira, em alguns meses, um monolito impossível de
  separar quando a carga chegar.
- A separação que a carga **vai** exigir é previsível: gateway e API escalam por motivos
  diferentes.

## Decisão

Um único processo FastAPI, organizado em **módulos de domínio** com fronteiras
explícitas:

```
app/modules/{identity,communities,channels,messages,realtime}/
  models.py  schemas.py  service.py  router.py
```

Com quatro regras de fronteira:

1. `router` traduz HTTP e não decide nada.
2. `service` contém a regra, não conhece HTTP, e levanta exceção de domínio.
3. **Um módulo importa outro pelo `service`, nunca pelo `models`.**
4. `realtime` é desenhado como se já fosse um processo separado: fala com os outros
   módulos por `service` e com o resto do mundo pelo barramento de eventos.

A regra 3 é a que importa. É ela que transforma "extrair o gateway" em mover uma pasta,
em vez de desemaranhar `JOIN`s entre domínios.

## Alternativas

**Manter `app/api/<recurso>.py` com `models/`, `schemas/`, `services/` paralelos.**
Convenção atual do `CLAUDE.md`. Descartada porque espalha um conceito por quatro pastas
distantes: mexer em "mensagens" vira uma caçada. Também não oferece lugar natural para
a fronteira que vamos precisar.

**Microsserviços desde o início.** Descartada: paga todo o custo operacional antes de
ter qualquer evidência de onde a fronteira deve ficar. Fronteira errada escolhida cedo
é mais cara que monolito nenhum.

**Monolito sem estrutura de módulos.** Descartada: é a opção que parece mais rápida nos
primeiros dois meses e impede a fase 2 inteira.

**Arquitetura hexagonal completa (portas, adaptadores, casos de uso).** Descartada por
excesso de cerimônia para o tamanho do time. Pegamos a parte que paga — `service` sem
HTTP — e deixamos o resto.

## Consequências

**Ganhamos:** um deploy, uma transação, um lugar para depurar; e uma linha de corte já
desenhada para quando o gateway precisar sair.

**Perdemos:** API e gateway escalam juntos até a fase 2. Uma réplica a mais de gateway
traz junto uma réplica a mais de API, ociosa. É desperdício aceito, e pequeno nesta
escala.

**Vigiar:** a regra 3. É a primeira a ser violada quando alguém tem pressa, a violação
é silenciosa (o código funciona), e cada violação encarece a extração futura. Um teste
de arquitetura que falha em `from app.modules.X.models import` dentro de outro módulo
custa barato e vale a pena.

**Efeito colateral:** esta decisão alterou a convenção de estrutura do `CLAUDE.md`, que
foi atualizado junto, em 2026-11-29. A convenção anterior (`app/api/<recurso>.py` com
`models/` e `schemas/` paralelos) não vale mais.

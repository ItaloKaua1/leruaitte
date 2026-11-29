# 0005 — JWT de acesso curto + refresh opaco rotativo

**Status:** Aceito · 2026-11-29

## Contexto

Precisamos autenticar dois canais com exigências diferentes: requisições HTTP (muitas,
curtas, sem estado) e conexões WebSocket (poucas, longas, com estado). O repositório já
traz `pyjwt` e `pwdlib` em `app/core/security.py`.

A tensão clássica: JWT não consulta o banco — é rápido e escala — mas por isso mesmo
**não pode ser revogado**. Um token roubado vale até expirar. Sessão em banco revoga na
hora, mas paga uma consulta por requisição.

Há ainda a pergunta de onde o front guarda o token. `localStorage` é confortável e é
onde XSS vai buscar primeiro.

## Decisão

Dois tokens, com papéis separados.

| Token | Formato | Vida | Onde fica |
| --- | --- | --- | --- |
| Acesso | JWT HS256 (`sub`, `sid`, `iat`, `exp`) | 15 min | Memória do front |
| Refresh | 256 bits aleatórios, opaco | 30 dias | Cookie `HttpOnly` `Secure` `SameSite=Lax` |

- O JWT **não carrega permissão**. Permissão muda a qualquer momento; token é um
  retrato congelado. Permissão é calculada por requisição e, no gateway, mantida em
  cache invalidado por evento.
- O refresh é guardado **hasheado** (SHA-256 — é um segredo aleatório de 256 bits, não
  uma senha humana; argon2 aqui seria custo sem ganho).
- **O refresh rotaciona a cada uso.** Reuso de um refresh já gasto é o sinal clássico de
  roubo: revoga a família de sessões inteira e força login.
- O gateway relê a sessão no banco a cada `IDENTIFY` e `RESUME`, e derruba na hora
  conexão de sessão revogada.
- Ações destrutivas (trocar senha, excluir comunidade, transferir posse) validam a
  sessão no banco sempre — não aceitam só o JWT.

## Alternativas

**Sessão opaca em banco, sem JWT.** Revogação imediata, simples de raciocinar.
Descartada pela consulta de sessão em toda requisição — caminho direto para o pool de
conexões virar o primeiro gargalo ([07 — Escala](../arquitetura/07-escala-e-evolucao.md)
lista isso como o item 1).

**JWT de vida longa, sem refresh.** Mais simples, e inaceitável: logout não desloga,
troca de senha não derruba sessão, conta comprometida continua comprometida por dias.

**Sessão em Redis.** Rápida e revogável. Descartada porque faz o Redis virar dependência
crítica do login — queda de Redis passaria de "tempo real degradado" para "ninguém
entra". Mantemos o Redis como peça descartável de propósito.

**Refresh em `localStorage` em vez de cookie.** Descartada: é o alvo direto de XSS.
`HttpOnly` tira o token do alcance de JavaScript, e o custo é lidar com CSRF —
endereçado por `SameSite=Lax` e pelo fato de o refresh ser um `POST` dedicado.

## Consequências

**Ganhamos:** verificação de acesso sem tocar no banco; revogação real via refresh;
detecção de roubo pelo reuso; o token mais valioso fora do alcance de JavaScript.

**Perdemos:** uma janela de até 15 minutos em que um JWT de uma sessão revogada ainda
é aceito pelas rotas comuns.

**Essa janela é a consequência central desta decisão, e é aceita conscientemente.**
É mitigada em três frentes: vida curta, gateway revalidando no banco a cada
`IDENTIFY`/`RESUME`, e ações destrutivas sempre validadas no banco. Se um dia for
inaceitável, o caminho é uma denylist de `sid` no Redis com TTL de 15 minutos — barato,
e não exige mudar nada do resto.

**Vigiar:**

1. **Rotação de refresh em requisições concorrentes.** Duas abas renovando ao mesmo
   tempo: uma vence, a outra apresenta um refresh que acabou de ser rotacionado e é
   lida como roubo, deslogando a pessoa sem motivo. Precisa de uma janela de carência
   de alguns segundos em que o refresh anterior ainda é aceito — e o teste para isso
   precisa ser escrito, porque é a falha mais provável aqui.
2. **`JWT_SECRET_KEY` com o valor padrão em produção.** Precisa falhar no startup, alto
   e claro, fora de desenvolvimento.
3. **Relógio desalinhado entre réplicas** faz `exp` divergir. Pequena tolerância no
   `decode` e NTP nas máquinas.

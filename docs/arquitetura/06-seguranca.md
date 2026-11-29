# 06 — Segurança

## Senhas

`pwdlib` com argon2id, via `app/core/security.py`. Nunca reimplementado, nunca chamado
direto de uma rota. Já está no repositório e não muda.

- Mínimo de 10 caracteres. Sem regra de "uma maiúscula e um símbolo" — regra de
  composição empurra para `Senha@123` e não aumenta a entropia real.
- Comparação em tempo constante (o `verify` da pwdlib já garante).
- Login com e-mail inexistente **executa o hash mesmo assim**, contra um hash falso.
  Sem isso, o tempo de resposta diz quais e-mails estão cadastrados.

## Sessões

Dois tokens, com papéis distintos. Ver
[ADR 0005](../adr/0005-autenticacao-jwt-refresh.md).

| Token | Formato | Vida | Onde fica |
| --- | --- | --- | --- |
| Acesso | JWT HS256 | 15 min | Memória do front, nunca em `localStorage` |
| Refresh | 256 bits aleatórios, opaco | 30 dias | Cookie `HttpOnly` `Secure` `SameSite=Lax` |

O JWT de acesso carrega `sub` (id do usuário), `sid` (id da sessão), `exp` e `iat`. Não
carrega permissão: permissão muda a qualquer momento, e token é um retrato congelado.

**O refresh rotaciona a cada uso.** Usar um refresh já usado é o sinal clássico de token
roubado — a resposta é revogar a família de sessões inteira e forçar login. Detectar
vale mais do que o incômodo de um logout ocasional.

### A janela de 15 minutos

Revogar uma sessão não invalida imediatamente o JWT de acesso que já saiu. É o preço de
não consultar o banco a cada requisição. Mitigações:

1. Vida curta (15 min) limita a janela;
2. O gateway, que mantém a conexão aberta, **relê a sessão no banco** a cada
   `IDENTIFY`/`RESUME` e derruba conexão de sessão revogada na hora;
3. Ações destrutivas (trocar senha, excluir comunidade, transferir posse) validam a
   sessão no banco, sempre — não aceitam só o JWT.

Se essa janela um dia for inaceitável, o caminho é uma denylist de `sid` no Redis com
TTL de 15 minutos. Barato, mas ainda não necessário.

## WebSocket

- Token vai no frame `IDENTIFY`, **nunca** na query string. Query string entra em log de
  proxy, histórico de navegador e cabeçalho `Referer`.
- Conexão sem `IDENTIFY` em 10 segundos é fechada.
- A permissão é verificada **na assinatura** (`SUBSCRIBE` a um canal) e **de novo** no
  fan-out, contra o conjunto de permissões em cache na conexão. Perder cargo invalida
  o cache daquele membro via evento `ROLE_UPDATE`.
- Origem é validada contra `CORS_ORIGINS` no handshake. WebSocket **não** é protegido
  pela política de mesma origem do navegador; sem essa checagem, qualquer site abre uma
  conexão com o cookie da pessoa.

## Permissões

Bitmask em `BIGINT`. Cabe num inteiro, compara com um `AND`, cresce até 63 bits sem
tocar no esquema.

| Bit | Nome | O que libera |
| --- | --- | --- |
| 0 | `VIEW_CHANNEL` | Ver o canal e seu histórico |
| 1 | `SEND_MESSAGES` | Escrever |
| 2 | `MANAGE_MESSAGES` | Apagar mensagem de outra pessoa, fixar |
| 3 | `MANAGE_CHANNELS` | Criar, editar, reordenar, excluir canal |
| 4 | `MANAGE_ROLES` | Criar cargo e atribuir (só até o próprio nível) |
| 5 | `KICK_MEMBERS` | Remover membro |
| 6 | `BAN_MEMBERS` | Banir |
| 7 | `CREATE_INVITE` | Gerar convite |
| 8 | `MANAGE_COMMUNITY` | Nome, ícone, configurações |
| 9 | `CONNECT_VOICE` | Entrar na Varanda (fase 2) |
| 10 | `SPEAK_VOICE` | Falar na Varanda (fase 2) |
| 62 | `ADMINISTRATOR` | Tudo; curto-circuita o cálculo |

Ordem do cálculo, uma vez, em `app/modules/communities/permissions.py`:

```
1. dono da comunidade        -> todas as permissões, fim
2. base = união dos cargos do membro (inclui @todos)
3. se base & ADMINISTRATOR   -> todas as permissões, fim
4. sobrescritas de canal por cargo:    base &= ~deny; base |= allow
5. sobrescrita de canal do membro:     base &= ~deny; base |= allow
```

Três regras que não se negociam:

- **O cálculo mora num lugar só**, com tabela de casos no teste. Permissão espalhada por
  rota é exatamente como esse tipo de sistema vaza.
- **Negação antes de permissão**, em cada nível. A sobrescrita mais específica vence a
  mais genérica.
- **Ninguém atribui cargo acima do próprio.** `MANAGE_ROLES` é limitado pela `position`
  do cargo mais alto de quem atribui. Sem isso, moderador vira dono em dois cliques.

## Limites de uso

Token bucket no Redis, chaveado por usuário (ou por IP, quando anônimo).

| Alvo | Limite | Motivo |
| --- | --- | --- |
| `POST /auth/login` | 5 / 15 min por IP + e-mail | Força bruta |
| `POST /auth/register` | 3 / h por IP | Criação em massa |
| `POST /channels/{id}/messages` | 5 / 5 s por canal | Flood |
| Escrita, geral | 30 / min por usuário | Rede de segurança |
| Frames do gateway | 120 / min por conexão | Cliente com defeito ou malicioso |
| Conexões WS | 10 por usuário | Vazamento de conexão no front |

Estourar o limite devolve `429` com `Retry-After`. No gateway, fecha com `4008`.

A chave de login combina **IP e e-mail**: só por IP pune uma rede inteira atrás de NAT;
só por e-mail deixa um atacante distribuído passar.

## Cabeçalhos e CORS

- CORS já vem de `settings.cors_origins` ([`app/core/config.py`](../../leru-back/app/core/config.py)).
  Lista explícita, nunca `*` — `allow_credentials=True` com `*` é inválido e os
  navegadores rejeitam, de todo jeito.
- `Strict-Transport-Security`, `X-Content-Type-Options: nosniff`,
  `Referrer-Policy: strict-origin-when-cross-origin` e um `Content-Security-Policy`
  restritivo entram no proxy reverso, não na aplicação.
- Conteúdo de mensagem **nunca** vira HTML. O front renderiza texto; se um dia houver
  markdown, a sanitização é no cliente, com allowlist, e o servidor continua guardando
  o texto cru.

## Segredos

- `JWT_SECRET_KEY` vem do ambiente. O padrão em `config.py` é só para desenvolvimento e
  precisa falhar ruidosamente em produção — um `assert` no startup quando
  `ENVIRONMENT != "development"`.
- `leru-back/.env` nunca é commitado. Variável nova entra em `Settings` **e** em
  `.env.example`.
- Rotação do segredo de JWT derruba todas as sessões de acesso; as de refresh
  sobrevivem, porque são opacas e vivem no banco. É de propósito: dá para rotacionar
  sem deslogar o mundo.

## Dados pessoais

Decidido agora porque é caro de retrofitar:

- Guardamos o mínimo: e-mail, handle, nome de exibição, hash de senha. Sem telefone,
  sem data de nascimento, sem endereço.
- **IP é dado pessoal.** Fica em `sessions.ip` para a pessoa ver os próprios logins, e
  no log de acesso por 30 dias. Nada mais.
- Excluir conta anonimiza (`deactivated_at`, `email` e `handle` substituídos por valor
  derivado do `id`) e preserva as mensagens. A conversa é de todo mundo que participou,
  não só de quem falou. O texto de interface precisa deixar isso claro **antes** de a
  pessoa confirmar.
- Log nunca registra conteúdo de mensagem, token ou senha. Registra `request_id`,
  `user_id`, rota e duração.

## O que fica para depois

| Item | Quando |
| --- | --- |
| 2FA (TOTP) | Antes de a plataforma abrir para fora |
| Verificação de e-mail | Junto com o primeiro convite público |
| Denylist de `sid` no Redis | Se a janela de 15 min virar problema real |
| Log de auditoria por comunidade | Quando houver moderação com mais de uma pessoa |
| Varredura de conteúdo / denúncias | Antes de qualquer comunidade pública |

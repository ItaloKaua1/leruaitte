# Leruaitte

Monorepo com back-end FastAPI + PostgreSQL e front-end React/Vite.
Responda e escreva comentários/commits em português (pt-BR).

## Estrutura

```
leru-back/    API FastAPI (Python 3.12), SQLAlchemy 2.0, Alembic, JWT
leru-front/   SPA React 19 + TypeScript + Vite
docs/         Arquitetura e registro de decisões (ADR)
docker-compose.yml   Postgres + backend + frontend
.github/workflows/ci.yml   CI: pytest (back) + lint/build (front)
```

`docs/` é a fonte de verdade sobre **como o sistema é construído e por quê**; este
arquivo é a fonte de verdade sobre **convenções de código e design system**. Antes de
mudar a forma do sistema, leia [`docs/README.md`](docs/README.md) — e, se a mudança
contrariar um ADR, abra um ADR novo em vez de reescrever o antigo.

O banco de desenvolvimento é o do `docker-compose.yml`, não um PostgreSQL instalado na
máquina — os dois competem pela porta 5432.

## Comandos

Back-end (rode de dentro de `leru-back/`, com a venv ativa):

| Ação | Comando |
| --- | --- |
| Instalar deps | `pip install -r requirements-dev.txt` |
| Subir só o banco | `docker compose up -d db` (da raiz) |
| Rodar a API | `fastapi dev app/main.py` |
| Lint | `ruff check .` |
| Formatar | `ruff format .` |
| Testes | `pytest` |
| Criar migração | `alembic revision --autogenerate -m "descricao"` |
| Aplicar migrações | `alembic upgrade head` |

Front-end (de dentro de `leru-front/`):

| Ação | Comando |
| --- | --- |
| Instalar deps | `npm ci` |
| Dev server | `npm run dev` (porta 5173) |
| Lint | `npm run lint` (oxlint) |
| Build | `npm run build` (`tsc -b` + vite build) |

Tudo junto, da raiz: `docker compose up --build`.

## Convenções

**Idioma do código**
- **Identificador de código e rota de API em inglês; tudo que uma pessoa lê, em pt-BR.**
  Inglês: tabela, coluna, model, campo, classe, função, variável, rota
  (`/communities/{id}/channels`), nome de evento (`MESSAGE_CREATE`) e de permissão
  (`SEND_MESSAGES`). Português: texto de interface, mensagem de erro exibida,
  comentário, commit, documentação.
- Conteúdo **não** é código: `slug` de canal (`ideias-e-projetos`) e nome de comunidade
  seguem em pt-BR.
- **URL do front é interface, logo pt-BR** (`/entrar`, `/criar-comunidade`) — o
  componente é que fica em inglês (`SignInPage`). Rota de API continua em inglês.
  Classe CSS acompanha os tokens, ou seja, pt-BR.
- A ponte entre os dois é a tabela de vocabulário de `docs/arquitetura/02-dominio.md`,
  e ela é normativa: `Community` é sempre "comunidade", nunca "servidor" ou "espaço".
  Ver [ADR 0007](docs/adr/0007-idioma-do-codigo.md).

**Back-end**
- Config vem sempre de `app/core/config.py` (`settings`), nunca de `os.environ` direto.
  Variáveis novas entram como campo em `Settings` **e** em `leru-back/.env.example`.
- O código de domínio é organizado em **módulos**, não em camadas globais
  ([ADR 0001](docs/adr/0001-monolito-modular.md)):

  ```
  app/modules/<domínio>/     identity, communities, channels, messages, realtime
    models.py    tabelas SQLAlchemy        — não conhece HTTP
    schemas.py   Pydantic de entrada/saída — nunca é o mesmo objeto do model
    service.py   regra de negócio          — não levanta HTTPException
    router.py    APIRouter                 — não contém regra de negócio
  ```

  `app/api/v1.py` agrega os routers dos módulos e é registrado em `app/main.py`.
  `app/core/` e `app/db/` seguem como estão.
- **Um módulo importa outro pelo `service`, nunca pelo `models`.** `messages` chama
  `channels.service.get_channel_for_write(...)`; não faz `JOIN` em `channels` direto.
  É a fronteira que mantém os módulos separáveis — e a primeira a ser violada com pressa.
- `service` levanta exceção de domínio (`PermissionDenied`, `ChannelNotFound`);
  `app/core/errors.py` traduz para `problem+json`. É o que permite o gateway WebSocket,
  que não tem requisição HTTP, chamar o mesmo serviço.
- Acesso ao banco via dependência `get_db` de `app/db/session.py`.
- Todo model novo precisa ser importado em `app/db/base.py`, senão o `alembic --autogenerate`
  não enxerga a tabela.
- Senha e JWT só através de `app/core/security.py` (pwdlib/argon2 + pyjwt). Não reimplemente hash.
- Type hints em todas as funções — o `ruff` cobra isso (regra `ANN`), exceto em `tests/` e `alembic/`.
- Lint e formatação são do `ruff` (`ruff.toml`, linha de 100 colunas). Não use black/flake8/isort.

**Front-end**
- TypeScript estrito; o build quebra em erro de tipo (`tsc -b` roda antes do vite).
- O back-end libera CORS só para `http://localhost:5173` (ajustável via `CORS_ORIGINS`).

**Comentários**
- Comentário é exceção, não regra: só quando o *porquê* não é óbvio pelo código.
- O mais resumido possível — uma linha, direto. Nada de repetir o que o código já diz,
  cabeçalho de arquivo, bloco separador ou docstring de função trivial.
- Em português, como o resto do projeto.

**Testes**
- `pytest` usa `TestClient` com a fixture `client` de `tests/conftest.py`.
- Antes de considerar uma tarefa pronta, rode `ruff check . && ruff format --check . && pytest` no back
  e `npm run lint && npm run build` no front — é exatamente o que a CI roda.

## Design System & UI Rules

Fonte única de verdade visual do Leruaitte (direção inicial, v0.1).

> **Nunca invente cor, fonte, tamanho, espaçamento, raio ou estilo fora do que está nesta
> seção — em nenhuma tela, nem agora nem no futuro.** Se uma tela precisar de algo que não
> existe aqui, pare e pergunte antes de implementar. Não improvise um valor novo, não puxe
> paleta de biblioteca de componentes, não use hex literal dentro de componente.

Os tokens vivem em `leru-front/src/styles/tokens.css`. No código, **sempre** a variável CSS
(`var(--cor-pessego)`), nunca o hex.

**Conceito:** comunidade, conversa e voz, com jeito próprio de acolher. Base escura, ações
quentes, espaço para cada conversa. Carvão + pêssego, letras expressivas, linguagem acolhedora.

### 01 — Cores semânticas

| Token | Hex | Uso |
| --- | --- | --- |
| `--cor-fundo` | `#15171C` | Fundo da aplicação |
| `--cor-superficie` | `#1E2128` | Painéis, barras laterais, cartões |
| `--cor-elevada` | `#292D36` | Camada acima da superfície: campos, hover, menus |
| `--cor-pessego` | `#FFAD73` | Ação primária, destaque, marca |
| `--cor-presenca` | `#79D6AF` | Presença "disponível", estado positivo |
| `--cor-texto` | `#F5F2EC` | Texto principal |
| `--cor-secundario` | `#ADB3C0` | Texto de apoio, rótulos, ícones inativos |
| `--cor-erro` | `#FF939C` | Erro, destrutivo, alerta |

Regras:
- São essas oito. Não existe nona cor. Variação só por `color-mix()` dos tokens acima.
- **Texto sobre pêssego é escuro** (`--cor-fundo`), nunca claro. Contraste 9.80:1.
- Todos os pares da paleta passam WCAG AA; a maioria passa AAA. Qualquer combinação nova
  precisa ser medida antes de entrar.
- **Nenhum estado depende só de cor.** Presença, erro e seleção carregam também forma,
  ícone ou texto.
- Hierarquia de profundidade é `fundo` → `superfície` → `elevada`. Não use sombra para criar
  elevação; use a cor da camada.

### 02 — Tipografia

| Token | Família | Uso |
| --- | --- | --- |
| `--fonte-titulo` | Bricolage Grotesque | Títulos, números grandes, marca |
| `--fonte-corpo` | Inter | Corpo, rótulos, interface |

- Título: **Bold**. Só Bricolage Grotesque, só em título.
- Escala, em `px/px`:

| Papel | Tamanho / linha | Token |
| --- | --- | --- |
| Corpo | 16 / 24 | `--texto-corpo` |
| Rótulo | 14 / 20 | `--texto-rotulo` |
| Apoio | 12 / 18 | `--texto-apoio` |

- Nada de corpo abaixo de 12px. Não crie tamanho intermediário fora dessa escala.

### 03 — Espaçamento e alvos

- Escala única: **4, 8, 12, 16, 24, 32** (`--esp-1` … `--esp-8`). Nenhum valor fora dela.
- **8px em controles**, **12px em painéis** — vale para padding interno, gap e raio
  (`--raio-controle`, `--raio-painel`).
- **Alvo de interação mínimo: 44×44px** (`--alvo-min`), com pelo menos 8px entre alvos.

### 04 — Logo

- Arquivo: `leru-front/public/Icon-lero.svg`. Dois balões formando um "L".
- Tamanhos: **24px, 40px, 64px** (`--logo-p`, `--logo-m`, `--logo-g`). Só esses três.
- Assinatura monocromática. **Sem distorcer o símbolo, sem efeito, sem sombra, sem gradiente.**
  Sempre com espaço livre ao redor para respirar.
- Wordmark `Leruaitte` sempre com L maiúsculo e o resto em caixa baixa.

### 05 — Componentes

**Botões** — estados obrigatórios: padrão, hover, foco, desabilitado.
- Primário: fundo pêssego, texto escuro. **Uma ação primária por contexto.**
- Secundário: para ações de apoio, usando `--cor-secundario`.
- **Foco sempre visível**: anel de 2px com offset de 2px, contraste mínimo 3:1.
  Nunca remova o outline sem substituir.

**Campos**
- Fundo `--cor-elevada`, rótulo visível (nunca só placeholder), erro junto do campo.
- Dica de teclado quando houver: `Enter envia · Shift + Enter quebra a linha`.

**Canais**
- Sempre prefixados por `#` e em caixa baixa: `#papo-geral`, `#boas-vindas`,
  `#ideias-e-projetos`, `#compartilha-aí`.
- Agrupados por `CONVERSAS` e `SALAS DE VOZ` (rótulos em caixa alta, `--texto-apoio`).

**Presença** — cor **mais** forma, nunca cor sozinha:

| Estado | Marca | Cor |
| --- | --- | --- |
| Disponível | `●` cheio | `--cor-presenca` |
| Ausente | `◐` meio | `--cor-pessego` |
| Não perturbe | `⊖` barrado | `--cor-erro` |
| Offline | `○` vazado | `--cor-secundario` |

**Movimento**
- Discreto, a serviço do significado. Respeite `prefers-reduced-motion`.
- Nada de uma duração única para tudo; nada de animar `width`/`height`.

### 06 — Voz e linguagem

Tudo em pt-BR. Acolhedor, com personalidade, **sem gíria forçada**.

- Convite: "Chega junto." · "Tem lugar pra mais um." · "A conversa começa aqui."
- Ações nomeadas pelo que fazem: "Criar comunidade", "Entrar na chamada", "Silenciar",
  "Convidar gente".
- Sala de voz é **Varanda**.
- Respeite o tempo e o jeito de cada pessoa — sem urgência artificial, sem contagem regressiva.

### A confirmar

Derivado por falta de especificação — revisar antes de virar regra:
- Raio de borda reaproveita o 8/12 de controles/painéis.
- Hover e desabilitado do botão primário saem de `color-mix()` sobre o pêssego.

## Cuidados

- Nunca commitar `leru-back/.env`. A chave real do JWT vai por variável de ambiente;
  o default em `config.py` é só para desenvolvimento.
- O projeto fica dentro do OneDrive — evite rodar comandos que reescrevam `node_modules`
  ou `.venv` em massa sem necessidade, a sincronização fica pesada.
- Branch principal: `main`.

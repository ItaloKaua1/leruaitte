# Leruaitte

Monorepo com back-end FastAPI + PostgreSQL e front-end React/Vite.
Responda e escreva comentários/commits em português (pt-BR).

## Estrutura

```
leru-back/    API FastAPI (Python 3.12), SQLAlchemy 2.0, Alembic, JWT
leru-front/   SPA React 19 + TypeScript + Vite
docker-compose.yml   Postgres + backend + frontend
.github/workflows/ci.yml   CI: pytest (back) + lint/build (front)
```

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

**Back-end**
- Config vem sempre de `app/core/config.py` (`settings`), nunca de `os.environ` direto.
  Variáveis novas entram como campo em `Settings` **e** em `leru-back/.env.example`.
- Rotas ficam em `app/api/<recurso>.py` como `APIRouter`, registradas em `app/main.py`.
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

## Cuidados

- Nunca commitar `leru-back/.env`. A chave real do JWT vai por variável de ambiente;
  o default em `config.py` é só para desenvolvimento.
- O projeto fica dentro do OneDrive — evite rodar comandos que reescrevam `node_modules`
  ou `.venv` em massa sem necessidade, a sincronização fica pesada.
- Branch principal: `main`.

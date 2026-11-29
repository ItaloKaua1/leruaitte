# 0007 — Código em inglês, produto em pt-BR

**Status:** Aceito · 2026-11-29

> Decisão de cultura do projeto, não técnica — por isso ficou em aberto até o aval
> explícito. Registrado no `CLAUDE.md` na mesma data.

## Contexto

O `CLAUDE.md` estabelece: respostas, comentários e commits em pt-BR. O design system
fala "Varanda", `#papo-geral`, "Chega junto". O produto é brasileiro, e isso é parte da
identidade, não acidente.

Resta decidir o que acontece com **identificador de código**: nome de tabela, classe,
campo, rota, variável. As opções não são duas — são três, e a terceira é a que
costuma acontecer sem ninguém decidir.

## Decisão

**Identificador de código e rota de API em inglês. Tudo que uma pessoa lê, em pt-BR.**

| Em inglês | Em português |
| --- | --- |
| Tabela, coluna, model, campo | Texto de interface |
| Classe, função, variável | Mensagem de erro (`title` do problem+json) |
| Rota de **API** (`/api/v1/communities/{id}/channels`) | **URL do front** (`/entrar`, `/criar-comunidade`) |
| Nome de evento (`MESSAGE_CREATE`) | Comentário de código, mensagem de commit |
| Nome de permissão (`SEND_MESSAGES`) | Documentação (esta pasta) |
| Nome de componente (`SignInPage`) | Classe CSS e token (`.botao`, `--cor-pessego`) |
| | Conteúdo: `slug` de canal, nome de comunidade |

Duas fronteiras que a primeira versão desta tabela não previa, resolvidas pelo mesmo
critério — *quem lê isto, uma pessoa ou o compilador?*

- **URL do front é interface.** Aparece na barra de endereços, é lida em voz alta e
  compartilhada por link. Fica em pt-BR, e por isso `SignInPage` (código) responde em
  `/entrar` (interface). Rota de API é contrato entre máquinas e segue em inglês.
- **CSS é pt-BR**, em contradição aparente com a regra. Não é exceção: o `CLAUDE.md` já
  estabelece os tokens em português (`var(--cor-pessego)`), e o design system é a
  linguagem do produto, não do framework. Classe nova acompanha os tokens.

A ponte entre os dois vive na tabela de vocabulário de
[02 — Domínio](../arquitetura/02-dominio.md), e é normativa: `Community` é sempre
"comunidade", nunca "servidor" ou "espaço".

## Alternativas

**Tudo em português, inclusive o código.** `class Comunidade`, `tabela mensagens`,
`/comunidades/{id}/canais`. Coerente com a identidade do projeto, e honesto. Descartada
por duas fricções concretas: o framework e as bibliotecas são em inglês, então toda
linha mistura mesmo assim (`comunidade.members`, `session.query(Mensagem).filter_by`);
e nomes de domínio em português ganham plural e gênero irregulares que a convenção de
ORM não prevê (`membros_cargos`? `permissao_overrides`?).

**Deixar como vier.** É o que acontece por omissão: `Message` numa tabela, `canal` na
outra, `getUsuario` numa função. Descartada — é a pior das três, sem exceção. Ter uma
regra qualquer vale mais do que ter a regra perfeita.

## Consequências

**Ganhamos:** código sem costura com o ecossistema; rotas e campos previsíveis para
qualquer pessoa que chegue depois; nenhuma decisão de plural ou gênero no meio de uma
migração.

**Perdemos:** uma tradução mental constante entre o que o produto chama de "Varanda" e
o que o código chama de `Channel(kind="voice")`. Essa distância é real, e é onde o bug
de entendimento nasce.

**Vigiar:**

1. **Vocabulário divergindo.** O dia em que "comunidade" virar "servidor" em metade da
   interface, a tabela de vocabulário parou de ser lida. Ela é a parte desta decisão
   que exige manutenção.
2. **Conteúdo não é código.** `slug` de canal é conteúdo em pt-BR (`ideias-e-projetos`),
   e continua assim. A regra vale para o identificador, nunca para o dado.
3. **Mensagem de erro em inglês vazando para a interface.** Exceção de biblioteca não
   pode chegar à pessoa como está — por isso o `title` do `problem+json` é sempre texto
   nosso, escrito em pt-BR ([05 — API](../arquitetura/05-api-e-contratos.md)).

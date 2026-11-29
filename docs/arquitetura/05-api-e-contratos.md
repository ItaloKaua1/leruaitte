# 05 — API e contratos

## Forma

- Base: **`/api/v1`**. A versão está no caminho porque é a única forma de versionamento
  que o navegador, o log e o `curl` mostram sem esforço.
- Recursos no **plural, em inglês, em caixa baixa**: `/communities`, `/channels`,
  `/messages`. Ver [ADR 0007](../adr/0007-idioma-do-codigo.md).
- Aninhamento **no máximo em dois níveis**. `/communities/{id}/channels` existe;
  `/communities/{id}/channels/{id}/messages` não — vira `/channels/{id}/messages`,
  porque o `id` do canal já é global.
- O gateway WebSocket vive **fora** do versionamento REST, em `/gateway`. Ele tem
  contrato próprio, descrito em [04 — Tempo real](04-tempo-real.md).

## Endpoints do v1

| Método | Rota | O que faz |
| --- | --- | --- |
| `POST` | `/auth/register` | Cria conta |
| `POST` | `/auth/login` | Abre sessão, devolve o par de tokens |
| `POST` | `/auth/refresh` | Rotaciona o refresh e renova o acesso |
| `POST` | `/auth/logout` | Revoga a sessão atual |
| `GET` | `/users/me` | Perfil da pessoa autenticada |
| `PATCH` | `/users/me` | Atualiza perfil |
| `GET` | `/users/me/communities` | Comunidades da pessoa (barra de comunidades) |
| `POST` | `/communities` | Cria comunidade |
| `GET` | `/communities/{id}` | Detalhe, canais e cargos |
| `PATCH` | `/communities/{id}` | Atualiza |
| `DELETE` | `/communities/{id}` | Exclusão lógica |
| `GET` | `/communities/{id}/members` | Lista membros (cursor) |
| `DELETE` | `/communities/{id}/members/{user_id}` | Remove membro ou sai |
| `POST` | `/communities/{id}/invites` | Cria convite |
| `POST` | `/invites/{code}` | Entra na comunidade pelo convite |
| `POST` | `/communities/{id}/channels` | Cria canal |
| `PATCH` | `/channels/{id}` | Atualiza canal |
| `PATCH` | `/communities/{id}/channels/order` | Reordena em lote |
| `DELETE` | `/channels/{id}` | Exclusão lógica |
| `GET` | `/channels/{id}/messages` | Histórico (cursor) |
| `POST` | `/channels/{id}/messages` | Envia mensagem |
| `PATCH` | `/messages/{id}` | Edita a própria mensagem |
| `DELETE` | `/messages/{id}` | Apaga (própria, ou com permissão) |
| `PUT` | `/channels/{id}/read-state` | Marca até onde leu |

Reordenar canal é **uma** requisição em lote, não uma por canal. Arrastar um canal no
meio de vinte não pode virar vinte `PATCH` numa rede ruim.

## Paginação

Sempre por cursor, nunca por `offset`. O `id` snowflake já é um cursor ordenado — não
há coluna extra nem `ORDER BY created_at`.

```
GET /api/v1/channels/99/messages?before=1234567890&limit=50
GET /api/v1/channels/99/messages?after=1234567890&limit=50
```

- `limit` entre 1 e 100, padrão 50.
- `before` pagina para trás (rolar o histórico). `after` pagina para frente
  (reconciliar depois de reconectar). Mutuamente exclusivos.
- Resposta: `{"items": [...], "has_more": true}`. Sem `total` — contar o conjunto todo
  é caro e ninguém usa o número.

`offset` degrada linearmente com a profundidade e pula ou repete item quando há escrita
concorrente. Num histórico de conversa, escrita concorrente é o estado normal.

## Erros

[RFC 9457](https://www.rfc-editor.org/rfc/rfc9457), `application/problem+json`:

```json
{
  "type": "https://leruaitte.app/errors/permission-denied",
  "title": "Você não pode escrever neste canal",
  "status": 403,
  "detail": "O cargo @todos não tem a permissão SEND_MESSAGES em #avisos.",
  "instance": "/api/v1/channels/99/messages"
}
```

- **`title` é texto de interface**, em pt-BR, pronto para a pessoa ler. Segue a voz do
  design system: direto, sem culpar, sem jargão.
- `detail` é para quem está depurando. Pode ser técnico. Nunca contém dado de outra
  pessoa nem detalhe interno que ajude a enumerar recursos.
- `type` é estável e versionado. É por ele que o front decide o que fazer — nunca pela
  string de `title`.

Erro de validação acrescenta `errors`, com o caminho do campo:

```json
{
  "type": "https://leruaitte.app/errors/validation",
  "title": "Confere esses campos",
  "status": 422,
  "errors": [
    { "field": "content", "message": "Máximo de 4000 caracteres." }
  ]
}
```

### Códigos

| Código | Quando | Cuidado |
| --- | --- | --- |
| `400` | Requisição malformada | |
| `401` | Sem token, token expirado ou inválido | O front tenta `/auth/refresh` uma vez |
| `403` | Autenticado, mas sem permissão | |
| `404` | Não existe **ou** não é visível para quem pede | Nunca devolva `403` onde `404` esconde melhor |
| `409` | Conflito de estado (slug em uso, convite esgotado) | |
| `422` | Validação | |
| `429` | Limite de uso | Sempre com `Retry-After` |
| `5xx` | Erro nosso | `detail` genérico; o diagnóstico vai para o log, com `request_id` |

**`404` para recurso invisível** não é detalhe de implementação: devolver `403` para uma
comunidade privada confirma que ela existe. Quem não pode ver, não distingue.

## Idempotência

Toda escrita precisa tolerar ser repetida — rede cai entre o commit e a resposta, e o
cliente reenvia.

- `POST /channels/{id}/messages` recebe `nonce` do cliente (ULID gerado no front). A
  unicidade `(channel_id, nonce)` vive no banco; repetição devolve `200` com a mensagem
  já criada, não `201` com uma segunda.
- `POST /invites/{code}` em quem já é membro devolve `200` com o `Membership` existente.
- `PATCH` e `DELETE` são naturalmente idempotentes. `DELETE` de algo já apagado é `204`.

## Contrato com o front

- O schema OpenAPI do FastAPI é a fonte de verdade. O front **gera** os tipos a partir
  dele; ninguém escreve `interface Message` à mão nos dois lados.
- Toda resposta tem um modelo Pydantic de saída explícito (`response_model`). Model
  SQLAlchemy nunca é serializado direto — é assim que `password_hash` vaza.
- `id` snowflake **viaja como string** no JSON. `Number` em JavaScript perde precisão
  acima de 2^53, e um snowflake passa disso. Este é um erro que só aparece em produção,
  meses depois, como "a mensagem some ao recarregar".

## Mudanças de contrato

| Mudança | Compatível? | Como fazer |
| --- | --- | --- |
| Campo novo opcional na resposta | Sim | Direto |
| Campo novo obrigatório na requisição | Não | Opcional com padrão primeiro, obrigatório depois |
| Renomear campo | Não | Dois campos, depreciar o antigo, remover numa versão maior |
| Remover campo | Não | Marcar deprecado no OpenAPI, medir uso, remover |
| Apertar validação | Não | Medir quanto do tráfego quebraria antes |

Enquanto o front for o único cliente e sair no mesmo deploy, dá para ser mais direto.
A disciplina acima começa a valer quando houver um app móvel em campo — versão de app
velha não atualiza porque pedimos.

# ADR 0002: Banco Proprio e Contrato Interno do Messaging & AI

## Status

Aceito.

## Contexto

O ADR 0001 definiu o FastAPI Messaging & AI como servico separado, com PostgreSQL compartilhado no mesmo cluster e ownership logico por servico. Ao criar o esqueleto do servico foi preciso decidir:

- Como separar fisicamente as tabelas de cada servico.
- Como o FastAPI obtem dados do Django (ex.: cliente de uma conversa) sem acessar as tabelas do Core.
- Como os servicos se autenticam entre si.
- Como o tenant de um webhook e resolvido.

## Decisao

- Cada servico tem seu proprio database no mesmo cluster PostgreSQL: `atendepro` (Django) e `atendepro_messaging` (FastAPI). Nao existem chaves estrangeiras entre eles; o FastAPI guarda `tenant_id` e `customer_id` como UUIDs simples.
- O FastAPI usa SQLAlchemy async e Alembic para o proprio schema.
- O Django expoe uma API interna em `/internal/v1/`, separada da API publica `/api/v1/`. O primeiro contrato e `POST /internal/v1/customers/resolve/`: busca o cliente pelo telefone ou cria um lead (`lead.created_from_conversation`).
- Autenticacao servico-a-servico por token compartilhado (`INTERNAL_SERVICE_TOKEN`) no header `Authorization: Bearer`, comparado em tempo constante. Tokens JWT de usuarios nao sao aceitos na API interna.
- O tenant de um webhook e resolvido pela `ChannelAccount` identificada pela chave na URL (`/webhooks/{webhook_key}`), depois da validacao da assinatura HMAC. O payload nunca define o tenant.
- Idempotencia por `(channel_account_id, external_event_id)` em `webhook_events`.
- Segredos de canais sao criptografados em repouso (Fernet, `ENCRYPTION_KEY`).
- Falha do Django nao descarta mensagens: a conversa fica sem `customer_id` e a vinculacao e tentada de novo na proxima mensagem.
- Nesta fase a ingestao roda dentro da requisicao do webhook. Na fase 2 o webhook apenas registra o evento e um worker com Redis processa.

## Consequencias Positivas

- A regra "um servico nao escreve nas tabelas do outro" passa a ser garantida pelo banco, nao so por convencao.
- Separar o banco do Messaging no futuro (fase 4) vira uma troca de `DATABASE_URL`.
- O contrato interno e explicito, versionado e testado nos dois lados.

## Consequencias Negativas

- Nao ha joins nem integridade referencial entre dados do Core e do Messaging; referencias podem ficar orfas (ex.: cliente anonimizado no Django).
- Token compartilhado e simples, mas nao identifica qual servico chamou nem expira. Deve evoluir para tokens por servico ou mTLS quando houver mais servicos.
- A rota `/internal/v1/` precisa ser bloqueada no proxy/rede em producao.
- Enquanto a ingestao for sincrona, uma lentidao do Django atrasa a resposta do webhook (limitada por `CORE_TIMEOUT_SECONDS`).

## Alternativas Consideradas

### Schemas separados no mesmo database

Vantagem:

- Um unico database para administrar.

Desvantagem:

- Mais facil cruzar a fronteira por engano (um usuario com acesso aos dois schemas, joins acidentais).

### FastAPI lendo as tabelas do Django diretamente

Desvantagem:

- Viola o ADR 0001 e acopla o Messaging ao schema interno do Core.

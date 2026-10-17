# ADR 0005: Confirmações automáticas com Redis, arq e fila de saída

## Status

Aceito.

## Contexto

A fase 2 traz Redis (filas, rate limit, tarefas) e confirmações automáticas de horário. O envio real por WhatsApp só chega na fase 3, e a arquitetura define que automações e envio pertencem ao serviço de Mensagens, enquanto a agenda pertence ao Core: a automação nunca muda um horário sozinha.

## Decisao

- **Redis** (imagem oficial `redis:7`) para cache e contadores de throttle do Core (banco 0) e para a fila do worker e o rate limit dos webhooks no Messaging (banco 1). Nunca guarda dado de negócio.
- **Worker com arq** no Messaging (`uv run arq app.worker.WorkerSettings`), com duas tarefas periódicas: pedir confirmações (a cada 10 min) e entregar a fila de saída (a cada 20 s). Sem Celery no Core.
- **Quem decide o quê**: o Core escolhe os horários que precisam de pedido (`POST /internal/v1/confirmations/due/`, entre 2 h e 24 h antes, uma vez por horário, com `select_for_update(skip_locked)`) e é o único que confirma ou cancela (`POST /internal/v1/confirmations/respond/`). O Messaging escolhe o canal da empresa, confere o consentimento (WhatsApp e Instagram exigem consentimento registrado no Core), escreve o texto e interpreta a resposta "SIM"/"NÃO".
- **Fila de saída (outbox)**: toda mensagem de saída é gravada como `queued` na mesma transação que a criou; o worker entrega com até 5 tentativas (1 min, 5 min, 15 min, 1 h), registrando cada uma em `delivery_attempts`. Falha definitiva (canal sem saída, destino recusou) para na hora.
- **Link público assinado** (`django.core.signing`, sem tabela) em cada pedido: `/confirmar/<token>` no painel mostra o horário e permite confirmar ou cancelar até o início. Funciona hoje, sem WhatsApp, e continua útil depois.
- **Tela "Confirmações"** para a recepção: horários em aberto do dia (padrão amanhã), quem já respondeu, botão de WhatsApp com a mensagem e o link, e "confirmou por telefone".
- **Canal genérico** ganha saída: POST assinado (HMAC, mesmo segredo da conta) em `outbound_url`, para o chat interno e testes locais.

## Consequencias

- Sem conta de canal, o pedido automático é pulado (registrado no log do worker) e a recepção usa a tela "Confirmações"; o horário continua marcado como "pedido feito" para não sair em dobro quando um canal for configurado depois.
- Quem tiver o link pode confirmar ou cancelar aquele horário (e só ele) até o início; trocar o `SECRET_KEY` invalida os links enviados.
- Na fase 3, o adaptador de WhatsApp implementa `send` e o mesmo pipeline passa a entregar sozinho.

## Alternativas

- Celery + Beat no Core: mais peças para operar e colocaria a automação no serviço errado.
- Enfileirar a entrega direto no Redis a partir da requisição: perderia mensagens se o Redis caísse no meio; a fila no banco é transacional.
- Tabela de tokens para o link: desnecessária, já que o link é idempotente e vale só até o horário.

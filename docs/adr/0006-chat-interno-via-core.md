# ADR 0006: Chat interno no painel, com o Core repassando ao serviço de Mensagens

## Status

Aceito.

## Contexto

A fase 2 traz o chat interno: a equipe precisa ler e responder, no painel, as conversas dos clientes em qualquer canal (hoje o genérico; na fase 3 WhatsApp e Instagram). As conversas pertencem ao serviço de Mensagens, mas a arquitetura define que o frontend fala só com o Django, que é quem conhece usuários, empresas e permissões.

## Decisao

- O serviço de Mensagens expõe uma **API interna de conversas** (`/internal/v1/conversations...`), autenticada pelo `INTERNAL_SERVICE_TOKEN` e sempre filtrada pelo `tenant_id` informado: listar (com prévia e não lidas), abrir com as últimas mensagens, responder, marcar como lida e encerrar/reabrir. Conversa de outra empresa responde 404.
- O Core ganha o módulo `conversations` (sem modelos) em `/api/v1/conversations/`: confere login, empresa e permissão (`conversations.view` / `conversations.reply`, dados a proprietário, administrador e equipe), repassa com o `tenant_id` da requisição e completa cada conversa com o cliente do CRM (nome só de clientes da própria empresa). Se o serviço de Mensagens cair, responde 503 com mensagem clara.
- Cliente HTTP do Core: `httpx` (o mesmo do serviço de Mensagens), em `integrations/messaging.py`.
- A resposta da equipe vai para a **fila de saída** (ADR 0005) com o autor em `meta`; o worker entrega com retentativas. A auditoria do Core registra o envio sem o texto (minimização, LGPD).
- "Não lida" é uma marca por conversa (`staff_read_at`), compartilhada pela equipe: abrir ou responder a conversa a marca como lida. Uma mensagem nova do cliente reabre conversas encerradas.
- Sem WebSocket por enquanto: o painel consulta a conversa aberta a cada 5 s, a lista a cada 15 s e o contador do menu a cada 30 s.

## Consequencias

- Duas chamadas por ação (painel → Core → Mensagens), em troca de um único lugar para autenticação e permissões e de nenhum acesso cruzado a tabelas.
- A leitura é da equipe, não de cada pessoa: quem abre a conversa a tira da lista de não lidas para todos.
- Com volume maior, a consulta periódica pode ser trocada por eventos em tempo real (SSE/WebSocket) sem mudar os contratos.

## Alternativas

- Frontend chamando o serviço de Mensagens direto: exigiria validar JWT e permissões lá também, duplicando regras do Core.
- Copiar conversas para o banco do Core: quebraria a regra de dono único dos dados.
- `urllib` da biblioteca padrão no lugar do `httpx`: menos uma dependência, mais código próprio para timeouts, erros e testes.

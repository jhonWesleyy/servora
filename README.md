# AtendePro

SaaS multiempresa (multi-tenant) para negócios de serviço: começa por barbearias e foi
pensado para servir também a clínicas, salões, estúdios de estética, oficinas e escolas.
Reúne agenda, clientes, orçamentos, ordens de serviço e a equipe de cada empresa num
painel único, com a base pronta para atendimento por WhatsApp, Instagram e IA.

Desenvolvido por [@jhonWesleyy](https://github.com/jhonWesleyy).

## Funcionalidades

- **Agenda** do dia (grade por profissional) e da semana, com horários livres calculados
  pelo servidor, remarcação, confirmação, falta, cancelamento com "Desfazer", sugestão do
  próximo horário livre e atalhos de teclado.
- **Confirmações automáticas**: um dia antes, o cliente recebe o pedido de confirmação com um
  link para confirmar ou cancelar; a resposta "SIM"/"NÃO" pela conversa também vale. A
  recepção acompanha tudo na tela "Confirmações" e cobra quem não respondeu pelo WhatsApp.
- **Conversas (chat interno)**: a recepção lê e responde, no painel, as mensagens dos
  clientes de todos os canais, com contador de não lidas, ligação com a ficha do cliente e
  situação de entrega de cada resposta.
- **Clientes**: busca, cadastro, histórico de horários, orçamentos e OS de cada cliente e
  registro de consentimento de comunicação por canal (LGPD).
- **Orçamentos** com itens, desconto, validade e envio do resumo pelo WhatsApp; um
  orçamento aprovado vira **ordem de serviço** com responsável, previsão e andamento.
- **Configurações**: serviços, profissionais com expediente semanal, folgas e bloqueios,
  dados da empresa (fuso horário e cor de destaque) e **equipe** com convites por e-mail
  (ou link pelo WhatsApp).
- **Conta**: confirmação de e-mail e "Esqueci minha senha" por link enviado ao endereço da conta.
- **Multiempresa de verdade**: cada registro pertence a uma empresa, e toda consulta é
  filtrada por ela; uma pessoa pode trabalhar em mais de uma empresa com papéis diferentes.
- **Multissegmento**: o vocabulário das telas muda conforme o segmento ("Barbeiro" ou
  "Profissional", "Horário" ou "Agendamento").

## Arquitetura

Híbrida e deliberadamente simples (não são microsserviços completos):

```text
React + TypeScript + Vite (SPA)
        │ HTTP/JSON + JWT
        ▼
Django Core SaaS ──── PostgreSQL (banco do Core)
        ▲
        │ API interna (/internal/v1/, token de serviço)
        │
FastAPI Messaging & AI ──── PostgreSQL (banco do Messaging)
        ▲
        │ webhooks assinados (HMAC)
WhatsApp, Instagram, chat interno, provedores de IA
```

- **`core_saas/`**: Django 5.2 + DRF, monolito modular e fonte da verdade dos dados
  transacionais: empresas, identidade, permissões, CRM, agenda, orçamentos, OS e auditoria.
- **`messaging_ai/`**: FastAPI + SQLAlchemy assíncrono, dono de conversas, mensagens e
  eventos de webhook. Nunca acessa as tabelas do Core: conversa com ele só pela API interna.
- **`frontend/`**: SPA em React 19, TanStack Query, React Hook Form + Zod, Tailwind CSS e
  componentes sobre Radix UI.

Detalhes em [`docs/architecture.md`](docs/architecture.md) e nas decisões registradas em
[`docs/adr/`](docs/adr/).

### Decisões que valem destacar

- **Isolamento entre empresas**: a empresa vem do cabeçalho `X-Tenant-ID`, mas só é aceita
  se o usuário tiver vínculo ativo nela; chaves estrangeiras graváveis só aceitam registros
  da mesma empresa. Há testes que provam que o acesso cruzado falha.
- **Agenda à prova de corrida**: `check_slot` decide se um horário cabe, e uma restrição de
  exclusão no PostgreSQL impede dois horários sobrepostos mesmo em requisições simultâneas.
- **Sessão segura no navegador**: o access token fica só em memória; o refresh token vive
  num cookie httpOnly, é trocado a cada uso e invalidado ao sair.
- **Auditoria** dos eventos críticos (login, mudanças de acesso, consentimentos, situações
  de horários, orçamentos e OS).
- **Automação com fila de saída**: mensagens são gravadas na mesma transação e entregues por
  um worker com novas tentativas; a automação nunca altera a agenda sozinha, pede ao Core
  ([ADR 0005](docs/adr/0005-confirmacoes-automaticas-redis.md)).
- **Convites por link de uso único** (o banco guarda só o hash do token), com as regras de
  quem pode dar ou tirar acesso de quem ([ADR 0004](docs/adr/0004-convites-por-link.md)).
- **E-mails com fila no banco**: gravados na transação da ação, enviados logo após o commit e
  reenviados se o provedor falhar; o corpo (que leva links com token) é apagado depois do
  envio, o registro sai da fila depois de 90 dias, e "esqueci minha senha" não revela quem tem conta ([ADR 0007](docs/adr/0007-envio-de-email.md)).

## Como rodar localmente

Pré-requisitos: Docker (PostgreSQL e Redis), [uv](https://docs.astral.sh/uv/) (Python 3.14) e Node.js.

```bash
# 1. Banco de dados (na raiz do repositório)
docker compose up -d --wait

# 2. Django Core (http://localhost:8000)
cd core_saas
cp .env.example .env            # ajuste os valores
uv sync
uv run python manage.py migrate
uv run python manage.py seed_demo   # dados de demonstração (só com DEBUG)
uv run python manage.py runserver   # os e-mails aparecem neste log em desenvolvimento
uv run python manage.py send_emails --loop   # outro terminal: novas tentativas e e-mails de senha (aparecem aqui)

# 3. Frontend (http://localhost:5173, encaminha /api para o Django)
cd frontend
npm install
npm run dev

# 4. Opcional: Messaging & AI (http://localhost:8001)
cd messaging_ai
cp .env.example .env            # INTERNAL_SERVICE_TOKEN igual ao do core_saas/.env
uv sync
uv run alembic upgrade head
uv run uvicorn app.main:app --reload --port 8001
uv run arq app.worker.WorkerSettings   # worker: pedidos de confirmação e entrega de mensagens
```

Logins de demonstração (senha `demo-atendepro`):

| E-mail | Papel |
|---|---|
| `demo@atendepro.local` | Proprietário |
| `equipe@atendepro.local` | Equipe (recepção) |

## Testes e qualidade

```bash
cd core_saas    && uv run pytest && uv run ruff check . && uv run pyright
cd messaging_ai && uv run pytest && uv run ruff check .
cd frontend     && npm test && npm run typecheck && npm run lint && npm run build
```

## Organização do código

```text
core_saas/
  common/         bases compartilhadas (modelo por empresa, mixins de view, documentos com itens)
  tenants/        empresas, sequências numéricas por empresa
  identity/       usuários, vínculos, login JWT, convites, confirmação de e-mail e nova senha
  emails/         fila de saída de e-mails e os modelos das mensagens
  conversations/  chat interno (repassa ao serviço de Mensagens)
  permissions/    papéis e códigos de permissão
  crm/            clientes, etiquetas, consentimentos
  scheduling/     serviços, profissionais, expediente, bloqueios, horários, disponibilidade
  quotes/         orçamentos
  work_orders/    ordens de serviço
  audit/          registro de auditoria
  integrations/   API interna para os outros serviços
messaging_ai/app/ canais, conversas, webhooks e cliente da API do Core
frontend/src/
  lib/            cliente HTTP, sessão, empresa atual, datas, vocabulário
  components/ui/  componentes visuais reutilizáveis
  features/       uma pasta por área (agenda, customers, documents, settings...)
docs/             arquitetura e ADRs
```

## Roteiro

1. **Fase 1** (concluída): Core, esqueleto do Messaging, contratos internos e o painel web.
2. **Fase 2** (em andamento): Redis, worker, confirmações automáticas, chat interno e envio de
   e-mail já prontos; falta levar o processamento dos webhooks para o worker.
3. **Fase 3**: integração real com WhatsApp e Instagram, políticas de IA por empresa e
   transferência para atendimento humano.
4. **Fase 4**: cobrança recorrente e observabilidade avançada.

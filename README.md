# Servora

Sistema para pequenas empresas de serviços técnicos (climatização e refrigeração,
assistência técnica, controle de pragas, manutenção predial e residencial, elétrica e
hidráulica): do pedido do cliente ao serviço feito. Reúne a agenda dos técnicos, os
clientes, os orçamentos que o cliente aprova pelo celular e as ordens de serviço num painel
único, multiempresa, pensado para quem tem de 1 a 10 técnicos e hoje se organiza pelo
WhatsApp e por planilhas.

Desenvolvido por [@jhonWesleyy](https://github.com/jhonWesleyy).

## Funcionalidades

- **Orçamento aprovado pelo cliente**: o escritório monta o orçamento (itens, desconto,
  validade) e manda pelo próprio WhatsApp um link; o cliente confere e aprova ou recusa pelo
  celular, sem login. Aprovado, a **ordem de serviço** é aberta na hora.
- **Agenda dos técnicos** do dia (grade por técnico) e da semana, com horários livres
  calculados pelo servidor a partir do expediente de cada um, remarcação, cancelamento com
  "Desfazer", sugestão do próximo horário livre e atalhos de teclado.
- **Confirmação da visita**: um dia antes, o cliente recebe o lembrete com um link para
  confirmar ou cancelar (a resposta "SIM"/"NÃO" pela conversa também vale), e o técnico não
  perde a viagem. O escritório acompanha tudo na tela "Confirmações".
- **Ordens de serviço** com técnico responsável, previsão, andamento, histórico e as
  **visitas** que executam a OS (agendadas direto da OS).
- **Tela "Hoje" do técnico**, feita para o celular: as visitas do dia em ordem, com endereço,
  referência, atalhos para mapa, ligação e WhatsApp, e os passos do atendimento ("A caminho"
  avisa o cliente pelo WhatsApp do técnico, "Iniciar" põe a OS em execução, "Concluir").
- **Endereço do atendimento**: cada cliente tem um ou mais endereços (casa, loja,
  condomínio), com referência e instruções de acesso; visitas, orçamentos e OS usam o
  principal por padrão e abrem o local no mapa.
- **Conversas (chat interno)**: o escritório lê e responde, no painel, as mensagens dos
  clientes, com contador de não lidas e ligação com a ficha do cliente.
- **Clientes**: busca, cadastro (residencial ou empresa), origem do contato (telefone,
  WhatsApp, Google, indicação), histórico de visitas, orçamentos e OS, e consentimento de
  comunicação por canal (LGPD).
- **Configurações**: serviços com duração e preço, técnicos com expediente semanal, folgas e
  bloqueios, dados da empresa (ramo, fuso horário e cor de destaque) e **equipe** com
  convites por e-mail (ou link pelo WhatsApp).
- **Conta**: confirmação de e-mail e "Esqueci minha senha" por link enviado ao endereço da conta.
- **Multiempresa de verdade**: cada registro pertence a uma empresa, e toda consulta é
  filtrada por ela; uma pessoa pode trabalhar em mais de uma empresa com papéis diferentes.
- **Custo baixo por desenho**: no plano básico as mensagens saem do WhatsApp da própria
  empresa, por links com o texto pronto, e o cliente responde pelos links públicos; nada de
  cobrança por mensagem nem biblioteca não oficial que arrisque o número da empresa
  ([ADR 0008](docs/adr/0008-foco-em-servicos-tecnicos.md)).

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
[`docs/adr/`](docs/adr/). As próximas melhorias de engenharia, em etapas, estão em
[`docs/plano-engenharia.md`](docs/plano-engenharia.md).

### Decisões que valem destacar

- **Isolamento entre empresas**: a empresa vem do cabeçalho `X-Tenant-ID`, mas só é aceita
  se o usuário tiver vínculo ativo nela; chaves estrangeiras graváveis só aceitam registros
  da mesma empresa. Há testes que provam que o acesso cruzado falha.
- **Agenda à prova de corrida**: `check_slot` decide se uma visita cabe no expediente do
  técnico, e uma restrição de exclusão no PostgreSQL impede duas visitas sobrepostas do mesmo
  técnico mesmo em requisições simultâneas.
- **Sessão segura no navegador**: o access token fica só em memória; o refresh token vive
  num cookie httpOnly, é trocado a cada uso e invalidado ao sair.
- **Auditoria** dos eventos críticos (login, mudanças de acesso, consentimentos, situações
  das visitas, orçamentos e OS, inclusive o que o cliente respondeu pelos links).
- **Automação com fila de saída**: mensagens são gravadas na mesma transação e entregues por
  um worker com novas tentativas; a automação nunca altera a agenda sozinha, pede ao Core
  ([ADR 0005](docs/adr/0005-confirmacoes-automaticas-redis.md)).
- **Links públicos assinados, sem tabela**: confirmar a visita e aprovar o orçamento usam
  tokens assinados; o do orçamento deixa de valer quando ele é revisado e reenviado, e a
  página mostra só o que o cliente precisa para decidir
  ([ADR 0008](docs/adr/0008-foco-em-servicos-tecnicos.md)).
- **Convites por link de uso único** (o banco guarda só o hash do token), com as regras de
  quem pode dar ou tirar acesso de quem ([ADR 0004](docs/adr/0004-convites-por-link.md)).
- **E-mails com fila no banco**: gravados na transação da ação, enviados logo após o commit e
  reenviados se o provedor falhar; o corpo (que leva links com token) é apagado depois do
  envio, o registro sai da fila depois de 90 dias, e "esqueci minha senha" não revela quem tem conta ([ADR 0007](docs/adr/0007-envio-de-email.md)).
- **Fronteiras entre módulos verificadas no CI**: contratos do
  [import-linter](https://import-linter.readthedocs.io/) no `pyproject.toml` de cada serviço
  (a fundação não conhece o domínio, o CRM não conhece agenda nem documentos, só `integrations`
  faz HTTP no Core, as camadas do Messaging só importam para baixo) quebram o build quando um
  import cruza a fronteira.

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

O `seed_demo` cria a "Clima Demo Climatização", com técnicos, serviços, visitas de hoje e
amanhã, uma OS e um orçamento esperando o cliente (o link de aprovação aparece na saída do
comando). Logins de demonstração (senha `demo-servora`):

| E-mail | Papel |
|---|---|
| `demo@servora.local` | Proprietário |
| `equipe@servora.local` | Equipe (escritório) |
| `tecnico@servora.local` | Equipe, ligado ao técnico Carlos Mendes (abre na tela "Hoje") |

## Testes e qualidade

```bash
cd core_saas    && uv run pytest --cov && uv run ruff check . && uv run lint-imports && uv run pyright
cd messaging_ai && uv run pytest --cov && uv run ruff check . && uv run lint-imports && uv run pyright
cd frontend     && npm run test:coverage && npm run typecheck && npm run lint && npm run build
```

O GitHub Actions ([`.github/workflows/ci.yml`](.github/workflows/ci.yml)) roda as mesmas
verificações em cada push e pull request, uma por serviço, cada uma com o próprio Postgres:
lint, formatação, fronteiras entre módulos, tipos, migrações em dia com os modelos e testes, com a
cobertura no resumo de cada execução. Testes de contagem de consultas impedem que as listas
principais fiquem mais lentas conforme os dados crescem, e o Dependabot propõe atualizações
de dependências toda semana.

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
  scheduling/     serviços, técnicos, expediente, bloqueios, visitas, disponibilidade
  quotes/         orçamentos e o link de aprovação do cliente
  work_orders/    ordens de serviço
  audit/          registro de auditoria
  integrations/   API interna para os outros serviços
messaging_ai/app/ canais, conversas, webhooks e cliente da API do Core
frontend/src/
  lib/            cliente HTTP, sessão, empresa atual, datas, telefones
  components/ui/  componentes visuais reutilizáveis
  features/       uma pasta por área (agenda, customers, documents, settings...)
docs/             arquitetura e ADRs
```

## Roteiro

1. **Fase 1** (concluída): Core, esqueleto do Messaging, contratos internos e o painel web.
2. **Fase 2** (concluída): Redis, worker, confirmações automáticas, chat interno e envio de e-mail.
3. **Fase 3** (em andamento): a operação de serviços técnicos. Aprovação do orçamento pelo
   cliente, endereço do atendimento e tela do técnico no celular (prontos),
   fechamento da OS com fotos e assinatura do cliente, PDF de orçamento e OS, e manutenção
   recorrente com lembrete (por exemplo, o plano de manutenção de ar-condicionado).
4. **Fase 4**: planos e cobrança das empresas (com plano grátis para um técnico sozinho).
5. **Fase 5**: WhatsApp oficial num plano superior (custo repassado), IA opcional com limite
   por plano, processamento dos webhooks no worker e observabilidade.

## Licença

Copyright © 2026 Jhonatta Wesley (JW.dev). Todos os direitos reservados. O uso, a cópia e a
distribuição dependem de autorização por escrito; veja [LICENSE](LICENSE).

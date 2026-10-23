# Arquitetura do Projeto

## Publico

Pequenas empresas de servicos tecnicos (de 1 a 10 tecnicos): climatizacao e refrigeracao, assistencia tecnica, controle de pragas, manutencao predial e residencial, eletrica e hidraulica, comecando por Sao Paulo. O fluxo central e o pedido do cliente virar orcamento, o orcamento aprovado pelo cliente virar ordem de servico, e a visita do tecnico ser agendada, confirmada e concluida. Ver ADR 0008.

## Decisao Arquitetural

O projeto sera construido como uma arquitetura hibrida controlada:

- Django monolito modular para o core transacional do SaaS.
- FastAPI como microservico separado para mensageria, automacao e IA.
- PostgreSQL como banco principal.
- Redis para filas, cache, rate limit, locks temporarios e processamento assincrono quando necessario.
- Frontend em React, TypeScript e Vite.

Essa decisao evita fragmentacao prematura do produto, mas isola desde o inicio a area mais volatil: canais de mensagem, webhooks, automacoes e IA.

## Visao Geral

```text
React + TypeScript + Vite
        |
        | HTTP/JSON
        v
Django Core SaaS
        |
        | PostgreSQL
        v
Dados transacionais do SaaS

FastAPI Messaging & AI
        |
        | Webhooks / APIs externas / IA providers
        v
WhatsApp, Instagram, Chat interno e modelos de IA
```

Quando houver integracao entre os dois backends:

```text
Django Core SaaS
        |
        | eventos, HTTP interno ou fila
        v
FastAPI Messaging & AI
```

## Django Core SaaS

O Django sera a fonte da verdade para os dados principais do produto.

Responsabilidades:

- CRM.
- Agenda.
- Usuarios.
- Permissoes.
- Planos.
- Orcamentos.
- Ordens de servico.
- Admin multiempresa.
- Empresas e tenants.
- Configuracoes comerciais.
- Regras transacionais.
- Auditoria principal.

O Django deve concentrar operacoes que exigem consistencia forte, controle de permissao, administracao interna e relacionamento direto com o modelo de negocio.

### Modulos do Django Core

```text
core_saas/
  tenants/
  identity/
  permissions/
  crm/
  scheduling/
  quotes/
  work_orders/
  billing/
  admin_panel/
  audit/
  integrations/
```

### Responsabilidades por Modulo

`tenants`

- Empresas.
- Configuracoes por empresa.
- Ramo de servico tecnico (segmento).
- Dados de isolamento multi-tenant.

`identity`

- Usuarios.
- Autenticacao.
- Convites.
- Vinculo entre usuario e empresa.

`permissions`

- Perfis.
- Papeis.
- Permissoes por modulo.
- Regras de acesso por tenant.

`crm`

- Clientes.
- Leads.
- Tags.
- Enderecos de atendimento (um principal por cliente; nunca apagados, so desativados).
- Historico comercial.
- Consentimentos de comunicacao.

`scheduling`

- Agenda dos tecnicos.
- Servicos.
- Tecnicos e expediente.
- Disponibilidade.
- Bloqueios.
- Visitas.
- Confirmacoes.

`quotes`

- Orcamentos.
- Itens.
- Validade.
- Aprovacao pelo cliente por link assinado (abre a ordem de servico na hora).
- Conversao para ordem de servico.

`work_orders`

- Ordens de servico.
- Status.
- Responsaveis.
- Execucao.
- Valores.
- Historico.

`billing`

- Planos.
- Limites.
- Assinaturas.
- Feature flags.
- Preparacao para cobranca recorrente.

`admin_panel`

- Administracao interna do SaaS.
- Gestao de empresas.
- Gestao de planos.
- Suporte operacional.

`audit`

- Logs de auditoria.
- Eventos criticos.
- Trilha de alteracoes.

`integrations`

- Registro de integracoes habilitadas.
- Configuracoes de providers.
- Contratos internos para comunicacao com servicos externos.

## FastAPI Messaging & AI

O FastAPI sera responsavel pela camada conversacional, por webhooks externos, por automacoes e por IA.

Responsabilidades:

- Webhooks.
- WhatsApp.
- Instagram.
- Chat interno.
- Conversas.
- Automacoes.
- IA.
- Handoff humano.
- Logs de integracao.
- Normalizacao de mensagens.
- Retentativas de envio.
- Idempotencia de eventos externos.
- Politicas de uso de IA por tenant.

Esse servico nao deve ser dono de clientes, agenda, orcamentos ou ordens de servico. Quando precisar dessas informacoes, deve consultar ou solicitar acoes ao Django Core SaaS.

### Modulos do FastAPI Messaging & AI

```text
messaging_ai/
  channels/
  webhooks/
  conversations/
  messages/
  automations/
  ai/
  handoff/
  delivery/
  integration_logs/
  policies/
```

### Responsabilidades por Modulo

`channels`

- Abstracao de canais.
- WhatsApp.
- Instagram.
- Chat interno.
- Adaptadores por provider.

`webhooks`

- Recebimento de eventos externos.
- Validacao de assinatura.
- Resolucao do tenant.
- Idempotencia.

`conversations`

- Conversas.
- Estado da conversa.
- Relacao com canal, contato e tenant.

`messages`

- Mensagens recebidas.
- Mensagens enviadas.
- Normalizacao de payloads.
- Anexos e metadados.

`automations`

- Regras de automacao.
- Triggers.
- Fluxos de resposta.
- Confirmacoes e lembretes.

`ai`

- Providers de IA.
- Prompts por tenant.
- Contexto permitido.
- Registro de uso.
- Custos e tokens.

`handoff`

- Transferencia para atendimento humano.
- Motivos de handoff.
- Status de atendimento.

`delivery`

- Envio de mensagens.
- Retentativas.
- Controle de falhas.
- Rate limit por canal.

`integration_logs`

- Logs tecnicos de integracao.
- Eventos recebidos.
- Eventos processados.
- Erros externos.

`policies`

- Politicas de uso de IA.
- Consentimento.
- Opt-out.
- Minimizacao de dados.
- Regras por tenant e por canal.

## Fronteiras Entre Servicos

O Django Core SaaS e o FastAPI Messaging & AI devem ter limites claros.

O Django e dono de:

- Empresas.
- Usuarios.
- Permissoes.
- Clientes.
- Leads.
- Agenda.
- Servicos.
- Planos.
- Orcamentos.
- Ordens de servico.
- Dados comerciais.

O FastAPI e dono de:

- Conversas.
- Mensagens.
- Eventos de webhook.
- Logs de integracao.
- Estados de automacao.
- Execucoes de IA.
- Tentativas de envio.
- Handoff humano.

## Comunicacao Entre Servicos

No MVP, a comunicacao pode comecar simples:

- HTTP interno para consultas e comandos sincronizados.
- Redis ou outro broker para tarefas e eventos assincronos quando necessario.

Padrao recomendado:

```text
FastAPI recebe webhook
FastAPI valida e normaliza mensagem
FastAPI resolve tenant e conversa
FastAPI decide automacao, IA ou handoff
FastAPI chama Django se precisar de dado transacional
FastAPI envia resposta pelo canal
FastAPI registra logs e status
```

Eventos importantes:

- `message.received`
- `message.normalized`
- `conversation.started`
- `automation.triggered`
- `ai.response.generated`
- `human_handoff.requested`
- `message.sent`
- `message.failed`
- `appointment.confirmation.requested`
- `appointment.confirmed`
- `lead.created_from_conversation`

## Banco de Dados

Banco principal: PostgreSQL.

Estrategia inicial recomendada:

- PostgreSQL compartilhado no mesmo cluster.
- Ownership logico separado por servico.
- Tabelas do core pertencem ao Django.
- Tabelas de mensagens e IA pertencem ao FastAPI.
- Nenhum servico deve alterar diretamente tabelas cujo ownership pertence ao outro.

Evolucao futura:

- Separar o banco do FastAPI Messaging & AI se houver crescimento de volume, necessidade de deploy independente, requisitos de isolamento ou carga muito diferente do core.

## Redis

Redis deve ser usado quando houver necessidade objetiva de:

- Filas.
- Cache.
- Rate limit.
- Locks temporarios.
- Controle de idempotencia.
- Retentativas.
- Tarefas assincronas.
- Agendamento de lembretes e confirmacoes.

Redis nao deve ser fonte da verdade para dados de negocio.

## Multi-Tenancy

Estrategia inicial:

- Shared database.
- Shared schema.
- `tenant_id` obrigatorio em todas as tabelas de negocio.

Regras:

- Toda consulta de negocio deve ser escopada por tenant.
- Todo evento de mensagem deve carregar tenant resolvido no servidor.
- Webhooks externos nunca devem definir tenant diretamente.
- O tenant deve ser resolvido por canal configurado, numero, conta, token ou identificador interno confiavel.
- Permissoes devem considerar tenant, papel e plano.

Evolucao futura:

- Schema por tenant ou banco por tenant apenas para clientes enterprise ou requisitos fortes de isolamento.

## Seguranca e LGPD

Requisitos desde o inicio:

- Autenticacao segura.
- Controle de acesso por tenant.
- Permissoes por papel.
- Validacao de webhooks.
- Criptografia em transito.
- Criptografia de credenciais externas em repouso.
- Logs de auditoria para eventos criticos.
- Rate limit em endpoints sensiveis.
- Protecao contra brute force.
- Menor privilegio.
- Segregacao entre dados operacionais e logs tecnicos.

LGPD:

- Registrar consentimento de comunicacao.
- Permitir opt-out.
- Minimizar dados enviados a providers externos.
- Evitar envio desnecessario de dados pessoais para IA.
- Permitir exportacao de dados do titular.
- Permitir anonimizacao ou exclusao quando aplicavel.
- Definir politica de retencao.
- Auditar acesso administrativo a dados sensiveis.

## Politica Para IA

Toda chamada de IA deve passar por uma camada de politica.

Fluxo recomendado:

```text
Mensagem recebida
  -> validacao de canal
  -> resolucao do tenant
  -> checagem de consentimento
  -> checagem de politica do tenant
  -> minimizacao de dados
  -> chamada ao provider de IA
  -> validacao da resposta
  -> envio, automacao ou handoff humano
```

Regras:

- A IA nao deve executar acoes criticas sem confirmacao transacional no Django.
- A IA pode sugerir horarios de visita, mas o agendamento real deve ocorrer no modulo de agenda do Django.
- A IA deve ter escopo limitado por tenant, segmento e plano, e e opcional: vem depois das automacoes sem IA.
- Toda execucao de IA deve registrar provider, modelo, custo estimado e resultado operacional.

## Estrategia de Evolucao

Fase 1 (concluida):

- Django Core SaaS.
- FastAPI Messaging & AI com estrutura basica.
- PostgreSQL.
- Contratos internos simples.

Fase 2 (concluida):

- Redis para filas, rate limit e tarefas.
- Confirmacoes automaticas.
- Chat interno.
- Envio de e-mail.

Fase 3 (em andamento): operacao de servicos tecnicos.

- Aprovacao do orcamento pelo cliente por link (pronta).
- Endereco do atendimento e visitas ligadas a ordem de servico (pronto).
- Tela do tecnico no celular com as visitas do dia (pronta: a caminho, iniciar e concluir).
- Fechamento da ordem de servico com fotos e assinatura do cliente.
- PDF de orcamento e de ordem de servico.
- Manutencao recorrente com lembrete (por exemplo, PMOC de climatizacao).

Fase 4:

- Planos e cobranca das empresas, com plano gratis para um tecnico sozinho.

Fase 5:

- WhatsApp oficial num plano superior, com o custo repassado. Nunca bibliotecas nao oficiais.
- IA opcional, com limite por plano.
- Processamento dos webhooks no worker.
- Observabilidade avancada.
- Separacao de banco do microservico se necessario.
- Extracao de novos servicos apenas por necessidade real.

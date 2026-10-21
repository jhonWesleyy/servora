# ADR 0001: Arquitetura Hibrida com Django e FastAPI

## Status

Aceito. O público mudou: a [ADR 0008](0008-foco-em-servicos-tecnicos.md) troca as barbearias e o multinicho por pequenas empresas de serviços técnicos; a arquitetura continua a mesma.

## Contexto

O produto sera um SaaS B2B inicialmente focado em barbearias, mas preparado para outros nichos baseados em servicos, como clinicas, saloes, estetica, oficinas, consultorias e escolas.

O sistema precisa suportar:

- CRM.
- Agenda.
- Usuarios e permissoes.
- Planos.
- Orcamentos.
- Ordens de servico.
- Admin multiempresa.
- Automacao de mensagens.
- IA.
- WhatsApp.
- Instagram.
- Chat interno.

Existem dois perfis tecnicos bem diferentes no produto:

- Core transacional do SaaS, com CRUDs, permissoes, administracao, consistencia e regras de negocio.
- Camada conversacional, com webhooks, eventos externos, automacoes, IA, retries, rate limit e trafego irregular.

## Decisao

Usar uma arquitetura hibrida controlada:

- Django como monolito modular para o Core SaaS.
- FastAPI como microservico especifico para Messaging & AI.
- PostgreSQL como banco principal.
- Redis quando necessario para filas, cache, rate limit, locks temporarios e tarefas assincronas.
- React, TypeScript e Vite no frontend.

## Django Core SaaS

O Django sera responsavel por:

- CRM.
- Agenda.
- Usuarios.
- Permissoes.
- Planos.
- Orcamentos.
- Ordens de servico.
- Admin multiempresa.
- Tenants.
- Auditoria principal.
- Regras transacionais.

## FastAPI Messaging & AI

O FastAPI sera responsavel por:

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
- Idempotencia.
- Retentativas.
- Rate limit por canal.

## Consequencias Positivas

- Mantem o core do SaaS simples, maduro e produtivo.
- Isola a complexidade de IA e mensageria.
- Permite escalar mensagens separadamente.
- Reduz risco de instabilidades externas afetarem agenda, CRM e admin.
- Facilita evoluir providers de IA e canais externos.
- Cria uma fronteira tecnica clara para uma area naturalmente assincrona.

## Consequencias Negativas

- Aumenta a complexidade operacional em relacao a um unico monolito.
- Exige contratos internos entre servicos.
- Exige autenticacao servico-a-servico.
- Exige observabilidade por servico.
- Pode haver consistencia eventual em alguns fluxos.
- Ambiente local fica um pouco mais complexo.

## Alternativas Consideradas

### Somente Django

Vantagem:

- Menor complexidade inicial.
- Um unico deploy.
- Um unico runtime.

Desvantagem:

- Mensageria, IA e webhooks ficariam acoplados ao core transacional.
- Maior risco de instabilidade externa afetar o SaaS principal.
- Menos flexibilidade para escalar conversas separadamente.

### Somente FastAPI

Vantagem:

- API moderna, tipada e leve.
- Boa experiencia para webhooks e IA.

Desvantagem:

- Exigiria construir mais infraestrutura para admin, permissoes, backoffice e CRUDs complexos.
- Menor produtividade para o core administrativo do SaaS.

### Microsservicos desde o inicio

Vantagem:

- Isolamento maximo por dominio.

Desvantagem:

- Complexidade prematura.
- Mais deploys.
- Mais observabilidade.
- Mais contratos distribuidos.
- Mais custo antes de validar o produto.

## Regras de Arquitetura

- O Django e a fonte da verdade para dados transacionais do SaaS.
- O FastAPI e a fonte da verdade para conversas, mensagens, automacoes e execucoes de IA.
- Um servico nao deve escrever diretamente nas tabelas cujo ownership pertence ao outro.
- Toda comunicacao entre servicos deve ocorrer por API interna, evento ou fila.
- Toda operacao de negocio deve ser escopada por tenant.
- Toda chamada de IA deve passar por politica de consentimento, minimizacao e validacao.
- Acoes criticas sugeridas por IA devem ser confirmadas pelo Django Core SaaS.


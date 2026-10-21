# ADR 0008: Foco em pequenas empresas de serviços técnicos

## Status

Aceito. Substitui o público descrito nas ADRs 0001 e 0003 (barbearias primeiro, multinicho depois).

## Contexto

O produto nasceu para barbearias, com a ideia de servir depois a clínicas, salões, oficinas e escolas. Uma análise do mercado de São Paulo mostrou que agenda para barbearia virou commodity: muitos concorrentes, ticket baixo e cancelamento alto. Ao mesmo tempo, o que já estava construído (agenda por profissional, orçamento que vira ordem de serviço, confirmação por link assinado, chat, equipe com papéis) é o dia a dia de outro público, mal atendido: empresas pequenas de serviços técnicos (de 1 a 10 técnicos) que hoje trabalham com WhatsApp, papel e planilha. As ferramentas de gestão de técnicos de campo existentes miram empresas médias e cobram por técnico.

Atender vários nichos ao mesmo tempo também cobrava um preço no código: o vocabulário trocado por segmento (`terms.ts`) montava frases que só funcionavam com palavras masculinas e não cabia num público em que tudo é "visita".

## Decisao

- **Público**: empresas de serviços técnicos, começando por São Paulo: climatização e refrigeração, assistência técnica, controle de pragas, manutenção predial e residencial, elétrica e hidráulica.
- **Um vocabulário só**: técnico, visita, cliente, serviço, orçamento, ordem de serviço. Os textos das telas são escritos direto, com a concordância certa; sai o vocabulário por segmento. O código e a API continuam com os nomes genéricos (`Professional`, `Appointment`, `customer`): servem ao novo público, e renomear tabelas e contratos entre os serviços custaria muito sem ganho para quem usa.
- **Segmento da empresa** (`Tenant.segment`) passa a listar só os ramos técnicos. Serve para relatórios, para o catálogo inicial de serviços e para regras próprias de um ramo no futuro (por exemplo, o plano de manutenção, PMOC, da climatização); não muda os textos das telas.
- **O orçamento é aprovado pelo cliente**: o link do orçamento (assinado, como o da confirmação de visitas) mostra itens, total e validade; aprovar abre a ordem de serviço sozinho. Enviar e aprovar pelo WhatsApp da própria empresa, sem custo.
- **Custos baixos por desenho**:
  - No plano básico, mensagens saem do WhatsApp da própria empresa por links `wa.me` com o texto pronto, e o cliente responde pelos links públicos. A API oficial do WhatsApp fica para um plano superior, com o custo repassado. Bibliotecas não oficiais que imitam o WhatsApp Web não são usadas: violam os termos da Meta e podem banir o número da empresa.
  - IA é opcional, com limite por plano, e vem depois das automações sem IA.
  - Infraestrutura enxuta (um servidor, Postgres, Redis) até as primeiras centenas de empresas.
- **Roteiro reordenado** pelo que vende neste público: aprovação do orçamento por link, endereço do atendimento, tela do técnico no celular, fechamento da OS com fotos e assinatura, PDF de orçamento e OS, manutenção recorrente com lembrete. Ficam para depois: IA, Instagram e levar o processamento dos webhooks para o worker.

## Consequencias

- Telas, mensagens, dados de demonstração e testes falam só de serviços técnicos. Dados antigos de segmento viram `other` na migração.
- Rotas do painel em português acompanham o vocabulário (`/configuracoes/tecnicos`).
- Um ramo novo entra como um valor de `Tenant.segment`, sem tocar nos textos.
- Se um dia o produto voltar a servir outro tipo de negócio, o vocabulário por segmento terá de ser refeito com concordância de gênero, e não apenas trocando palavras.

## Alternativas

- Manter barbearias com um diferencial (assinatura, recepção automática): mercado saturado e ticket baixo.
- Estética automotiva ou clínicas de estética: boas, mas a primeira tem menos dor de agenda e a segunda exige prontuário e dados de saúde (LGPD sensível).
- Renomear modelos e API (`Technician`, `Visit`): mais fiel ao domínio, mas mexe em tabelas, migrações, contrato interno com o Messaging e no SPA inteiro sem mudar nada para quem usa.

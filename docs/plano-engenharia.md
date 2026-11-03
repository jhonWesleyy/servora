# Plano de engenharia

Melhorias de engenharia para o AtendePro, em etapas que podem ser seguidas uma de cada vez.
Parte delas veio da comparação com o FlowOps (disciplina de fronteiras, observabilidade,
eventos e inteligência operacional); o resto saiu de um levantamento do próprio código em
2026-11-03.

Como usar:

- Cada etapa vira um commit (ou PR) próprio, com testes e documentação junto.
- Uma etapa só está pronta quando cumpre o **critério de pronto** e o CI está verde.
- Decisões marcadas como **decisão do dono** e dependências novas precisam de aprovação
  antes de começar.
- Ao terminar uma etapa, marque o item na tabela abaixo e registre o commit.

| Etapa | Tema | Quando | Situação |
|---|---|---|---|
| 0 | CI e fronteiras entre módulos | — | Feita (`b584828`) |
| 1 | Higiene do CI: tipos, cobertura, consultas, dependências | Antes do fechamento da OS | Feita (2026-11-03) |
| 2 | Logs estruturados e correlação entre serviços | Antes do fechamento da OS | Pendente |
| 3 | Eventos de domínio e fim do ciclo agenda ↔ OS | Antes do fechamento da OS | Pendente |
| 4 | ADR: fato, previsão e hipótese | Antes do Painel | Pendente |
| 5 | Inteligência operacional: relatórios e Painel | Depois do fechamento da OS | Pendente |
| 6 | Prontidão para produção | Fase 4/5 do roteiro | Pendente |

O roteiro de produto segue valendo: o próximo item da fase 3 é o fechamento da OS com fotos e
assinatura. As etapas 1 a 4 são pequenas e vêm antes dele porque deixam o terreno pronto; a
etapa 5 vem depois porque a OS concluída é o dado mais importante dos relatórios.

## Diagnóstico

### O que já está bom (manter)

- Isolamento entre empresas com testes de acesso cruzado, chaves estrangeiras que só aceitam
  registros da mesma empresa e um único lugar para cada regra crítica (`check_slot`,
  `confirmations.py`, `approvals.py`, `save_address`).
- Robustez de dados: restrição de exclusão contra visita sobreposta, numeração por empresa
  sem corrida, outbox para e-mails e mensagens, links assinados que expiram quando o
  documento muda.
- Decisões registradas em ADRs e convenções escritas no CLAUDE.md.
- CI com lint, formatação, migrações, testes e contratos de import nos três projetos.

### O que melhorar (com evidência)

| # | Ponto | Evidência | Etapa |
|---|---|---|---|
| D1 | O pyright não roda no CI e o Core tem um erro de tipo | README pede `uv run pyright`; `crm/admin.py:20` falha | 1 |
| D2 | Cobertura de testes não é medida | Nenhum `pytest-cov`/`coverage` nos projetos | 1 |
| D3 | Nada impede consultas N+1 nas listas | Nenhum teste usa `django_assert_num_queries`; as listas anotam e juntam dados de várias tabelas | 1 |
| D4 | Dependências não são atualizadas de forma automática | Sem `.github/dependabot.yml` | 1 |
| D5 | Sem configuração de logs; é difícil seguir uma requisição entre o Core e o Messaging | Sem `LOGGING` no `settings.py`; só 6 módulos registram logs; nenhum `request_id` | 2 |
| D6 | Agenda e OS se importam mutuamente | `scheduling/api.py:21-22` importa `work_orders`; `work_orders/api.py:10` importa `scheduling` | 3 |
| D7 | `common` depende de apps de domínio | `common/document_serializers.py` importa `crm` e `scheduling` | 3 |
| D8 | Lembretes de manutenção recorrente (fase 3) não têm onde se encaixar sem acoplar mais | Hoje cada app chama o serviço do outro diretamente | 3 |
| D9 | Não há regra escrita de como apresentar números e sugestões da IA | `docs/architecture.md` cobre a política de IA, não a natureza da informação | 4 |
| D10 | O sistema registra bem, mas não diz onde a operação está lenta | Não há nenhum relatório ou métrica para o dono | 5 |
| D11 | Arquivos grandes demais para manter com conforto | `scheduling/api.py` (481 linhas), `CustomerPage.tsx` (500), `WorkOrderPages.tsx` (403) | Contínua |
| D12 | Sem empacotamento nem deploy | Nenhum `Dockerfile`; nada sobre backup, erros em produção ou e2e | 6 |
| D13 | Sem licença no repositório | Nenhum `LICENSE` (decisão em aberto desde a fase 2) | 6 |
| D14 | Webhooks processados dentro da requisição | `webhooks/router.py:49` chama `ingest_events` direto | 6 (já no roteiro, fase 5) |

**Manutenção contínua (D11):** não vale uma etapa só para dividir arquivo. A regra é: quem
mexer num desses arquivos para uma funcionalidade nova separa antes a parte que vai tocar (por
exemplo, `scheduling/api.py` em `api/appointments.py`, `api/availability.py`,
`api/professionals.py`; `CustomerPage.tsx` em seções), num commit à parte e sem mudar
comportamento.

---

## Etapa 1 — Higiene do CI

**Objetivo:** o CI pega erro de tipo, consulta N+1 e queda de cobertura antes de chegar na `main`.

Entregas:

1. Corrigir o erro de tipo em `crm/admin.py:20` e adicionar `uv run pyright` aos jobs do Core
   e do Messaging.
2. Medir cobertura no Core e no Messaging (`pytest-cov`) e no frontend (`@vitest/coverage-v8`),
   com o relatório no resumo do job. Começar **sem** mínimo obrigatório; depois de ver os
   números, fixar um piso um pouco abaixo do atual para impedir que caia.
3. Testes de contagem de consultas (`django_assert_num_queries`) nas listas mais usadas:
   agenda do dia, clientes, orçamentos, OS e a tela "Hoje". O teste cria 1 e depois N
   registros e confirma que o número de consultas não cresce com N.
4. `.github/dependabot.yml` semanal para `uv` (dois diretórios), `npm` e GitHub Actions, com
   atualizações agrupadas para não abrir dezenas de PRs.

Critério de pronto: pyright sem erros nos dois serviços e rodando no CI; cobertura aparece em
cada execução; os testes de consultas passam e quebram se um `select_related` for removido.

**Resultado (2026-11-03):** cobertura inicial de linhas Core 94%, Messaging 87%, frontend 36%.
Os testes de consultas ficam em `core_saas/config/test_query_counts.py` (agenda do dia,
clientes, orçamentos e OS, com 1 e com 5 atendimentos completos); tirar o `work_order` do
`select_related` da agenda ou as `tags` do `prefetch_related` dos clientes faz o teste falhar.
O Dependabot não sobe Django de versão menor nem principal (fica na LTS 5.2 por decisão).
Pendente para depois: fixar o piso de cobertura e subir a do frontend, que está baixa.

Dependências novas (aprovar): `pytest-cov` (dev, Core e Messaging), `@vitest/coverage-v8`
(dev, frontend). O Dependabot é recurso do próprio GitHub.

---

## Etapa 2 — Logs estruturados e correlação entre serviços

**Objetivo:** seguir uma ação do usuário ou uma mensagem do WhatsApp do começo ao fim, por
empresa, sem expor dados pessoais.

Entregas:

1. **Core:** `LOGGING` no `settings.py` com um formatador JSON feito com a biblioteca padrão
   (sem dependência nova): `timestamp`, `level`, `logger`, `message`, `request_id`,
   `tenant_id`, `user_id`. Em desenvolvimento continua legível (formato de texto quando
   `DEBUG`).
2. Middleware de `request_id`: aceita `X-Request-ID` se vier de um proxy confiável, senão
   gera um; devolve o mesmo id na resposta; guarda num `contextvars` para os logs.
   `IsTenantMember` preenche `tenant_id`/`user_id` no contexto.
3. `integrations/messaging.py` repassa o `X-Request-ID` ao Messaging, e o `core_client` do
   Messaging repassa ao Core.
4. **Messaging:** o mesmo formato JSON e o mesmo middleware no FastAPI. O worker gera um id
   por tarefa (entrega, confirmação) e o grava junto da tentativa em `delivery_attempts`.
5. Uma linha por requisição (método, rota, status, duração em ms), sem corpo nem query string.
6. **LGPD:** os logs nunca levam telefone, e-mail, nome, texto de mensagem nem token. Um
   teste confirma que o log de uma requisição de login não contém o e-mail nem a senha.

Critério de pronto: uma resposta do chat interno mostra o mesmo `request_id` nos logs do Core
e do Messaging; testes do middleware nos dois serviços; o CLAUDE.md descreve o formato.

Decisão do dono: nenhuma. Ferramentas de coleta (Grafana Loki, Datadog etc.) ficam para a
etapa 6.

---

## Etapa 3 — Eventos de domínio e fim do ciclo agenda ↔ OS

**Objetivo:** um app avisa que algo aconteceu sem conhecer quem reage. Isso quebra o ciclo
`scheduling` ↔ `work_orders` e prepara os lembretes de manutenção recorrente.

Entregas:

1. **ADR 0009 — Eventos de domínio dentro do processo**, registrando:
   - eventos são classes simples e imutáveis (`dataclass(frozen=True)`) com `tenant_id` e
     ids, nunca o objeto do modelo;
   - `common/events.py` com `publish(event)` e o registro de handlers no `AppConfig.ready()`
     de quem reage;
   - dois tipos de handler: os que alteram dados rodam **na mesma transação** (se falharem,
     a ação inteira volta atrás); efeitos externos (e-mail, mensagem) rodam **depois do
     commit**, sempre pelas filas que já existem (outbox);
   - nomes seguem a lista de `docs/architecture.md` (`appointment.confirmed`...) e os novos
     usam o mesmo padrão `entidade.acontecimento` (`work_order.completed`, `visit.started`);
   - por que não Kafka nem Django signals: Kafka não se justifica no volume atual, e os
     signals não deixam claro o contrato do evento nem garantem a ordem com a transação.
2. Trocar a chamada direta `scheduling → work_orders.services.start_for_visit` por um evento
   `visit.started` tratado em `work_orders`. A validação "a OS precisa estar aberta para
   receber visita" passa a ser consultada pelo id, sem importar o modelo.
3. Novo contrato no import-linter: `scheduling` não importa `work_orders`. A direção que fica é
   OS → agenda (a OS lista as próprias visitas).
4. Tirar de `common/document_serializers.py` o que é de `crm` e `scheduling` (validação de
   endereço e de serviço) para um ponto de extensão que cada app registra, e criar o contrato
   "`common` não importa apps de domínio".
5. Testes: o evento é publicado com os dados certos; o handler roda na mesma transação
   (rollback desfaz os dois lados); um handler que falha não deixa dado pela metade.

Critério de pronto: os testes atuais passam sem mudar comportamento; os dois novos contratos
de import entram no CI; o CLAUDE.md remove as duas exceções conhecidas.

**Primeiro uso real, já no roteiro:** os lembretes de manutenção recorrente passam a ser um
handler de `work_order.completed`, sem que `work_orders` saiba que lembretes existem.

---

## Etapa 4 — ADR: fato, previsão e hipótese

**Objetivo:** antes de mostrar qualquer número ou sugestão ao dono, definir como cada tipo de
informação aparece e o que pode disparar ação.

Entregas: **ADR 0010**, curta, com três categorias:

| Categoria | Exemplo | Como aparece | Pode disparar ação? |
|---|---|---|---|
| Fato | "12 visitas concluídas, média de 1h40" | Número puro, com o período e a fonte | Não se aplica |
| Previsão estatística | "Esta OS deve levar 3 dias" | Com faixa ou grau de confiança e a base usada | Não; só informa |
| Hipótese da IA | "As visitas do Carlos atrasam às segundas; talvez a primeira esteja longe" | Marcada como sugestão, com os dados que a apoiam | Só com aprovação humana, pelas regras do Core |

Também registra: todo número mostra o período e o fuso da empresa; métricas com poucos dados
mostram "dados insuficientes" em vez de uma média enganosa; a IA nunca recebe dado pessoal
para gerar hipótese (só agregados), conforme a política de IA de `docs/architecture.md`.

Critério de pronto: ADR aprovada e citada no CLAUDE.md.

---

## Etapa 5 — Inteligência operacional: relatórios e Painel

**Objetivo:** responder "onde a minha operação está lenta?" com os dados que já existem.

Pré-requisito: fechamento da OS com fotos e assinatura (fase 3) e a etapa 4.

Entregas:

1. App `reports` no Core, só de leitura: não tem modelos próprios, só consultas agregadas
   escopadas pela empresa, com os períodos no fuso dela (`requested_period`). Permissão
   `reports.view` em `permissions/roles.py`.
2. Métricas da primeira versão:

   | Métrica | Fonte |
   |---|---|
   | Tempo de deslocamento por técnico | `en_route_at` → `started_at` |
   | Duração do atendimento | `started_at` → conclusão da visita |
   | OS paradas (tempo em cada situação) | `WorkOrderHistory` |
   | Taxa de cliente ausente | `AppointmentStatus.NO_SHOW` |
   | Conversão de orçamento e tempo até a resposta | `sent_at` → aprovação/recusa |
   | Taxa de confirmação automática | respostas registradas por `confirmations.py` |

3. `GET /api/v1/reports/<métrica>/?date_from=&date_to=&professional=` com os números e, junto
   de cada um, o tamanho da amostra (para a regra de "dados insuficientes" da ADR 0010).
4. Tela "Painel" (`features/reports/`), com o que o dono precisa ver primeiro: alertas ("3 OS
   paradas há mais de 7 dias") antes dos gráficos.
5. Testes: números certos com dados conhecidos, acesso cruzado entre empresas falha, contagem
   de consultas fixa, períodos no fuso da empresa.

Decisões do dono (antes de começar):

- Quais métricas entram na primeira versão (sugestão: OS paradas, duração do atendimento e
  conversão de orçamento).
- Quem vê o Painel: só o dono, ou também o escritório (`admin`).
- Se o Painel faz parte do plano grátis ou é um diferencial do plano pago (fase 4).
- Biblioteca de gráficos (dependência nova) ou começar só com números e barras em CSS.

Critério de pronto: o Painel mostra as métricas escolhidas no `seed_demo`; os testes acima
passam; o CLAUDE.md descreve o app.

---

## Etapa 6 — Prontidão para produção

**Objetivo:** dá para colocar no ar, recuperar dados e saber quando algo quebra. Coincide com
as fases 4 e 5 do roteiro; está aqui para não ser esquecida.

Itens (cada um vira uma etapa própria quando chegar a hora):

- `Dockerfile` para o Core, o Messaging e o worker, e `.dockerignore`; build da imagem no CI.
- Escolha de hospedagem e deploy a partir da `main` (**decisão do dono**, com custo).
- Backup automático do Postgres com teste de restauração.
- Rastreamento de erros em produção (Sentry ou alternativa: **terceiro, aprovar antes**).
- Métricas e tracing (OpenTelemetry) só quando houver tráfego que justifique; os logs da etapa
  2 já resolvem a maior parte no começo.
- Testes ponta a ponta dos fluxos críticos (login, agendar visita, aprovar orçamento pelo
  link, tela "Hoje") com Playwright (**dependência nova, aprovar**).
- Ingestão de webhooks no worker (D14, já no roteiro da fase 5).
- `LICENSE` e, se o código for aberto, `CONTRIBUTING.md` (**decisão do dono**).

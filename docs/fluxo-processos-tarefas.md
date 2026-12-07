# Amarrações entre tarefas e processos

Revisão: 04/12/2026. Mapa do comportamento encontrado no código e da integração implementada nesta alteração. A publicação requer executar `web/sql/144_task_process_opportunities.sql` antes de disponibilizar a aplicação.

## Regra central

A tarefa é o ponto de acompanhamento. O processo de origem é a autoridade sobre sua etapa. Selecionar uma ação abre a tela que já exige os dados, permissões e aprovações necessários; não grava uma etapa fictícia na tarefa.

O andamento da **tarefa** (pendente, em andamento, concluída) continua separado da **etapa do processo**. Concluir uma tarefa não equivale a enviar proposta, criar OS ou faturar.

```mermaid
flowchart TD
  T[Tarefa: processo, histórico e anexos] --> E{Existe oportunidade vinculada?}
  E -- Não --> Q[Confirmar criação da oportunidade]
  Q --> O[CRM: preencher cliente ou lead, tipo e vendedor]
  E -- Sim --> O2[Abrir oportunidade existente]
  O --> V[Vínculo persistente com a tarefa de origem]
  V --> P[Adicionar proposta no CRM]
  O2 --> P
  P --> C[Em criação]
  C --> R[Solicitar revisão]
  R --> A{Revisão e aprovações concluídas?}
  A -- Não --> R
  A -- Sim --> S[Aguardando envio]
  S --> D[Enviar e-mail ou registrar entrega externa]
  D --> EC[Enviado ao cliente]
  EC --> N[Negociação / resposta do cliente]
  S --> PC[Confirmar Pedido de Venda no CRM]
  N --> PC
  PC --> REQ[Conferir requisitos e dados do pedido]
  REQ --> M8[Integração M8]
  M8 -- Falha ou pendência --> ERR[Conferência da integração]
  ERR --> M8
  M8 -- OS confirmada --> OS[Pedido / OS criada]
  OS --> ALM[Tarefa de separação de peças]
  OS --> PR[Programação das operações]
  PR --> EX[Execução pelo técnico]
  EX --> RT[Revisão técnica]
  RT --> LB[Liberação para baixa interna ou faturamento]
```

O diagrama não cria novas exigências: o CRM atualmente permite iniciar a confirmação do pedido antes do envio ao cliente, sujeito às próprias validações. A aprovação financeira consta no modelo comercial, mas está desabilitada no fluxo da proposta; não foi ativada nesta alteração.

## Vínculos e regras

| Origem | Amarração | Comportamento da Etapa / continuidade |
|---|---|---|
| Oportunidade | Tarefa automática `crm-opportunity` | Mostra a fase da oportunidade e, separadamente, cada proposta vinculada. Abre o CRM. |
| Proposta em revisão | Tarefa `crm-review` e workflow da proposta | Mostra a etapa real da proposta. Revisão, envio e pedido continuam nas telas do CRM. |
| Aprovação de preço / plano de perda | Tarefa de aprovação | Mantém o fluxo de aprovação, responsáveis e restrições existentes. Não pode virar oportunidade por este atalho. |
| Tarefa sem oportunidade | Nova relação `crm_task_opportunities` | Confirma a intenção, abre cadastro e grava o vínculo na mesma transação do salvamento. Mantém a tarefa original; a oportunidade também tem sua tarefa comercial automática. |
| Tarefa de OS gerada pelo CRM | Empresa + ID da OS em `crm_order_links` | Recupera as oportunidades do pedido, sem procurar por nome do cliente. Se houver mais de uma, apresenta todas. |
| Visita comercial | Tarefa da visita e `crm_visit_opportunities` | Etapa consulta a situação da visita. Para gerar oportunidade, exige visita realizada e reutiliza o fluxo existente de transferência da tarefa. |
| Operação de serviço | `web_service_operation_workflows` | Mostra execução, revisão, revisada, baixa interna ou faturamento. Abre a programação da OS. O seletor específico de liberação mantém a ação de baixa interna/faturamento, sujeita às regras de revisão e pendências. |
| Preventiva, inspeção e locação | Fontes automáticas de equipamentos | Mantêm regras de vencimento, ciclo e resolução existentes. Podem originar oportunidade pelo novo atalho; depois passam a mostrar também o processo comercial vinculado. |
| Tarefa avulsa sem processo reconhecido | Etapas configuradas por cargo | Mantém as etapas manuais. Não há inferência por nome de etapa ou por cliente. O botão Proposta inicia o vínculo formal. |

## Garantias implementadas

- Leitura do estado atual do CRM ao consultar tarefas, sem cópia independente de status.
- Propostas distintas exibidas separadamente; não escolhe arbitrariamente a mais recente.
- Vínculo por identificador, inclusive empresa + OS, nunca por semelhança de cliente ou título.
- Criação a partir de tarefa com bloqueio transacional e vínculo único por tarefa. Reenvio após salvamento recupera a mesma oportunidade.
- Histórico e anexos da tarefa original preservados. Não são copiados automaticamente para proposta ou OS.
- Tarefas restritas continuam protegidas e os dados do CRM respeitam o escopo do vendedor.
- Mudança manual de etapa e arraste no Kanban não sobrescrevem processos reconhecidos. No Kanban por etapas, ficam em “Processos vinculados”, com a etapa real no cartão.
- Não gera OS, envia mensagem nem confirma entrega apenas por selecionar uma ação na tarefa.

## Pontos para decidirmos na próxima revisão

1. **Uma tarefa por oportunidade:** a tarefa original passa pela revisão da proposta, vendedor e almoxarifado, mantendo seu número. Revisões antigas substituídas continuam acessíveis pelo histórico.
2. **Envio obrigatório antes do pedido?** Hoje o CRM admite confirmação antes do envio. Podemos tornar envio comprovado uma exigência se esse for o procedimento desejado.
3. **Aprovação financeira:** manter desativada ou definir aprovadores e critérios para ativá-la?
4. **Separação e programação:** devem ocorrer em paralelo ou a programação deve aguardar a separação de peças?
5. **Operações futuras:** a liberação da OS exige revisão das operações conforme a regra atual. Definir quais tratativas futuras podem permanecer abertas sem bloquear baixa/faturamento.
6. **Preventiva, inspeção, locação e oficina:** definir etapas próprias e responsáveis antes de substituir todas as etapas livres desses processos.
7. **Tarefa original ao gerar oportunidade:** manter separada (implementado), transferir responsabilidade ou concluir automaticamente?
8. **Múltiplas oportunidades para uma tarefa:** a regra implementada permite uma oportunidade criada diretamente por tarefa; OS com relações históricas múltiplas exibe todas. Definir se será necessário permitir novos desdobramentos.

## Principais pontos do código

- `web/lib/tasks/process-store.ts`: leitura dos vínculos e estados.
- `web/lib/tasks/process-flow.ts`: origens, rótulos e ações de continuidade.
- `web/lib/crm/task-opportunity.ts`: contexto e registro do vínculo.
- `web/lib/crm/store.ts`: salvamento transacional da oportunidade.
- `web/lib/crm/opportunity-task.ts`: responsabilidade comercial por fase.
- `web/lib/crm/process-task.ts`: revisão, vendedor e separação.
- `web/lib/crm/conversion.ts`: criação da OS.
- `web/lib/service-scheduling/workflow.ts` e `release.ts`: execução, revisão e liberação.


## Continuidade da tarefa da oportunidade — ajuste local de 07/12/2026

- Os Kanbans de propostas e oportunidades exibem **Tarefa TAR-xxxx**; o link abre a lateral no próprio módulo.
- A tarefa comercial não permite conclusão manual, inclusive por administradores. **Fechar** apenas fecha a lateral.
- Revisão da proposta e separação de materiais reutilizam a tarefa original da oportunidade. O histórico de tarefas antigas de revisão é referenciado quando elas são substituídas.
- Perda: a mesma tarefa segue para o primeiro gestor imediato ativo cadastrado do vendedor responsável. A aprovação do plano de ação encerra o fluxo de perda; uma reprovação e sua correção permanecem no mesmo número.
- Venda: a sincronização de tarefas encerra o processo somente quando todas as OSs vinculadas estiverem processadas, no fluxo **19 — OS Faturada**, e todas as operações existentes estiverem revisadas ou concluídas. OS não importada ou integração em andamento impede a conclusão.
- Estas mudanças são locais; não houve alteração de registros nem publicação em produção.

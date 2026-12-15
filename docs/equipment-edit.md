# Edição de equipamentos no M8

O botão compartilhado `EquipmentEditButton` abre a edição sem sair do módulo ou salvar o formulário que o contém. As telas de propostas/OS, orçamento, programação, revisão de operações, oficina, visitas, frota, detalhes e B.Os reutilizam o mesmo componente.

`GET /api/equipment-edit?id=...` consulta o cadastro atual. `PATCH /api/equipment-edit` valida a versão lida e envia somente os campos alterados para `/v1/estoque/equipamento/{id}` do M8. O catálogo é compartilhado pela empresa 1. A edição mantém o ID. A mudança de cliente exige a seleção do vínculo atual, do novo cliente M8 e uma justificativa de até 2.000 caracteres. O vínculo anterior é inativado com esse motivo, seguido da criação ou reativação do vínculo de destino. Outros vínculos e o histórico são preservados.

Campos disponíveis: nome/descrição, apelido, modelo, número de série, referência do fabricante, potência, tensão, capacidade nominal, altura/largura/comprimento (m), peso bruto (kg) e informações complementares. As dimensões são consultadas em `/v1/estoque/produto` e alteradas por PATCH `/v1/estoque/produto/{id}`, inclusive para equipamentos de clientes. O peso usa o PATCH de equipamento. Medidas alteradas devem ser positivas, com até três casas decimais. Campos técnicos não retornados pelo GET do M8 são indicados como indisponíveis; não são enviados se não forem alterados.

O servidor valida a série duplicada, detecta alterações concorrentes, registra auditoria e atualiza o catálogo local após a confirmação do M8. Respostas incertas não são repetidas automaticamente. O integrador preserva campos técnicos omitidos pela consulta resumida e não substitui edições posteriores ao início da coleta.

A classificação prioriza a escolha explícita local; sem ela, usa o grupo do M8 (97: cliente, 96: próprio) e a família de locação (3).

A mudança de cliente persiste a intenção em `web_equipment_events` antes da integração. Cada etapa é confirmada no M8. Falhas mantêm a mudança pendente na edição, com o botão “Conferir mudança de cliente”; não repetem um POST de vínculo incerto. A inativação e seu motivo ficam em `web_visit_equipment_inactivations` e no M8, e a transferência aparece no histórico do equipamento. A pesquisa de clientes usa a mesma autorização da edição.

## Validação

- `npx tsx --test tests/equipment.test.ts` na raiz.
- `node --conditions=react-server --import tsx --test tests/equipment-edit.test.ts tests/equipment-edit-ui.test.ts tests/equipment-customer-transfer.test.ts tests/workshop-equipment-registration.test.ts` em `web`.
- `npm run typecheck` na raiz e em `web`.

Os testes simulam o M8 e não alteram equipamentos reais. A publicação deve incluir tanto o portal quanto a atualização do integrador em `src/sync/equipmentRegistry.ts`.

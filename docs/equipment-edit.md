# Edição de equipamentos no M8

O botão compartilhado `EquipmentEditButton` abre a edição sem sair do módulo ou salvar o formulário que o contém. As telas de propostas/OS, orçamento, programação, revisão de operações, oficina, visitas, frota, detalhes e B.Os reutilizam o mesmo componente.

`GET /api/equipment-edit?id=...` consulta o cadastro atual. `PATCH /api/equipment-edit` valida a versão lida e envia somente os campos alterados para `/v1/estoque/equipamento/{id}` do M8. O catálogo é compartilhado pela empresa 1. A edição mantém o ID e os vínculos existentes.

Campos disponíveis: nome/descrição, apelido, modelo, número de série, referência do fabricante, potência, tensão, capacidade nominal e informações complementares. Campos técnicos não retornados pelo GET do M8 são indicados como indisponíveis; não são enviados se não forem alterados.

O servidor valida a série duplicada, detecta alterações concorrentes, registra auditoria e atualiza o catálogo local após a confirmação do M8. Respostas incertas não são repetidas automaticamente. O integrador preserva campos técnicos omitidos pela consulta resumida e não substitui edições posteriores ao início da coleta.

## Validação

- `npx tsx --test tests/equipment.test.ts` na raiz.
- `node --conditions=react-server --import tsx --test tests/equipment-edit.test.ts tests/equipment-edit-ui.test.ts` em `web`.
- `npm run typecheck` na raiz e em `web`.

Os testes simulam o M8 e não alteram equipamentos reais. A publicação deve incluir tanto o portal quanto a atualização do integrador em `src/sync/equipmentRegistry.ts`.

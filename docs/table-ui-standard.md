# Padrão de tabelas de cadastro

Referência aprovada: Divisão Comercial (`web/components/task-territories.preview.tsx`).

- Células retas, linhas compactas e botões do sistema; sem pesquisa geral quando houver filtros por coluna.
- Ícone de filtro centralizado à direita do título do cabeçalho.
- Classificação A–Z/Z–A somente no menu, nunca ao clicar no título.
- Filtro com pesquisa de valores, checkbox à esquerda, `(Selecionar tudo)` na primeira linha e estado parcial.
- Aplicar/Cancelar sempre visíveis; somente a lista de valores rola.
- Colagem TSV de células/colunas; edições pendentes até Salvar. Shift+clique seleciona coluna.
- Exibir nomes de usuários; persistir IDs/e-mails. Conservar edições em falhas.
- Coluna Ações centralizada. Não oferecer exclusão em cadastros sincronizados do ERP.
- Dados internos devem sobreviver à sincronização; envio ao ERP deve ser explicitamente habilitado na interface.

## Filtros dependentes entre colunas

- Toda nova planilha deve usar `web/lib/table-filter-values.ts` para gerar as opções dos filtros, com `TerritoryColumnFilter` e os estilos compartilhados de `territory-sheet.css`.
- As opções de uma coluna devem considerar a interseção dos filtros ativos de **todas as outras colunas**. Ignore apenas o filtro da própria coluna para permitir ampliar ou trocar sua seleção.
- Use a mesma função de apresentação de valores para filtrar linhas e gerar opções (nomes exibidos, datas e valores vazios). Não gere opções diretamente de todos os registros ignorando os filtros.
- Calcule as opções sobre todos os registros do conjunto consultado, antes da paginação ou do limite de linhas visíveis. Caso exista pesquisa geral ou recorte da consulta, aplique-o antes de calcular as opções.
- Preserve a seleção das demais colunas ao aplicar ou limpar um filtro. Seleção vazia representa nenhum resultado; filtro ausente representa todos os valores.
- Valide na interface: filtrar A restringe as opções de B; o filtro de B não oculta suas próprias alternativas válidas; limpar A restaura as opções de B. Inclua registros fora da primeira página na validação quando houver paginação.

## Campos de seleção múltipla

Quando solicitado um campo de seleção múltipla, usar o modelo da Divisão Comercial (`TerritoryColumnFilter` e `territory-sheet.css`), inclusive fora de tabelas: pesquisa, classificação A–Z/Z–A, checkboxes à esquerda, contador e ações Limpar filtro/Cancelar/Aplicar. Somente a lista de opções deve rolar. Para campos com IDs e nomes, preservar os IDs ao aplicar a seleção.

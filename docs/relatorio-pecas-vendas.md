# Relatório de peças de Vendas

Disponível em Comercial → Vendas → Relatórios → Relatório de peças.
O relatório usa as OSs pendentes do mês e dos filtros aplicados no momento da abertura. O servidor valida os IDs contra a projeção atual. OSs faturadas não geram demanda.

- **Disponibilidade**: consolidação por empresa, produto e unidade, com OSs relacionadas, saldo a retirar, estoque disponível, compras abertas e complemento sugerido.
- **OS**: materiais, retiradas registradas, compras, fornecedores, prazos e datas das integrações.
- **Excel**: orientações, consolidado, peças por OS, compras abertas, cobertura de importação e abas por situação.

Situações: estoque disponível, necessidade de compra, em compra, conferir dados e retirada atendida (visão por OS). Compras atrasadas ou sem prazo permanecem detalhadas. Estoque e compras são contados uma única vez por grupo. O complemento é demanda menos disponibilidade menos saldo de compras compatíveis, limitado a zero. Integrações ou unidades incompatíveis impedem uma sugestão definitiva de compra.

A situação do material é conjunta, não uma reserva individual para cada OS. Os saldos refletem a última integração e as compras abertas não são exclusivas das OSs selecionadas. Validar reservas antes de comprar. Não há inferência de estoque por depósito. Itens excluídos e não aprovados não geram demanda. Em Vendas, cada OS contribui apenas com seus próprios materiais, sem expansão automática de OSs vinculadas fora dos filtros.

A implementação reutiliza o relatório da programação, preservando seu escopo original quando chamado sem seleção. A leitura não altera OSs, reservas ou pedidos de compra.

A opção **Mostrar itens não aprovados e excluídos** inicia desmarcada. Ela controla o detalhamento por OS e as linhas correspondentes no Excel (inclusive compras abertas). Ao marcar, os itens aparecem apenas para consulta e continuam fora dos cálculos de demanda e compra.

A coluna **Previsão de chegada** apresenta as datas, números das OCs e quantidades das compras abertas compatíveis com a unidade da peça. Múltiplas entregas aparecem separadamente; ausência de data aparece como “Sem previsão” e datas vencidas são sinalizadas. A coluna também consta no consolidado e nas abas por situação do Excel.

Serviços são removidos na consulta de materiais: cadastro ERP com `codigoTipoSped = 09` ou grupo `27` (M.O Técnicos / Deslocamento). Não entram nas contagens, demanda, telas nem Excel, mesmo com a opção de exibir itens excluídos marcada. A visão por OS apresenta uma tabela de peças por ordem, incluindo quantidades, retiradas, saldo, compras e previsão de chegada.

# Lembrete de visita ao cliente

A criação e a edição da visita permitem ativar “Enviar lembrete ao cliente?”, escolher de 1 a 365 dias corridos de antecedência e editar uma mensagem de até 4.000 caracteres. Por padrão a opção fica desativada. O destinatário é o telefone do contato da visita (DDD obrigatório). O envio mantém o horário da visita (Brasília), subtraindo a antecedência em dias corridos. A mesma regra vale para o lembrete da tarefa do vendedor.

O texto padrão usa variáveis substituídas no momento do envio: `nome_cliente`, `pessoa_contato` (também aceita `pessoa de contato`), `nome_visitante`, `criador_visita`, `telefone_criador_visita` (telefone do cadastro do criador), `data_visita`, `hora_visita`, `agendamento` (compara a identidade do criador e do visitante para evitar repetir o nome), `quando`, `despedida`, entre chaves. A expressão temporal é calculada pela data efetiva de envio; mensagens personalizadas sem variáveis são preservadas.

A fila existente `web_sales_visit_alerts` também atende os clientes, identificados pelo campo `customer_message`. O mesmo endpoint e Assistente do WhatsApp recebem e confirmam essas mensagens. A criação é transacional com o agendamento. Reagendamentos cancelam os lembretes pendentes anteriores e recalculam a data; a desativação cancela a pendência. Visitas canceladas, concluídas ou com horário já passado são ignoradas. Confirmações de entrega e prevenção de repetição seguem o protocolo já existente (tentativa única, sem repetição automática de entregas incertas).

## Publicação

Aplicar `web/sql/143_visit_customer_reminders.sql` antes de publicar o portal. Não há alteração no protocolo do Assistente. Não foram enviadas mensagens reais durante os testes.

## Validação

Em `web`: `node --conditions=react-server --import tsx --test tests/sales-visits.test.ts tests/visit-next-schedule.test.ts tests/visit-customer-reminder.test.ts` e `npx tsc --noEmit`.

# Integrador M8 0.2.8 — Criciúma e Oeste

Desde 01/12/2026, novas OS da Criciúma pertencem ao estabelecimento **29164**.
O **27404** continua na coleta para preservar histórico e vínculos; não renumerar
registros, OS ou documentos existentes. Oeste usa **29165**.

O portal aceita os cinco estabelecimentos. Nas consultas, 27404 aparece como
“Criciúma (Antigo pra histórico)” e 29164 como “Criciúma Filial”.
A implantação web e a instalação do worker Ubuntu são etapas distintas.

## Atualização do servidor

Siga o procedimento de backup, pausa dos timers e instalação documentado em
[os-excluidas.md](os-excluidas.md), usando o pacote 0.2.8 e seu SHA-256.
Preserve o `.env` e os certificados do servidor. Após extrair a atualização,
ajuste **no `.env` do integrador**:

```dotenv
M8_COMPANIES=1,2,27404,29164,29165
```

Verifique também overrides `Environment`/`EnvironmentFile` dos serviços systemd.
Não deixe a lista anterior sobrescrever essa configuração. Execute `npm ci`,
`npm run db:migrate` e confirme a versão 0.2.8 antes de retomar os timers.
O portal requer a migration `web/sql/142_group_establishments.sql`.

As rotinas de OS, produtos, disponibilidade, serviços, compras, orçamentos e
fatos comerciais passam a percorrer os estabelecimentos configurados. Cadastros
compartilhados (clientes/equipamentos/localidades) mantêm a coleta centralizada.

Confirme autenticação das novas filiais, execute os ciclos habituais e confira
`npm run sync:status`, `npm run sync:products:status` e `npm run sync:commercial:status`.
A primeira coleta dos novos estabelecimentos começa sem checkpoints anteriores.
Não apague checkpoints da base antiga. Nenhuma OS será criada pelo integrador.

Sem acesso SSH ao Ubuntu, gerar este pacote não significa que ele está instalado.

## Complemento 0.2.9

A versão 0.2.9 mantém esta configuração e aceita inventário vazio quando o
estabelecimento ainda não possui nenhuma OS local. Havendo histórico local, a
proteção contra reconciliação de exclusões com inventário vazio permanece ativa.

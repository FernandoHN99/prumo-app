# 145. Backup: arquivo incompleto recusado, grupos dentro da área e escolha das fotos e dos PDFs

Estado: fases 1, 2 e 3 implementadas em 2026-12-21, sem publicação (fases 2 e 3 aprovadas pelo usuário no mesmo dia).

Origem: pedido do usuário (2026-12-21) para conferir se exportar e importar funcionam e se a escolha na Configuração pode ser mais ou menos detalhada. A
conferência achou a ida e a volta corretas, uma falha com arquivo incompleto (fase 1) e a escolha só por área inteira (fases 2 e 3).

## Fase 1: arquivo sem uma tabela é recusado

**Fato.** Restaurar substitui a área inteira. Em Investimentos, Gastos familiares e Renda, a tabela que faltava no arquivo valia como vazia: um arquivo com
`tables: {}` passava na conferência e, aplicado, deixava a área vazia. Saúde e Dieta já recusavam.

**Regra.** O arquivo sem uma tabela é recusado com "O backup não traz a tabela X.", na conferência, antes de gravar. Só pode faltar:

- a tabela que a versão do arquivo ainda não tinha: em Investimentos, os passos de `UPGRADES` a criam; em Renda, `INCOME_BACKUP_TABLE_SINCE`, conferida antes
  da conversão das versões 1 a 6;
- as cotações de todos (`marketQuotes` e `dailyQuotes`), que a restauração só completa e nunca apaga.

Tabela presente e vazia continua valendo: é o que a exportação grava quando não há dados. O formato e as versões não mudam.

## Fases 2 e 3

### Grupos (fase 2)

Um grupo só pode ser restaurado sozinho se nenhuma tabela dele aponta para outra fora dele. Pelas chaves estrangeiras do banco:

| Área | Grupos | Tabelas |
|---|---|---|
| Investimentos | **Carteira** | todas, menos as duas das metas |
| | **Metas** | `targetPlans`, `allocationTargets` |
| Renda | **Recebimentos** | `incomeMonths`, `incomePayslips`, `incomeEntries`, `incomeDocuments`, `incomeHourRecords`, `incomeStatements`, `incomeStatementLines` |
| | **Horas extras** | `overtimeRules`, `overtimeMonths`, `overtimeDays`, `overtimePayments` |
| Dieta | **Dietas e alimentos** | `dietPlans`, `dietDayTypes`, `dietMeals`, `dietMealItems`, `dietFoods`, `dietItemFoods`, `dietAdjustments` |
| | **Check-ins e fotos** | `dietCheckIns`, `dietPhotos` |
| | **Fases e eventos** | `dietPhases`, `dietEvents` |
| Gastos familiares, Remédios, Treinos | sem divisão | os lançamentos dependem das pessoas e as doses dos remédios; os Treinos vêm juntos da Garmin |

- **Ligações por mês, não por chave.** O valor de uma hora extra paga sai do holerite do mês do pagamento, e as metas usam os nomes das categorias da carteira.
  Trocar só um dos grupos é permitido, com o aviso no diálogo de que os valores calculados podem mudar.
- **Importar um grupo** apaga e grava só as tabelas dele, na mesma transação e com os mesmos bloqueios de hoje. A conferência das contagens vale para o grupo,
  e o resto da área é conferido como intacto. Funciona também com os arquivos completos já exportados.
- **Exportar um grupo** grava só as tabelas dele e diz quais são (`groups`). O arquivo parcial leva uma versão nova da área: um app anterior a esta spec o recusa
  por versão, em vez de tratar o resto como vazio. O arquivo completo continua na versão atual, e a regra da fase 1 vale para as tabelas dos grupos declarados.
- **Histórico de importações:** mostra os grupos quando não foi a área inteira (coluna nova, opcional, em `backup_import_logs`; pede migração).

### Com ou sem fotos e PDFs (fase 3)

- **Exportar:** a opção "Incluir fotos e PDFs", marcada, com quantos são e o tamanho. Desmarcada, sai o `.json` de sempre, sem baixar arquivo nenhum.
- **Importar:** a mesma opção aparece só quando o `.zip` traz arquivos. Desmarcada, nada é enviado: valem os arquivos já guardados na conta, e o diálogo diz antes
  quantas fotos não voltam e quantas dietas e holerites ficam sem o PDF.

### Tela

O modal de exportar e o diálogo de importar continuam os mesmos. A área com grupos ganha as caixas deles recuadas embaixo da dela; marcar a área marca todos, e
com só alguns ela fica no estado intermediário. Tudo começa marcado, então quem não quer escolher faz o mesmo que hoje.

### Fora do escopo

- **Escolher por período** ("só 2026"). Restaurar substitui; por período seria preciso juntar com o que existe e decidir o que fazer com dados que atravessam meses
  (posições que vêm do mês anterior, séries, dietas).
- Escolher tabela por tabela: deixaria montar arquivos com referências quebradas.
- Juntar em vez de substituir, e restaurar todas as áreas numa transação só.

### Critérios de aceite

1. Com tudo marcado, o arquivo exportado e o resultado da importação são iguais aos de hoje.
2. Importar um grupo deixa as tabelas dos outros grupos idênticas, linha a linha, em cada área com grupos.
3. Importar um grupo de um arquivo completo antigo funciona; pedir um grupo que o arquivo não traz é recusado.
4. O arquivo parcial é recusado pelo app sem esta spec, e um parcial sem uma das tabelas declaradas é recusado aqui.
5. Sem fotos e PDFs, exportar não baixa arquivo nenhum e importar não envia nenhum.
6. Diálogos conferidos em tela larga e no celular, pelo teclado, com o estado intermediário anunciado.

### Plano

1. **Fase 2a, regras:** grupos em `*-backup-format.ts`, com um teste que falha se uma tabela ficar sem grupo ou apontar para fora do dela; `parse*`, `restore*` e as
   rotas recebem os grupos; migração do histórico; integração no schema `teste`.
2. **Fase 2b, tela:** caixas dos grupos nos dois diálogos, resumo por grupo e `backup.spec.ts`.
3. **Fase 3:** a opção das fotos e dos PDFs nos dois diálogos e `backup-files.spec.ts`.
4. [Formato do backup](../../docs/backup-format.md), revisão independente e registro.

Começa depois que os Treinos ([spec 144](144-health-training-garmin.md)) estiverem na `dev`: as duas mexem em `full-backup-format.ts` e `backup-summary.ts`.

## Verificação (fase 1)

- `tests/unit/backup-missing-tables.test.ts`: escrito antes da correção (5 falhas) e aprovado depois, com cada tabela das três áreas e cada versão de Renda.
- Integração no schema `teste`: Gastos familiares, Renda, horas extras, holerites transcritos, PDFs de Renda, Saúde, Dieta, ordem dos bloqueios e fechamento do mês.
  Duas fixtures montavam arquivos que o app nunca exportou, sem tabelas da própria versão, e foram completadas.
- Os backups antigos guardados no Mac (Investimentos v1, v2, v3 e v5, Gastos v1, Renda v1, v3, v4, v5 e v6) continuam aceitos, menos um: um estado de desenvolvimento
  de 2026-10-08 que se diz v4 de Renda e saiu antes de `overtimePayments` existir. As horas extras dele estão vazias; para usá-lo, basta acrescentar
  `"overtimePayments": []`.
- Revisão: o Codex estava sem cota em 2026-12-21 e o usuário autorizou o próprio agente a revisar nesta spec. Não houve revisão independente.
- Não testado: a importação em produção.

## Implementação e verificação (fases 2 e 3)

- Formato, chaves das partes e versões dos arquivos parciais: [Partes de uma área](../../docs/backup-format.md#partes-de-uma-área-o-arquivo-parcial). Migração
  `20261222000500_backup_import_groups` (`backup_import_logs.groups`).
- Investimentos sozinho também abre o modal de exportar, porque a área agora tem partes; antes baixava direto.
- `tests/unit/backup-groups.test.ts`: cada tabela em uma parte só e nenhuma ligação para fora, lidas do `schema.prisma`; arquivos parciais e pedidos inválidos; as caixas.
- `tests/integration/backup-groups.test.ts`, no schema `teste`: trocar cada parte, do arquivo completo e do parcial, deixa as outras tabelas idênticas linha a linha;
  recusas sem gravar; histórico; outra conta. As demais integrações de backup continuam aprovadas.
- `backup.spec.ts` e `backup-files.spec.ts`, em desktop, Android e Safari do iPhone: parte pelo teclado com o estado intermediário, arquivo parcial, e nenhum pedido de foto ou PDF com a
  opção desmarcada. `backup.spec.ts` passou a conhecer os Treinos.
- Achado no caminho: um arquivo completo com `exportedAt` ilegível passava na conferência e derrubava a Configuração. A data ilegível agora vale como ausente.
- Não testado: leitor de tela de verdade (só o estado exposto pelo navegador) e a importação em produção.

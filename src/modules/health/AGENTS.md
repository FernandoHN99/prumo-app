# Saúde (Remédios)

Área pessoal de registro de doses ([spec 120](../../../.ai/specs/120-health-medications.md)); ligada pelo usuário na Configuração
([spec 121](../../../.ai/specs/121-optional-areas.md)). Dado de saúde: sem orientação clínica, sem alertas, sem limites.

- Toda leitura e gravação passa por `getHealthDb`/`getHealthContext` (`application/health-db.ts`), que confere `HEALTH` antes de
  devolver o cliente com escopo. Não use `getPrismaClient` direto nas tabelas `medications` e `medication_doses`.
- As regras moram em `application/health-editing.ts` e os formatos em `application/health-input.ts`: a tela (Server Actions) e o MCP
  (`modules/mcp/application/health-tools.ts`) usam os dois. Mudar um muda o outro.
- Dose em milésimos inteiros fora do banco (`domain/dose.ts`); o banco guarda DECIMAL(9,3). O dia e o mês de uma dose são os de São
  Paulo (`domain/time.ts`), nunca os do processo nem os do navegador.
- O `id` da dose vem da tela ou do MCP (UUID do pedido): é a idempotência. A dose de cada registro não muda quando a dose padrão muda; a
  unidade trava na primeira dose; remédio com doses só se arquiva.
- Nenhum nome de remédio, dose ou motivo vai para log nem para serviço externo; nas rotas, o log de erro leva só o tipo do erro.
- Componente cliente não importa módulo que lê o banco (só tipos); constantes da tela ficam em `domain/`.
- O backup é um arquivo próprio (`domain/health-backup-format.ts`, `application/health-backup.ts`); mudança de tabela segue
  [docs/backup-format.md](../../../docs/backup-format.md). Tabela nova com `user_id` precisa do gatilho da marca de mudança
  ([spec 122](../../../.ai/specs/122-live-refresh.md)).
- Testes que gravam rodam no schema `teste` (`tests/integration/health*.test.ts`, `mcp-write-health.test.ts`) ou no servidor `saude-teste`
  (`tests/e2e/health.spec.ts`).

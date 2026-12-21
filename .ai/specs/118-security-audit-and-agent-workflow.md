# 118 — Auditoria de segurança e fluxo compartilhado

Estado: **diretrizes e auditoria estática concluídas em 2026-11-18**, sem correções da aplicação e sem publicação. Integração no commit `c1501f2`; encerramento e clarificação de Plan Mode neste commit. A validação dinâmica/externa continua pendente nos relatórios: 12 hipóteses, 2 candidatos rejeitados, nenhum confirmado pelo contrato da skill.
Origem: pedido do usuário de auditoria completa com a Security Audit da Cloudflare e fluxo comum para Claude Code e Codex.
Objetivo: instalar a skill oficial, padronizar arquiteto → aprovação → dev → revisor e auditar o projeto sem corrigir o código.

## Decisões

- Fluxo proporcional: média, grande ou sensível exige plano aprovado e revisão independente; trivial e pequena não sensível mantêm caminho curto.
- Dev revisa em voltas; revisor só lê e devolve achados; correções relevantes retornam ao revisor. Sem delegação recursiva.
- Cloudflare em orientação nas revisões de código; seis fases somente em auditoria explícita. Nesta tarefa: perfil standard, escopo integral restabelecido na retomada (ver histórico abaixo), sem orçamento rígido de chamadas.
- Fonte principal das regras: [Fluxo de IA](../../docs/ai-workflow.md); procedimento: [new-task](../../.agents/skills/new-task/SKILL.md). Não criar agente fictício codex-reviewer.
- Skill oficial fixada em c1c8a8c1471069fb0e188eeaff69b8e8db6564a8, compartilhada e com licença preservada.
- Artefatos da auditoria fora do repositório: `<pasta pessoal>`. Não copiar achados detalhados ou dados privados para a spec.

## Ajuste de escopo durante a execução

O usuário confirmou que outra IA está implementando a revisão de Investimentos e pediu para deixar essa análise para depois. Não disputar nem rever cálculos, integridade da carteira ou helpers específicos de investimentos nesta rodada. Permanecem autenticação/OAuth, MCP geral e das demais áreas, Recebimentos, Gastos familiares, documentos/IA, cliente e infraestrutura. Durante essa pausa, a cobertura foi explicitamente parcial e a observação de cotações compartilhadas ficou como lead adiado. A spec passou de 117 para 118 para preservar a 117 concorrente.

Na retomada, o usuário informou que a outra IA terminou e autorizou continuar tudo e executar commits. O código estabilizou em `bedf492`; a documentação pendente da 117 foi conferida e commitada em `4ccd62f`. O escopo integral de segurança foi restabelecido; Investimentos e os helpers do MCP alterados recebem nova leitura independente. A restrição de não corrigir o código da aplicação permanece; autorização de commit não é pedido de correção dos achados.

## Fora do escopo

Correções da aplicação, mudanças de API/tipos/banco/dependências do app, dados reais, testes em produção, push/deploy. Commits locais desta tarefa e da documentação concluída foram explicitamente autorizados na retomada. Preservar tsconfig.json e estudo preexistentes.

## Plano

1. Instalar skill e link, registrar procedência, atualizar fluxo e procedimento compartilhados.
2. Reconhecimento por quatro agentes, arquitetura e ledger determinístico; investigação por fronteira, críticos de cobertura e validação independente de cada candidato.
3. Validar JSON e cobertura; revisão independente dos registros; relatórios derivados dos registros finais e lacunas explícitas.
4. Revisar documentação, links e diff; revisor independente do fluxo; conferir integridade das fontes da aplicação.

## Critérios de aceite

- Skill completa, licença, link relativo e lock coerentes; diretrizes sem contradições sobre aprovação, revisão ou autonomia.
- Fluxo verificado contra tarefas triviais, funcionais médias, sensíveis e auditoria completa.
- Relatórios com gravidade apenas para confirmados; hipóteses sem gravidade, bloqueios exatos e recomendações específicas.
- Validadores oficiais de achados e cobertura aprovados; nenhuma fonte da aplicação alterada.

## Verificação

- Perfil standard, seis fases concluídas no run externo indicado acima, aplicação reavaliada no commit `bedf492`: 58 unidades de cobertura, 25 arquivos de rotas/ações explicitamente vinculados a checks, 14 candidatos com disposição independente; 12 `needs_validation` passaram por outro verificador fresco e 2 foram rejeitados. As quatro unidades bloqueadas registram limites de execução/visibilidade externa, sem ocultá-los como cobertura comprovada.
- Validadores oficiais: 14 registros e 58 unidades aprovados; os 65 testes dos validadores passaram. Duas respostas malformadas foram descartadas sem reparo pelo coordenador e refeitas por verificadores novos. Links locais, hash da skill, link relativo do Claude e `git diff --check` conferidos.
- **Não executado:** código/testes do app, serviços reais, probes ou controle de produção. Não foi demonstrado o sandbox completo exigido pela Cloudflare; não atribuir gravidade às hipóteses e não interpretar zero confirmados como ausência de falhas. Não foram verificadas bases externas de advisories/CVEs ou garantias reais de IAM, proxy, Neon/Vercel/R2.
- Volta 1: corrigidos ponteiro extenso do AGENTS, índice e referência ao coordenador comum; cenários do fluxo e links conferidos.
- Volta 2: explicitado Plan Mode nativo/somente leitura e gravação da spec após saída e aprovação; revisão independente adicional sem achados. A revisão independente inicial também não encontrou problema nas regras de aprovação, papéis, plugin, procedência e sandbox.
- Volta 3: críticos acrescentaram cobertura de admissão OAuth, admissão de login/reset, rechecagem explícita da confirmação e projeção de runs compartilhados. Um crítico final distinto não encontrou trabalho novo; registros e relatórios foram conferidos após a verificação independente e os validadores finais passaram.
- Nenhuma fonte da aplicação alterada por esta tarefa. Preservados `tsconfig.json` e `estudo` preexistentes. A documentação preparada pela outra IA para a 117 foi conferida e commitada em `4ccd62f`, por autorização expressa do usuário.

## Resultado e retomada

Fontes responsáveis pelos achados, evidências, bloqueios e recomendações condicionadas à validação:

- [Relatório local](<<pasta pessoal>).
- [Pendências detalhadas](<<pasta pessoal>).
- `findings.json`, `coverage-ledger.json` e `run-metadata.json` na mesma pasta externa são o contrato estruturado. `source-manifest-final.json` preserva hashes de leituras históricas e sua correspondência com a fonte final.

A próxima etapa técnica é prover ambiente descartável com todos os controles exigidos e executar apenas os casos sintéticos descritos nos planos de validação, ou obter as observações de configuração pelo proprietário quando decisivas. Correções da aplicação precisam de escopo próprio e seguem o fluxo aprovado; não foram realizadas nesta auditoria.

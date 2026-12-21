# Privacidade: o que é público e o que fica com o dono

O Prumo é um repositório público desenvolvido com IA (AI-first): as specs, o fluxo de
trabalho e as instruções dos agentes ficam à mostra para qualquer pessoa usar no próprio
projeto. Os dados de quem mantém uma instalação (e-mails, família, empregador, valores
reais, IDs da infraestrutura) **nunca** entram no Git. Eles ficam em três lugares:

| Onde | O que guarda | Quem lê |
|---|---|---|
| Variáveis de ambiente (`.env`, `.env.test`, Vercel, GitHub Actions) | valores que o app ou os testes **usam**: e-mails, domínio, chaves, conexões | o código |
| `.private/` (pasta ignorada pelo Git, com repositório privado próprio) | contexto que só os agentes **leem**: quem é o dono, família, trabalho, valores reais, IDs, planilhas, prints | os agentes |
| Repositório público | código, specs e testes com **dados fictícios** | todos |

## Regras para os agentes

1. **Se `.private/` existir, leia `.private/CONTEXT.md`** antes de tarefas que envolvam
   dados do usuário. Em um worktree, a pasta está no checkout principal:
   `"$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")/.private"`.
2. **Nunca copie para arquivos versionados** um valor que veio de `.private/`, do `.env`,
   de um print, de uma planilha, de um holerite, do banco ou do MCP. Escreva no lugar:
   - o **nome da variável** quando o código precisa do valor (`E2E_USER_EMAIL`,
     `AUTH_ALLOWED_EMAILS`, `RESEND_FROM`);
   - um **valor de exemplo** em specs e testes (tabela abaixo);
   - uma **referência ao registro privado** (`.private/context/<arquivo>.md`) quando o fato
     só faz sentido com o valor real, como a conferência de um mês contra a planilha.
3. **Material que o usuário manda** (prints, planilhas, PDFs) vai para `.private/inbox/`.
   Notas com valores reais vão para `.private/context/`; o resumo público usa exemplos.
4. **Testes que dependem dos dados reais** (a carteira congelada do schema `teste`) ficam em
   `.private/e2e/`. O Playwright inclui essa pasta quando ela existe; sem ela, os testes
   públicos rodam sozinhos.
5. Valor novo que o app precisa e que é pessoal ou muda por instalação vira **variável de
   ambiente**: entra no `.env.example` (sem valor) e em [Configuração](configuracao.md).
6. Antes de cada commit, o hook roda `pnpm privacy:check` (lista privada de termos
   proibidos, em `.private/denylist.txt`) e o `gitleaks` (chaves e segredos). Se ele
   bloquear, troque o valor; não pule o hook.

## Valores de exemplo

Use sempre os mesmos, para as specs e os testes conversarem entre si:

| Assunto | Exemplo |
|---|---|
| Conta do dono | `voce@exemplo.com` (nos testes, `E2E_USER_EMAIL`) |
| Outra conta | `ana@exemplo.com` |
| Pessoas da família | Ana, Bia, Clara, Papai, Vovó |
| Empregador atual / anteriores | ACME / Empresa A, Empresa B |
| Salário bruto mensal | R$ 10.000,00 (hora de R$ 50,00 em 200 h) |
| Domínio | `exemplo.com.br` |
| IDs de infraestrutura | `<id-do-projeto-neon>`, `<id-do-projeto-vercel>` |

## Para quem clona o projeto

Crie a sua própria `.private/` com um `CONTEXT.md` (quem você é e o que os agentes
precisam saber), um `denylist.txt` (seus termos proibidos, um por linha) e, se quiser,
versione a pasta num repositório privado seu. As variáveis estão em
[Configuração](configuracao.md).

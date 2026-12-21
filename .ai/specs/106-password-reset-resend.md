# 106 — Redefinir a senha pelo e-mail (Resend)

Estado: implementada e conferida localmente em 2026-11-04 (`dev`), na produção desde o deploy de 2026-11-09. O envio real foi testado pelo usuário em 2026-11-04, no `pnpm dev`, com
o e-mail da conta do Resend: funcionou. Em 2026-11-10 o domínio `mail.exemplo.com.br` foi verificado no Resend e
o `RESEND_FROM` foi cadastrado (local e Vercel); falta testar o envio real com o novo remetente (ver Pendências).
Origem: pedido do usuário em 2026-11-04: "criar a feature de resetar senha do usuário na página de
login usando o resend.com [...] depois de receber o e-mail ele vai pedir para colocar a nova senha
duas vezes". Complementa o login da [spec 050](050-login-and-user-data.md). O MCP do Resend já estava
autenticado; a conta, em 2026-11-04, **não tinha nenhum domínio verificado**.

## Fatos observados

- O login é o Better Auth 1.7.7 com e-mail e senha (`src/modules/auth/auth.ts`). Ele já traz a
  redefinição: `requestPasswordReset` grava um token na tabela `verifications` (sem migração) e chama
  `emailAndPassword.sendResetPassword`; o link `.../api/auth/reset-password/<token>?callbackURL=...`
  confere o token e redireciona para `callbackURL?token=...` (ou `?error=INVALID_TOKEN`);
  `resetPassword` consome o token (uso único) e troca a senha.
- O limite de pedidos da biblioteca já cobre `/request-password-reset`: 3 por minuto, guardado no banco.
- `/entrar` e tudo abaixo dele ficam fora do `proxy.ts`, então a página nova não exige sessão.
- Sem domínio verificado, o Resend só entrega, a partir de `onboarding@resend.dev`, no e-mail do dono
  da conta do Resend.

## Decisões

- **Tela de pedido**: dentro do formulário de `/entrar`, o botão "Esqueci minha senha" troca o modo
  (como já faz com "Criar conta"). Pede só o e-mail. A resposta é sempre a mesma, exista ou não a
  conta: "Se houver uma conta com este e-mail, enviamos um link...". Só aparece se o envio estiver
  configurado (`RESEND_API_KEY`); sem ela, o botão some em vez de prometer um e-mail que não sai.
- **Tela de nova senha**: `/entrar/redefinir-senha?token=...`, com "Nova senha" e "Repita a nova senha"
  (mínimo de 10 caracteres, as duas iguais, conferido antes de enviar). Sem token, ou com
  `error=INVALID_TOKEN`, mostra "Link inválido ou expirado" e leva de volta para pedir outro. A página
  não manda `Referer` (o token está na URL).
- **Depois de trocar**: as sessões do usuário são encerradas (`revokeSessionsOnPasswordReset`) e ele volta
  a `/entrar` com o aviso "Senha redefinida. Entre com a nova senha."; não entra sozinho.
- **Validade**: 1 hora e uso único (padrão da biblioteca).
- **Cache da sessão desligado** (revisa a [spec 050](050-login-and-user-data.md), que guardava a
  sessão confirmada por 5 minutos num cookie assinado): a revisão independente (Codex) mostrou que,
  com o cache, uma sessão revogada pela redefinição continuaria aceita por páginas, ações e rotas até
  5 minutos, e o teste reproduziu (200 em `/api/backup` depois da troca). Agora cada requisição
  confere a sessão no banco, uma consulta por requisição (`getSessionUser` usa `cache()`). Custo: uma
  leitura indexada a mais por requisição; se pesar, reative o cache e aceite a janela de 5 minutos.
- **E-mail**: em português, com texto e HTML, botão com o link, validade e "se não foi você, ignore".
  O envio sai em segundo plano (`after` do Next), para a resposta não revelar se a conta existe pelo
  tempo. Chave de idempotência derivada do token (sem expô-lo).
- **Módulo de envio**: `src/lib/email.ts` com o SDK `resend`. Variáveis: `RESEND_API_KEY` (chave só de
  envio) e `RESEND_FROM` (padrão `Meu portfólio <onboarding@resend.dev>`, que serve para testar com o
  e-mail do dono da conta). Para os testes, o SDK aponta para um Resend de mentira por
  `RESEND_BASE_URL`, como o Gemini de mentira da spec 101. Nenhum e-mail real sai dos testes.
- **Sem migração e sem mudança no backup**: usa as tabelas da biblioteca.

## Fora do escopo

- E-mail de confirmação de cadastro e aviso "sua senha foi alterada" depois da troca.
- Trocar a senha estando logado (a Configuração não tem isso hoje).
- Verificar domínio no Resend e configurar as variáveis na Vercel: ações do usuário (ver Pendências).

## Plano

1. Regras puras (`password-rules.ts`) e o texto do e-mail (`reset-email.ts`) com testes unitários antes do código.
2. `src/lib/email.ts` (Resend) e `sendResetPassword` + `revokeSessionsOnPasswordReset` na configuração do login.
3. Modo "esqueci" no `SignInForm`, aviso na `/entrar` e página `/entrar/redefinir-senha`.
4. Resend de mentira (`tests/support/fake-resend.mjs`), servidor `senha-teste` no `.claude/launch.json` e e2e do fluxo
   inteiro (pedido, e-mail, duas senhas, link usado de novo, senha antiga recusada).
5. `.env.example`, estado atual, índice de specs e produção.

## Pendências do usuário

- Feito em 2026-11-04: `RESEND_API_KEY` no `.env` local (pelo usuário) e na Vercel (Production e Preview, pelo
  agente, a pedido).
- Feito em 2026-11-10: domínio próprio `exemplo.com.br` (Registro.br, DNS do próprio Registro.br) e o subdomínio de
  envio `mail.exemplo.com.br` verificado no Resend (região `us-east-1`; DKIM, MX e TXT de `send.mail` e CNAME
  `rsend.mail`, criados pelo usuário no painel do Registro.br). O agente pôs `RESEND_FROM` =
  `Meu portfólio <no-reply@mail.exemplo.com.br>` no `.env` local e na Vercel (Production e Preview, `encrypted`).
  Antes, o usuário tentou um subdomínio grátis do FreeDNS, mas o FreeDNS recusa nomes com `_` (o DKIM) em domínios
  compartilhados; esse caminho foi abandonado.
- O usuário removeu do Resend o domínio de teste `meuportfolio.chickenkiller.com` (2026-11-10).
- Falta: testar o envio real com o novo remetente, no `pnpm dev` (reiniciar para ler o `.env`) e na produção.
- A spec 106 está na produção desde o deploy de 2026-11-09. Sem `RESEND_API_KEY` na Vercel, o botão "Esqueci minha
  senha" não aparece; o `RESEND_FROM` novo vale a partir do deploy seguinte.

## Verificação

Em 2026-11-04, sobre o schema de teste `senha_teste` e o Resend de mentira (nenhum e-mail real saiu e
nenhum dado real mudou):

- `pnpm check` limpo; `tests/unit/password-reset.test.ts` (9 testes, escritos antes do código e vistos
  falhar) e a suíte unitária inteira: 182 passaram, 0 falharam;
- e2e `tests/e2e/password-reset.spec.ts`, 6 cenários nos três perfis (Chrome, Chrome do Pixel 7 e Safari
  do iPhone 16 Plus): **18 passaram, 0 pulados**: fluxo inteiro (pedido, e-mail, validações das duas
  senhas, troca, senha antiga recusada, nova aceita), link de uso único, token inventado recusado na
  página e no envio, e-mail sem conta com a mesma resposta e nenhuma mensagem, recusa do Resend sem
  efeito visível, e sessão antiga recusada na hora em `/api/backup` e em `/posicoes`;
- o teste da sessão antiga falhou (200 em vez de 401) antes de desligar o cache da sessão, e passa depois;
- `auth.spec.ts` (spec 050) no mesmo servidor: 13 passaram e 3 falharam, um cenário nos três perfis
  (as páginas levam à entrada e voltam ao endereço pedido). A entrada e o retorno a `/posicoes`
  funcionaram; a falha é a conferência final do título "Carteira do mês", porque o usuário descartável do
  schema de teste está sem carteira ("Nenhuma posição ainda"). Não foi repetido numa conta com dados;
- `PRUMO_TEST_DIST_DIR=.next-senhabuild pnpm build` passou e lista `/entrar/redefinir-senha`;
- visual conferido no navegador, em desktop e em 375 px: modo "esqueci", aviso de enviado, nova senha e
  link inválido (o botão "Pedir um novo link" saiu sem estilo porque `primaryButtonClass` é de um módulo
  de cliente e a página é de servidor: o bloco foi para um componente de cliente e o teste confere a cor);
- revisão independente (Codex `adversarial-review`, somente leitura): uma ocorrência, a do cache da
  sessão acima, corrigida e coberta por teste.

Não verificado:

- o envio real pelo Resend pelo agente: os testes automatizados usaram o Resend de mentira (contrato do SDK e
  `Idempotency-Key`). O usuário relatou depois que o envio real funcionou com o e-mail da conta do Resend
  (remetente padrão); o agente não viu esse e-mail nem a entrega, e o envio a outras pessoas não foi testado;
- o limite de 3 pedidos por minuto de `/request-password-reset`: a biblioteca o desliga fora da produção;
- o cenário de `auth.spec.ts` acima, numa conta com carteira.

Como rodar o e2e: `pnpm db:test-schema create senha_teste`, subir `resend-falso` e `senha-teste`
(`.claude/launch.json`) e
`E2E_PASSWORD_RESET_SCHEMA=senha_teste E2E_BASE_URL=http://localhost:3130 pnpm exec playwright test tests/e2e/password-reset.spec.ts --no-deps --project=desktop-chrome --project=mobile-chrome --project=mobile-safari`.
O Next reescreve o `tsconfig.json` (inclui `.next-senha`) ao subir esse servidor: desfaça com
`git checkout -- tsconfig.json`.

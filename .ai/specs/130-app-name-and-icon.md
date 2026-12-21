# 130 — Nome e ícone do app: Prumo

## Estado

Feito e verificado localmente em 2026-12-08, no ar desde o mesmo dia.

## Origem

Pedido do usuário em 2026-12-08: um nome melhor que "Meu portfólio", que valha para dinheiro, saúde e o
que vier depois, e um ícone próprio. O usuário escolheu o nome e enviou o desenho pronto (`prumo.svg`).

## Decisões

- O app se chama **Prumo** em tudo o que o usuário lê: título das páginas, menu, telas de entrar,
  redefinir senha e autorizar, e-mail de redefinição, README e apresentação do MCP.
- O desenho enviado é o ícone: `src/app/icon.svg` (aba), `src/app/apple-icon.png` (180×180, sem cantos
  arredondados, porque o iOS recorta) e `BrandMark` (`src/components/product/brand-mark.tsx`), que
  substitui o quadrado verde com o anel. As cores dele (`#123B29` e `#ACEDC7`) são do ícone, não do tema.
- Identificadores técnicos **não mudam**: formatos e nomes de arquivo do backup (`meu-portfolio-*`, os
  arquivos já exportados precisam continuar restaurando), `serverInfo.name` e `realm` do MCP, user-agent
  das cotações, repositório e endereço.
- A frase sob o nome, no menu, é "My life in control" (pedido do usuário em 2026-12-08), no lugar de
  "Private workspace".

## Fora do escopo

- Trocar o domínio, o projeto na Vercel ou o nome do repositório.
- Manifest e modo "app" no celular (o app continua abrindo no navegador).
- Pesquisa de marca registrada.

## Na publicação

Feito em 2026-12-08: `RESEND_FROM` na Vercel passou a "Prumo", no mesmo endereço (a variável vence o padrão do código).

## Verificação

- `pnpm check` e `tests/unit/password-reset.test.ts` (9 de 9) passaram.
- No navegador: menu aberto e recolhido, gaveta do celular, redefinir senha (celular) e autorizar. Título,
  `apple-mobile-web-app-title`, ícone da aba e do iPhone conferidos; os dois ícones respondem 200 sem cookie.
- Não executados: os cenários Playwright com o nome novo (`auth`, `password-reset`) e o teste num iPhone real.

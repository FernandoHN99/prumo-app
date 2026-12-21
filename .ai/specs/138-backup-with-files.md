# 138. Backup único com as fotos e os PDFs

Status: no ar desde 2026-12-13.

## Pedido

"Eu quero um arquivo que eu consiga fazer o export e import de tudo": até aqui o backup era um JSON, e as fotos da Dieta e os PDFs (dietas e
holerites) ficavam só no armazenamento. Levar o backup a outra conta ou ambiente perdia os arquivos. Também: validar a ida e a volta e todas as
ferramentas do MCP.

## Decisões

- **Um `.zip`**, com `backup.json` (o arquivo completo de sempre, sem mudança de formato) e cada arquivo numa pasta da área, com nome legível que termina no
  id: `dieta/fotos/2026-11-24-frente-<id>.jpg`, `dieta/pdfs/D26-<id>.pdf`, `renda/holerites/<nome>-<id>.pdf`. O id liga o arquivo ao dado. Sem fotos nem
  PDFs, continua sendo um `.json`; os `.json` antigos continuam valendo.
- **Montado e lido no navegador.** As funções da Vercel têm limite de 4,5 MB por pedido, e o backup passa de 90 MB: cada arquivo vai e volta sozinho, seis por vez, com
  nova tentativa e progresso no botão. O `.zip` é gravado sem compressão (fotos e PDFs já são comprimidos) por um módulo próprio e pequeno
  (`backup/domain/zip.ts`), que também lê o que o sistema compacta de novo.
- **Importar guarda primeiro os arquivos** que faltam na conta (ou que estão com outro tamanho) e só então troca os dados da área. Arquivo danificado (CRC) ou que
  não é foto nem PDF para antes de mexer nos dados da área.
- **Nada do backup vira caminho:** o caminho no armazenamento é refeito com o usuário da sessão. Em Renda, o `storageKey` do arquivo só vale dentro da pasta do próprio
  usuário. Antes, um backup adulterado podia apontar para o PDF de outra pessoa e abri-lo ou apagá-lo.
- O que não for achado ao exportar fica de fora **com aviso** na tela, com os nomes.

## Peças

`backup/domain/{zip,backup-files}.ts`, `backup/application/backup-files.ts`, rota `POST /api/backup/arquivos` (`check` e `store`, só com a área ligada),
`missingDietFiles`/`storeDietBackupFile`, `missingIncomeFiles`/`storeIncomeBackupFile`, `FileStorage.size` e a tela `backup-section.tsx`.

## Conferido

- **Com o histórico real**, numa conta do schema `teste` e armazenamento em disco: 30 dietas, 904 alimentos, 32 check-ins, 130 fotos, 27 PDFs e 1 holerite; `.zip` de
  93 MB, exportado em 3 s. Depois de **apagar tudo** (banco e arquivos), importar (7 s) devolveu os dados idênticos e os 158 arquivos iguais byte a byte; repetir não mudou
  nada; numa segunda conta, os mesmos arquivos com ids próprios, sem tocar na primeira. `.zip` cortado e danificado são recusados.
- No R2 de verdade, só leitura: os 157 arquivos da conta local estão lá, com o tamanho certo.
- `backup-files.spec.ts` no Chrome e no WebKit de iPhone; unitários do `.zip` (com o `unzip` do sistema) e integração das duas áreas.
- **MCP:** as 51 ferramentas são chamadas por algum teste de integração (`mcp-write-investments.test.ts` cobriu as cinco que faltavam e quebra se surgir uma sem teste).

## Pendências

- ~~O bucket do R2 era o mesmo no ambiente local e na produção.~~ Separado em 2026-12-13: o usuário criou `prumo-app-dev` e `prumo-app-prod`, e os 158 arquivos da conta
  local foram copiados para o Dev (conferidos por SHA-256). Com a cópia do Mac escondida, as telas e o backup leram os 158 do Dev. Gravar (157 arquivos em 28 s), ler e apagar
  também foi conferido no R2 de verdade, com uma conta descartável.
- ~~Migrar a produção.~~ Feito em 2026-12-13 (registro em `.ai/context/production.md`): a produção usa `prumo-app-prod`. Falta apagar o conteúdo do `meu-portfolio-anexos`
  (160 objetos, todos já copiados), com a confirmação do usuário, e ter uma chave do R2 por ambiente.
- Fotos acima de ~3,3 MB não passariam no limite da Vercel; a tela já reduz as fotos no envio (a maior tem 0,9 MB).

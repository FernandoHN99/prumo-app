# 146. Dieta: fotos e PDFs pelo MCP, e o que faltava nas telas

Estado: no ar desde 2026-12-22 e testada pelo usuário em 2026-12-23 com o Claude (envio direto, com o domínio do app liberado na rede dele) e com o ChatGPT (anexo da
conversa, depois da correção do host).

Origem: um chatbot fez o check-in do usuário pelo MCP e avisou que não conseguia enviar as fotos. Pedido (2026-12-22): revisar as ferramentas da Dieta; tudo o
que dá para fazer à mão deve dar para fazer pelo MCP. Substitui o "fora do escopo" da [143](143-no-in-app-ai-photo-delete-mcp-parity.md) para a Dieta.

## O que faltava

| Ação | Tela antes | MCP antes | Agora |
|---|---|---|---|
| Enviar foto num check-in já salvo | não | não | os dois |
| Trocar o arquivo de uma foto | não | não | os dois |
| Guardar ou trocar o PDF da dieta | sim | não | os dois |
| Remover só o PDF | não | não | os dois |
| Ver e apagar alimento do cadastro | não | só ver | os dois |

Cadastrar e corrigir alimento continua só pelo MCP: os valores vêm da fonte que o assistente consulta. O assistente não vê as fotos guardadas, só os dados
delas (privacidade).

## Decisões

- **O arquivo não viaja dentro da chamada.** O MCP é JSON, e o assistente teria que escrever a imagem em base64. `enviar_foto_dieta` e `enviar_pdf_dieta` têm
  três caminhos, nesta ordem:
  1. **Anexo do ChatGPT**: `_meta["openai/fileParams"] = ["arquivo"]`; o ChatGPT troca o anexo por um endereço temporário e o servidor baixa.
  2. **Envio direto**: sem `arquivo`, nada é gravado e a resposta traz `PUT /api/mcp/arquivos` com um código de 15 minutos, para quem executa código com rede.
  3. **Tela**: a mesma resposta traz o link do check-in, onde "Adicionar fotos" recebe as imagens.
- Limites: 15 MB (foto) e 10 MB (PDF) pelo anexo, como na tela; 4 MB no envio direto, porque a Vercel corta o corpo perto de 4,5 MB.
- Uma foto por pose em cada check-in: a segunda é recusada com o id da que existe, para trocar. "Outra" não tem limite.
- Alimento em uso não se apaga; a recusa diz em quais dietas ele está.
- O endereço da imagem leva `?v=` com a última alteração: sem isso, o navegador mostraria a foto antiga depois da troca.

## Segurança

- O código é um HMAC com `BETTER_AUTH_SECRET` e propósito próprio. Amarra a conexão, o usuário e o alvo exato (a foto com os dados dela, ou a dieta), vai só no
  cabeçalho e não tem estado: dentro do prazo, repetir grava por cima do mesmo registro.
- No envio se conferem de novo a conexão (não revogada, com escrita), a área e o dono. Nada do corpo é lido antes de o código valer.
- O endereço do anexo é argumento, logo não confiável: só `https` nos hosts de arquivos da OpenAI, sem porta, credencial nem redirecionamento, com 25 s e tamanho
  contado enquanto baixa. Host recusado aparece no log só pelo nome, para ajustar a lista se a OpenAI mudar de domínio.
- **Hosts aceitos:** `*.oaiusercontent.com` e, desde 2026-12-23, `oaisdmntpr<região>.blob.core.windows.net`, o armazenamento da OpenAI no Azure, por onde o ChatGPT
  entregou o anexo na produção (`brazilsouth`). O começo do nome não prova nada, porque qualquer pessoa registra uma conta do Azure: vale uma lista fechada de 22
  regiões, as que a OpenAI também publica em `sdmntpr<região>.oaiusercontent.com`, conferidas por DNS. Para incluir outra, confira os dois nomes antes.
- O log de cada envio diz como o arquivo veio (`anexo`: ausente, texto, recebido ou invalido), nunca o endereço.
- **Revogação no meio do envio:** a conexão é conferida de novo depois de o arquivo chegar, nos dois caminhos.
- **Pedidos ao mesmo tempo:** o primeiro arquivo de um registro usa o caminho padrão do id (um backup sem arquivos o reencontra por ele; a reserva é uma gravação condicional,
  `create`) e, havendo algo lá, o envio usa um caminho só dele. O registro só passa a apontar para o arquivo novo se ainda apontava para o que o pedido leu; quem perde apaga só o que gravou. Trocar uma
  foto apagada nesse meio-tempo é recusado, em vez de recriá-la, e a troca só muda os campos enviados.
- **Remover o PDF em duas etapas:** o código de confirmação vale só para o PDF que o resumo mostrou (`confirmationState`).
- O tipo é conferido pelos bytes, pelo mesmo caso de uso da tela. O armazenamento segue privado: ninguém recebe endereço do R2.

## Limites conhecidos

- **O ChatGPT reduz a foto:** a do teste chegou em WebP com 70 KB; as enviadas antes têm cerca de 650 KB. Para guardar com mais qualidade, use a tela.
- A OpenAI não documenta os hosts nem a duração do endereço do anexo, e há relato de o aplicativo de celular mandar um texto no lugar dele; nesse caso valem os
  caminhos 2 e 3.
- O Claude (claude.ai) não tem forma documentada de passar um anexo a um MCP, e a rede do ambiente de código dele é restrita: o caminho 2 depende de o domínio do
  Prumo estar liberado nas configurações da conta (com ele liberado, funcionou em 2026-12-23). Sem isso, sobra o link da tela.
- A conexão revogada nos segundos em que o arquivo já está indo para o R2 ainda conclui aquele envio.
- Se o R2 falhar ao apagar, o registro já saiu e o arquivo privado fica órfão, como em todo apagar da Dieta hoje. Uma fila de exclusão resolveria todos.

## Verificação

- Automática: tipos, ESLint e 520 testes de unidade; integração em schema próprio: `mcp-diet-files` (novo, 12 cenários: os dois caminhos, troca, pose repetida,
  outra pessoa, só leitura, área desligada, revogação antes e durante o envio, corridas de foto e de PDF, PDF e alimento apagados), `diet`, `mcp-write-diet` e
  `diet-backup`; no `teste`: `mcp-write` (o total de ferramentas de leitura estava desatualizado desde os Treinos: 11), `mcp` e `mcp-write-health`.
- Interface: `diet-manage.spec.ts` no computador e no celular, com foto adicionada e trocada num check-in salvo e PDF anexado e removido. Rode um aparelho por vez:
  os dois usam a mesma conta e as mesmas datas.
- HTTP real no servidor local: ferramenta, `PUT` com o código, foto na tela; sem código, 401.
- Revisão independente do Codex (segurança), 1ª volta: seis achados; os de corrida entre banco e armazenamento, revogação durante o envio, troca que recriava foto e
  confirmação do PDF foram corrigidos com teste; o do tamanho do código não ocorria (a observação vai até 500 caracteres), mas ganhou folga e teste.
- 2ª volta do Codex: cinco achados. Corrigidos com teste: primeiros envios simultâneos no mesmo caminho, remoção presa ao PDF confirmado e troca que desfazia
  edições. Os outros dois ficaram como limites conhecidos, acima. As últimas correções têm teste, sem terceira volta.
- **Produção, 2026-12-23** (logs): Claude, quatro fotos e um PDF pelo envio direto. ChatGPT: cinco chamadas sem anexo reconhecido, de causa não registrada (o log
  ainda não dizia o formato); uma com o anexo, recusada pelo host do Azure; e a última sem ele, como a mensagem da recusa manda.
- **Correção do host:** o teste com o endereço real falhou antes e passou depois; tipos, ESLint, 527 testes de unidade e 38 de integração (`mcp-diet-files`,
  `mcp-income-files` e `mcp`). Revisão independente do Codex (segurança): só o nome do host recusado no log, que é proposital.
- **ChatGPT real, 2026-12-23:** depois da correção, uma foto solta entrou no check-in pelo anexo. Não testados: PDF e várias fotos na mesma conversa. Depois de publicar
  mudança nas ferramentas, atualize a lista no conector (Refresh) e abra uma conversa nova.

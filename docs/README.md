# Documentação do projeto

Esta pasta reúne a documentação destinada principalmente a humanos: arquitetura,
decisões, regras de negócio, explicações funcionais e técnicas, guias de
desenvolvimento e de operação.

O contexto de descoberta e trabalho dos agentes está em
`../.ai/README.md`.

## Guias disponíveis

- [Guia de estilos](style-guide.md): cores, componentes, estados e
  acessibilidade compartilhados por todas as áreas; leitura obrigatória
  antes de alterar interfaces.
- [Decisões de arquitetura e funcionamento](architecture.md):
  escolhas confirmadas, como as áreas do aplicativo se relacionam e as
  questões ainda em aberto.
- [Formato do backup](backup-format.md): o arquivo JSON de cada área e o
  backup único, as versões e como mudá-los junto com o modelo de dados.
- [Job de cotações](quote-sync-job.md): como as cotações, o CDI e a Selic são
  atualizados fora da navegação (função do Neon e execução local).
- [Fluxo de Git e commits](git-workflow.md): aprovação do usuário,
  padrão das mensagens e organização do histórico.
- [Privacidade](privacidade.md): o que é público, o que fica em variáveis de
  ambiente e o que fica na pasta privada `.private/`; valores de exemplo e o hook
  de commit. Leitura obrigatória para agentes.
- [Desenvolvimento local](desenvolvimento-local.md): o app inteiro na máquina com
  Docker (Postgres, MinIO no lugar do R2, Mailpit no lugar do Resend, Gemini falso).
- [Configuração](configuracao.md): todas as variáveis de ambiente, a primeira
  instalação e os segredos.
- [Fluxo de trabalho com IA](ai-workflow.md): a skill `new-task`, uso do
  Superpowers, subagentes, Codex e navegador, e a verificação proporcional.

Quando um documento daqui for a fonte principal de um assunto,
os entrypoints e documentos de `.ai/` devem referenciá-lo,
sem manter outra versão do mesmo conteúdo.

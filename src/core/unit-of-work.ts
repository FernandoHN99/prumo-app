/**
 * Unidade de trabalho (spec 142): roda um trecho com os repositórios ligados a uma mesma transação. Tudo dentro de
 * `run` grava junto ou não grava nada. O adaptador do Prisma abre `$transaction`; o de memória, usado nos testes,
 * só entrega os repositórios.
 */
export interface UnitOfWork<Repositories> {
  run<T>(work: (repositories: Repositories) => Promise<T>): Promise<T>;
}

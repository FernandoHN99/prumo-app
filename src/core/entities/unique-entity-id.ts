import { randomUUID } from "node:crypto";

// Identidade de uma entidade (spec 142, F7). Nasce aqui quando a entidade é nova; quando vem do banco, guarda o id
// gravado. Duas entidades são a mesma quando os ids são iguais.
export class UniqueEntityId {
  private readonly value: string;

  constructor(value?: string) {
    this.value = value ?? randomUUID();
  }

  toString() {
    return this.value;
  }

  toValue() {
    return this.value;
  }

  equals(id: UniqueEntityId) {
    return id.toValue() === this.value;
  }
}

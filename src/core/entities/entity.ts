import { UniqueEntityId } from "@/core/entities/unique-entity-id";

// Base das entidades (spec 142, F7): identidade mais as propriedades, que só a própria entidade muda.
export abstract class Entity<Props> {
  private readonly _id: UniqueEntityId;
  protected props: Props;

  get id() {
    return this._id;
  }

  protected constructor(props: Props, id?: UniqueEntityId) {
    this.props = props;
    this._id = id ?? new UniqueEntityId();
  }

  equals(entity: Entity<unknown>) {
    return entity === this || entity.id.equals(this._id);
  }
}

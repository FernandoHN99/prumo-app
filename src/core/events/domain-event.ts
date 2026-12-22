import type { UniqueEntityId } from "@/core/entities/unique-entity-id";

// Um fato do domínio que já aconteceu (spec 142, F7), como "a competência fechou". Leva o agregado que o produziu.
export interface DomainEvent {
  readonly occurredAt: Date;
  getAggregateId(): UniqueEntityId;
}

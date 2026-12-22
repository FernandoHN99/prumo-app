// Quem reage a um evento de domínio (spec 142, F7): registra as inscrições uma vez, ao ser montado na composição.
export interface EventHandler {
  setupSubscriptions(): void;
}

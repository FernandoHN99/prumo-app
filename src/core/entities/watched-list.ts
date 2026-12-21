// Lista observada (spec 142, F7): os filhos de um agregado (as posições do mês) com o que entrou e o que saiu desde que
// a lista foi carregada, para o repositório gravar só a diferença. Tirar um item novo o esquece; devolver um item que
// tinha saído desfaz a saída.
export abstract class WatchedList<T> {
  private currentItems: T[];
  private initial: T[];
  private added: T[] = [];
  private removed: T[] = [];

  constructor(initialItems: readonly T[] = []) {
    this.currentItems = [...initialItems];
    this.initial = [...initialItems];
  }

  /** Dois itens são o mesmo filho (a mesma conta e ativo, por exemplo). */
  abstract compareItems(a: T, b: T): boolean;

  getItems(): readonly T[] {
    return this.currentItems;
  }

  getNewItems(): readonly T[] {
    return this.added;
  }

  getRemovedItems(): readonly T[] {
    return this.removed;
  }

  exists(item: T) {
    return this.currentItems.some((current) => this.compareItems(item, current));
  }

  add(item: T) {
    if (this.within(this.removed, item)) {
      this.removed = this.without(this.removed, item);
    }

    if (!this.within(this.added, item) && !this.within(this.initial, item)) {
      this.added.push(item);
    }

    if (!this.exists(item)) {
      this.currentItems.push(item);
    }
  }

  remove(item: T) {
    this.currentItems = this.without(this.currentItems, item);

    if (this.within(this.added, item)) {
      this.added = this.without(this.added, item);
      return;
    }

    if (!this.within(this.removed, item)) {
      this.removed.push(item);
    }
  }

  /** Troca a lista inteira: calcula o que entrou e o que saiu em relação à carregada. */
  update(items: readonly T[]) {
    this.added = items.filter((item) => !this.within(this.initial, item));
    this.removed = this.initial.filter((item) => !items.some((next) => this.compareItems(item, next)));
    this.currentItems = [...items];
  }

  private within(list: readonly T[], item: T) {
    return list.some((other) => this.compareItems(item, other));
  }

  private without(list: readonly T[], item: T) {
    return list.filter((other) => !this.compareItems(item, other));
  }
}

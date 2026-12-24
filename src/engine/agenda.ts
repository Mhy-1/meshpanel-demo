interface Entry {
  at: number;
  order: number;
  run: () => void;
}

/** What happens next. Entries at the same moment run in the order they were added, so a run can be repeated. */
export class Agenda {
  private heap: Entry[] = [];
  private order = 0;

  add(at: number, run: () => void) {
    const { heap } = this;
    heap.push({ at, order: (this.order += 1), run });
    let i = heap.length - 1;
    while (i > 0) {
      const up = (i - 1) >> 1;
      if (!before(heap[i]!, heap[up]!)) break;
      [heap[i], heap[up]] = [heap[up]!, heap[i]!];
      i = up;
    }
  }

  get nextAt(): number {
    return this.heap[0]?.at ?? Infinity;
  }

  take(): Entry | undefined {
    const { heap } = this;
    const first = heap[0];
    const last = heap.pop();
    if (!first || !last || heap.length === 0) return first;
    heap[0] = last;
    let i = 0;
    for (;;) {
      let least = i;
      for (const child of [2 * i + 1, 2 * i + 2]) if (child < heap.length && before(heap[child]!, heap[least]!)) least = child;
      if (least === i) return first;
      [heap[i], heap[least]] = [heap[least]!, heap[i]!];
      i = least;
    }
  }
}

const before = (a: Entry, b: Entry) => a.at < b.at || (a.at === b.at && a.order < b.order);

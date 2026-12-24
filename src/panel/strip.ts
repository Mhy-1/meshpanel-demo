import { COLUMN_MS, type Column, type Recorder } from '../engine/recorder';
import type { Action } from '../engine/simulation';
import { drawSign, INK } from './lettering';

export const COLUMN = 0.18;
/** Signs stand side by side in a column, which lets each of them be printed large. */
const ABREAST = 2;
const RED = '#d01f0c';
/** The signs stand between these two heights, as shares of the paper. Words go above. */
const TOP = 0.35;
const FOOT = 0.94;
const PAPER = '#fbf8f0';
const GRID = 'rgba(222, 92, 40, 0.3)';
const FONT = '"Panel Silk", "Panel Arabic", sans-serif';
/** Ten seconds between two printed times. */
const TIMES = 20;
/** Words reach over this many columns at most, and are printed again on each. */
const REACH = 20;

export interface StripWords {
  mark(action: Action): string;
  clock(ms: number): string;
}

interface Label {
  column: number;
  row: 0 | 1;
  words: string;
  /** Width in columns. */
  wide: number;
  bold: boolean;
}

/**
 * Prints the strip, one column every half second and one sign per finished request. The canvas is a loop:
 * paper that has left the panel is printed over, so scrolling is only a matter of moving the picture.
 */
export class Strip {
  readonly canvas = document.createElement('canvas');
  readonly columns: number;
  private pen: CanvasRenderingContext2D;
  private printed = 0;
  private labels: Label[] = [];
  /** Rows of signs that a usual half second leaves room for. */
  rows = rowsFor(20);

  constructor(
    /** Length and height of the visible paper, in units. */
    readonly size: { length: number; height: number },
    readonly scale: number,
    private words: StripWords,
    readonly mirrored: boolean,
  ) {
    this.columns = Math.ceil(size.length / COLUMN) + 1;
    this.canvas.width = Math.round(this.columns * COLUMN * scale);
    this.canvas.height = Math.round(size.height * scale);
    this.pen = this.canvas.getContext('2d')!;
    this.blank();
  }

  private blank() {
    this.pen.fillStyle = PAPER;
    this.pen.fillRect(0, 0, this.canvas.width, this.canvas.height);
    for (let i = 0; i < this.columns; i += 1) this.grid(i * COLUMN);
  }

  /** Prints what has finished since the last time. Returns whether there is new ink. */
  print(record: Recorder, now: number): boolean {
    const complete = Math.floor(now / COLUMN_MS);
    const fresh = complete < this.printed;
    if (fresh) {
      this.printed = 0;
      this.labels = [];
      this.blank();
    }
    if (complete === this.printed) return fresh;
    for (let number = Math.max(this.printed, record.first, complete - this.columns); number < complete; number += 1) {
      this.column(number, record.columns[number - record.first]!);
    }
    this.printed = complete;
    return true;
  }

  /** How far the loop has turned, from 0 to 1. The newest column sits at the slot. */
  turn(now: number): number {
    return (now / COLUMN_MS / this.columns) % 1;
  }

  private place(number: number) {
    const slot = number % this.columns;
    return (this.mirrored ? this.columns - 1 - slot : slot) * COLUMN;
  }

  private column(number: number, column: Column) {
    const { pen, scale, size, mirrored } = this;
    const x = this.place(number);
    this.label(number, column);
    pen.save();
    pen.scale(scale, scale);
    pen.beginPath();
    pen.rect(x, 0, COLUMN, size.height);
    pen.clip();
    pen.fillStyle = PAPER;
    pen.fillRect(x, 0, COLUMN, size.height);
    pen.restore();
    this.grid(x);

    pen.save();
    pen.scale(scale, scale);
    printSigns(pen, x, column, size.height, this.rows);
    pen.beginPath();
    pen.rect(x, 0, COLUMN, size.height);
    pen.clip();
    for (const { column: at, row, words, bold } of this.labels) {
      const start = x + (mirrored ? number - at + 1 : at - number) * COLUMN;
      pen.fillStyle = INK;
      if (bold) pen.fillRect(start - 0.009, size.height * (row ? 0.19 : 0.05), 0.018, size.height * (row ? 0.75 : 0.89));
      pen.globalAlpha = bold ? 1 : 0.66;
      pen.font = this.font(bold);
      pen.direction = mirrored ? 'rtl' : 'ltr';
      pen.textAlign = 'start';
      pen.textBaseline = 'alphabetic';
      pen.fillText(words, start + (mirrored ? -1 : 1) * (bold ? 0.05 : 0.02), size.height * (row ? 0.3 : 0.15));
      pen.globalAlpha = 1;
    }
    pen.restore();
  }

  private font(bold: boolean) {
    return `${bold ? 700 : 560} ${this.size.height * (this.mirrored ? 0.155 : 0.138)}px ${FONT}`;
  }

  /** Marks go on the upper line, or on the lower one while the upper is taken. Times give way to marks. */
  private label(number: number, column: Column) {
    const { pen } = this;
    this.labels = this.labels.filter((one) => one.column > number - REACH);
    const free = (row: 0 | 1) => this.labels.every((one) => one.row !== row || one.column + one.wide < number);
    const add = (words: string, row: 0 | 1, bold: boolean) => {
      pen.font = this.font(bold);
      this.labels.push({ column: number, row, words, bold, wide: pen.measureText(words).width / COLUMN + 1.5 });
    };
    const marks = column.marks.filter((action, i) => action.do !== 'slow' || column.marks[i + 1]?.do !== 'slow');
    const words = marks.map((action) => this.words.mark(action)).join(', ');
    if (words) add(words, free(0) ? 0 : 1, true);
    if (number % TIMES === 0 && number > 0 && free(1)) add(this.words.clock(number * COLUMN_MS), 1, false);
  }

  private grid(x: number) {
    const { pen, scale, size } = this;
    pen.save();
    pen.scale(scale, scale);
    pen.fillStyle = GRID;
    for (const at of [TOP, FOOT]) pen.fillRect(x, size.height * at + (at === TOP ? -0.006 : 0.004), COLUMN, 0.008);
    pen.restore();
  }
}

/** One sign per request, the bad ones at the bottom where the eye compares them. */
export function printSigns(pen: CanvasRenderingContext2D, x: number, column: Column, height: number, rows: number) {
  const top = height * TOP;
  const foot = height * FOOT;
  const all = column.served + column.degraded + column.failed;
  const step = Math.min((foot - top) / Math.max(rows, Math.ceil(all / ABREAST)), COLUMN / (ABREAST + 0.25));
  const size = step * 0.8;
  let n = 0;
  for (const [sign, ink] of [['failed', RED], ['degraded', INK], ['served', INK]] as const) {
    pen.fillStyle = pen.strokeStyle = ink;
    for (let i = 0; i < column[sign]; i += 1, n += 1) {
      const across = (n % ABREAST) - (ABREAST - 1) / 2;
      drawSign(pen, sign, x + COLUMN / 2 + across * step, foot - (Math.floor(n / ABREAST) + 0.5) * step, size);
    }
  }
}

/** Room for the requests of a half second, with some to spare for the rush after an outage. */
export const rowsFor = (rate: number) => Math.ceil((rate * COLUMN_MS * 1.5) / 1000 / ABREAST);

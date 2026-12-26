/**
 * What one `u` takes back in Vim mode: everything from one visit to Insert
 * mode, with the command that began it (`cw`, `o`), as in Vim. The editor's
 * own history cuts that into several steps, by time and by cursor moves.
 *
 * Steps are named by how deep the editor's history is: a visit that began at
 * depth 3 and ended at depth 7 is undone in four steps, and redone in four.
 */
export class InsertVisits {
  private visits: { from: number; to: number }[] = [];
  /** The depth before the command that is running, once it changed something. */
  private before: number | null = null;
  /** The depth at which the visit that is going on began. */
  private start: number | null = null;

  /** A change that was not an undo or a redo took the history from one depth to another. */
  changed(from: number, to: number) {
    // What was undone before this change cannot be redone any more.
    this.visits = this.visits.filter((visit) => visit.to <= from);
    if (this.start === null) this.before ??= from;
    if (to >= from) return;
    // The history was full and lost its oldest steps, so every depth moved.
    const lost = from + 1 - to;
    this.visits = this.visits
      .map((visit) => ({ from: visit.from - lost, to: visit.to - lost }))
      .filter((visit) => visit.from >= 0);
    if (this.start !== null) this.start = Math.max(0, this.start - lost);
    if (this.before !== null) this.before = Math.max(0, this.before - lost);
  }

  /** The command that ran is over. */
  commandOver() {
    this.before = null;
  }

  entered(depth: number) {
    this.start ??= this.before ?? depth;
  }

  left(depth: number) {
    if (this.start !== null && depth - this.start > 1) this.visits.push({ from: this.start, to: depth });
    this.start = null;
  }

  /** The cursor was moved by hand while text was being inserted: what follows is undone on its own, as in Vim. */
  moved(depth: number) {
    if (this.start === null) return;
    this.left(depth);
    this.start = depth;
  }

  undoSteps(depth: number): number {
    const visit = this.visits.find(({ to }) => to === depth);
    return visit ? visit.to - visit.from : 1;
  }

  redoSteps(depth: number): number {
    const visit = this.visits.find(({ from }) => from === depth);
    return visit ? visit.to - visit.from : 1;
  }
}

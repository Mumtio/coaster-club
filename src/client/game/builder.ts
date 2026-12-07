// Builder state: route editing, undo/redo and connector-aware auto-orientation.
import { DX, DY, exitDir, opposite, rotationsForEntry, rotCCW } from '../../shared/core/pieces';
import { cellKind, evaluate, isBlocked, key, placementBlocker } from '../../shared/core/engine';
import type { BuildPiece, Challenge, Dir, Evaluation, PlacedPiece, Route } from '../../shared/core/types';

export type BackEnd = { x: number; y: number; outDir: Dir };

export class Builder {
  route: Route = [];
  private undoStack: Route[] = [];
  private redoStack: Route[] = [];
  ev: Evaluation;
  private listeners: (() => void)[] = [];

  constructor(public ch: Challenge) {
    this.ev = evaluate(ch, this.route);
  }

  onChange(fn: () => void) {
    this.listeners.push(fn);
  }

  private commit(next: Route) {
    this.undoStack.push(this.route);
    if (this.undoStack.length > 50) this.undoStack.shift();
    this.redoStack = [];
    this.set(next);
  }

  set(next: Route) {
    this.route = next;
    this.ev = evaluate(this.ch, this.route);
    for (const l of this.listeners) l();
  }

  load(route: Route) {
    this.undoStack = [];
    this.redoStack = [];
    this.set(route.map((p) => ({ ...p })));
  }

  get canUndo() {
    return this.undoStack.length > 0;
  }
  get canRedo() {
    return this.redoStack.length > 0;
  }

  undo() {
    const prev = this.undoStack.pop();
    if (!prev) return;
    this.redoStack.push(this.route);
    this.set(prev);
  }

  redo() {
    const next = this.redoStack.pop();
    if (!next) return;
    this.undoStack.push(this.route);
    this.set(next);
  }

  at(x: number, y: number): PlacedPiece | undefined {
    return this.route.find((p) => p.x === x && p.y === y);
  }

  canPlace(x: number, y: number, type: BuildPiece): string | null {
    return placementBlocker(this.ch, this.route, x, y, type);
  }

  place(x: number, y: number, type: BuildPiece, rot: Dir): boolean {
    if (this.canPlace(x, y, type)) return false;
    this.commit([...this.route, { x, y, type, rot }]);
    return true;
  }

  /**
   * Tap-to-build: place `type` at (x, y), first bending the turn at either end
   * of the track toward this cell, so players can tap along the path they want.
   * Bend and placement are one undo step. Returns the rotation used, or null.
   */
  placeAuto(x: number, y: number, type: BuildPiece, fallback: Dir): Dir | null {
    if (this.canPlace(x, y, type)) return null;
    const { route, rot } = this.preview(x, y, type, fallback);
    this.commit(route);
    return rot;
  }

  /** The route placeAuto would produce, without committing it. */
  preview(x: number, y: number, type: BuildPiece, fallback: Dir): { route: Route; rot: Dir } {
    const original = this.route;
    const originalEv = this.ev;
    const bent = this.bendToward(x, y);
    if (bent) {
      this.route = bent;
      this.ev = evaluate(this.ch, bent);
    }
    const rot = this.autoRotation(x, y, type, fallback);
    this.route = original;
    this.ev = originalEv;
    return { route: [...(bent ?? original), { x, y, type, rot }], rot };
  }

  /** Re-aim an end-of-chain turn so it connects to (x, y). Null if none applies. */
  private bendToward(x: number, y: number): Route | null {
    const adj = (ax: number, ay: number) => Math.abs(ax - x) + Math.abs(ay - y) === 1;
    const swap = (p: PlacedPiece, rot: Dir) => this.route.map((q) => (q === p ? { ...q, rot } : q));

    // Forward chain: the last traced tile, if it is a turn beside (x, y).
    const tiles = this.ev.trace.tiles;
    const last = tiles.length > 1 ? tiles[tiles.length - 1] : undefined;
    const open = this.ev.trace.openEnd;
    if (last && last.type === 'turn' && adj(last.x, last.y) && !(open && open.x === x && open.y === y)) {
      const p = this.at(last.x, last.y);
      for (const rot of rotationsForEntry('turn', last.inDir)) {
        const out = exitDir('turn', rot, last.inDir)!;
        if (p && last.x + (DX[out] ?? 0) === x && last.y + (DY[out] ?? 0) === y) return swap(p, rot);
      }
    }

    // Backward chain from the station rear: its far-end turn, if beside (x, y).
    const tail = this.backTail();
    if (tail && tail.piece.type === 'turn' && adj(tail.piece.x, tail.piece.y)) {
      const back = this.backEnd();
      if (back && back.x === x && back.y === y) return null;
      const inDir = ([0, 1, 2, 3] as Dir[]).find((d) => x + (DX[d] ?? 0) === tail.piece.x && y + (DY[d] ?? 0) === tail.piece.y);
      if (inDir === undefined) return null;
      const rot = rotationsForEntry('turn', inDir).find((r) => exitDir('turn', r, inDir) === tail.outDir);
      if (rot !== undefined && rot !== tail.piece.rot) return swap(tail.piece, rot);
    }
    return null;
  }

  /** The last placed piece walking back from the station entrance, and its exit. */
  private backTail(): { piece: PlacedPiece; outDir: Dir } | null {
    const { x: sx, y: sy } = this.ch.station;
    let x = sx - 1;
    let y = sy;
    let outDir: Dir = 1;
    let tail: { piece: PlacedPiece; outDir: Dir } | null = null;
    const fwd = new Set(this.ev.trace.tiles.map((t) => key(t.x, t.y)));
    const seen = new Set<string>();
    for (let i = 0; i < 64; i++) {
      const p = this.at(x, y);
      if (!p || fwd.has(key(x, y)) || seen.has(key(x, y))) return tail;
      seen.add(key(x, y));
      let inDir: Dir | null = null;
      for (const d of [0, 1, 2, 3] as Dir[]) if (exitDir(p.type, p.rot, d) === outDir) inDir = d;
      if (inDir === null) return tail;
      tail = { piece: p, outDir };
      x -= DX[inDir] ?? 0;
      y -= DY[inDir] ?? 0;
      outDir = inDir;
    }
    return tail;
  }

  remove(x: number, y: number): boolean {
    if (!this.at(x, y)) return false;
    this.commit(this.route.filter((p) => !(p.x === x && p.y === y)));
    return true;
  }

  rotate(x: number, y: number): boolean {
    const p = this.at(x, y);
    if (!p) return false;
    const next = this.nextRotation(p);
    this.commit(this.route.map((q) => (q === p ? { ...q, rot: next } : q)));
    return true;
  }

  clear() {
    if (this.route.length === 0) return;
    this.commit([]);
  }

  /** Rotation cycling that skips symmetric duplicates. */
  private nextRotation(p: PlacedPiece): Dir {
    const sym = p.type === 'straight' || p.type === 'scenic' || p.type === 'brake' || p.type === 'loop';
    if (sym) return (p.rot % 2 === 0 ? 1 : 0) as Dir;
    return ((p.rot + 1) % 4) as Dir;
  }

  private free(x: number, y: number): boolean {
    const k = cellKind(this.ch, x, y);
    if (k === null || isBlocked(k)) return false;
    if (x === this.ch.station.x && y === this.ch.station.y) return false;
    return !this.at(x, y);
  }

  /** Walk backwards from the station entrance through placed pieces. */
  backEnd(): BackEnd | null {
    const { x: sx, y: sy } = this.ch.station;
    let x = sx - 1;
    let y = sy;
    let outDir: Dir = 1;
    const seen = new Set<string>();
    const fwd = new Set(this.ev.trace.tiles.map((t) => key(t.x, t.y)));
    for (let i = 0; i < 64; i++) {
      const k = cellKind(this.ch, x, y);
      if (k === null || isBlocked(k)) return null;
      if (fwd.has(key(x, y)) && !(x === sx && y === sy)) return null; // chains have met
      const p = this.at(x, y);
      if (!p) return { x, y, outDir };
      if (seen.has(key(x, y))) return null;
      seen.add(key(x, y));
      // Find the travel direction that enters this piece and leaves heading outDir.
      let inDir: Dir | null = null;
      for (const d of [0, 1, 2, 3] as Dir[]) {
        if (exitDir(p.type, p.rot, d) === outDir) {
          inDir = d;
          break;
        }
      }
      if (inDir === null) return null;
      x -= DX[inDir] ?? 0;
      y -= DY[inDir] ?? 0;
      outDir = inDir;
    }
    return null;
  }

  /**
   * Pick a sensible rotation for placing `type` at (x, y):
   * continue the forward chain, else feed the backward chain, else keep `fallback`.
   */
  autoRotation(x: number, y: number, type: BuildPiece, fallback: Dir): Dir {
    const open = this.ev.trace.openEnd;
    const { x: sx, y: sy } = this.ch.station;
    const target = { x: sx - 1, y: sy };
    const dist = (ax: number, ay: number) => Math.abs(ax - target.x) + Math.abs(ay - target.y);

    if (open && open.x === x && open.y === y) {
      const cands = rotationsForEntry(type, open.dir);
      if (cands.length === 1) return cands[0]!;
      // Turn: prefer an exit into a free cell, then the one heading home.
      const scored = cands.map((rot) => {
        const out = exitDir(type, rot, open.dir)!;
        const nx = x + (DX[out] ?? 0);
        const ny = y + (DY[out] ?? 0);
        const ok = this.free(nx, ny) || (nx === target.x && ny === target.y && !this.at(nx, ny)) ? 0 : 10;
        const home = this.at(target.x, target.y) || (nx === sx && ny === sy) ? 0 : dist(nx, ny);
        // Mild preference for clockwise circuits from an east-facing station.
        return { rot, s: ok + home * 0.1 + (out === ((open.dir + 1) % 4) ? 0 : 0.05) };
      });
      scored.sort((a, b) => a.s - b.s);
      return scored[0]!.rot;
    }

    const back = this.backEnd();
    if (back && back.x === x && back.y === y) {
      const d = back.outDir;
      if (type === 'turn') {
        // Turn sides must include exit side d; entry from the other side.
        const cands: Dir[] = [d, rotCCW(d)];
        const scored = cands.map((rot) => {
          const other = rot === d ? ((rot + 1) % 4) as Dir : rot;
          const px = x + (DX[other] ?? 0);
          const py = y + (DY[other] ?? 0);
          const okFree = this.free(px, py) ? 0 : 10;
          const ev = this.ev.trace.openEnd;
          const meet = ev && ev.x === px && ev.y === py ? -5 : 0;
          return { rot, s: okFree + meet };
        });
        scored.sort((a, b) => a.s - b.s);
        return scored[0]!.rot;
      }
      return d;
    }

    // Free placement: align with a neighbouring piece's open side if any.
    for (const d of [0, 1, 2, 3] as Dir[]) {
      const n = this.at(x + (DX[d] ?? 0), y + (DY[d] ?? 0));
      if (!n) continue;
      if (type === 'turn') return fallback;
      return (d % 2 === 0 ? (type === 'lift' || type === 'drop' ? opposite(d) : 0) : type === 'lift' || type === 'drop' ? opposite(d) : 1) as Dir;
    }
    return fallback;
  }
}

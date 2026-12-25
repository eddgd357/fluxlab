export const MAX_HISTORY_DEPTH = 50;

export interface HistoryState<T> {
  readonly past: readonly T[];
  readonly present: T;
  readonly future: readonly T[];
}

export function createHistory<T>(initial: T): HistoryState<T> {
  return {
    past: [],
    present: initial,
    future: [],
  };
}

export function pushHistory<T>(
  state: HistoryState<T>,
  next: T,
  maxDepth = MAX_HISTORY_DEPTH
): HistoryState<T> {
  const limit = Math.max(0, Math.floor(Number.isFinite(maxDepth) ? maxDepth : MAX_HISTORY_DEPTH));
  const combined = [...state.past, state.present];
  const past =
    limit === 0
      ? []
      : combined.length > limit
        ? combined.slice(combined.length - limit)
        : combined;

  return {
    past,
    present: next,
    future: [],
  };
}

export function undoHistory<T>(state: HistoryState<T>): HistoryState<T> {
  if (state.past.length === 0) {
    return state;
  }
  const previous = state.past[state.past.length - 1];
  const past = state.past.slice(0, -1);
  const future = [state.present, ...state.future];

  return {
    past,
    present: previous,
    future,
  };
}

export function redoHistory<T>(state: HistoryState<T>): HistoryState<T> {
  if (state.future.length === 0) {
    return state;
  }
  const next = state.future[0];
  const future = state.future.slice(1);
  const past = [...state.past, state.present];

  return {
    past,
    present: next,
    future,
  };
}

export function canUndo<T>(state: HistoryState<T>): boolean {
  return state.past.length > 0;
}

export function canRedo<T>(state: HistoryState<T>): boolean {
  return state.future.length > 0;
}

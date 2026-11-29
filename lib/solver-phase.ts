export type RouteEntryDecision = "wait" | "fetch" | "skip";

export type SolverPhase = "loading" | "error" | "setup" | "solving";

/**
 * What the route may do once its puzzle request has settled.
 * A date listed in the index is not consulted: a listed date whose body did
 * not load is fetched again, and a failed request waits instead of looking
 * like a puzzle that was never saved.
 */
export function routeEntryDecision(input: {
  datesReady: boolean;
  evaluated: boolean;
  hasPuzzle: boolean;
  isLoading: boolean;
  isSample: boolean;
  puzzleError: boolean;
}): RouteEntryDecision {
  if (input.isLoading || !input.datesReady || input.puzzleError) {
    return "wait";
  }
  if (input.evaluated || input.isSample || input.hasPuzzle) {
    return "skip";
  }
  return "fetch";
}

/** Which body the solver page shows. A failed load is not the empty setup form. */
export function solverPhase(input: {
  hasPuzzle: boolean;
  isLoading: boolean;
  puzzleError: boolean;
}): SolverPhase {
  if (input.isLoading) {
    return "loading";
  }
  if (input.puzzleError) {
    return "error";
  }
  if (input.hasPuzzle) {
    return "solving";
  }
  return "setup";
}

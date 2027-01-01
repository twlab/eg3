// Only the traversal budget is recoverable by narrowing the current locus.
// Preserve the distinction across the worker boundary without matching UI text.
export class VisitLimitError extends Error {
  constructor() {
    super("Too many graph visits to display. Zoom in to a smaller region.");
  }
}

// Errors the repositories throw for bad input. A controller (not written yet)
// turns them into 400 VALIDATION_ERROR responses; see docs/endpoints.md, section 8.

export interface FieldProblem {
  field: string;
  message: string;
}

export class ValidationError extends Error {
  constructor(public details: FieldProblem[]) {
    super('Request validation failed');
  }
}

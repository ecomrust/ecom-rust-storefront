export interface ActionError {
  code: string;
  message: string;
  fields: Record<string, string[]>;
  details: Record<string, unknown>;
}

export type ActionResult<T> = { ok: true; data: T } | { ok: false; error: ActionError };

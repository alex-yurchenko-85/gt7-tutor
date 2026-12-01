// Extended SQLite result codes: https://www.sqlite.org/rescode.html
export const SQLITE_CONSTRAINT_CHECK = 275;
export const SQLITE_CONSTRAINT_FOREIGNKEY = 787;
export const SQLITE_CONSTRAINT_UNIQUE = 2067;
const SQLITE_BUSY = 5;
const SQLITE_LOCKED = 6;

function errcode(error: unknown): number | undefined {
  return typeof error === 'object' && error !== null ? (error as { errcode?: number }).errcode : undefined;
}

export function isUniqueViolation(error: unknown): boolean {
  return errcode(error) === SQLITE_CONSTRAINT_UNIQUE;
}

export function isForeignKeyViolation(error: unknown): boolean {
  return errcode(error) === SQLITE_CONSTRAINT_FOREIGNKEY;
}

// The primary result code is in the low byte of an extended code.
export function isBusy(error: unknown): boolean {
  const primary = (errcode(error) ?? 0) & 0xff;
  return primary === SQLITE_BUSY || primary === SQLITE_LOCKED;
}

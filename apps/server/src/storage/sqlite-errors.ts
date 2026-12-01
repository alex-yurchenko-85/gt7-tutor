// Extended SQLite result codes: https://www.sqlite.org/rescode.html
const SQLITE_CONSTRAINT_FOREIGNKEY = 787;
const SQLITE_CONSTRAINT_UNIQUE = 2067;

function errcode(error: unknown): number | undefined {
  return typeof error === 'object' && error !== null ? (error as { errcode?: number }).errcode : undefined;
}

export function isUniqueViolation(error: unknown): boolean {
  return errcode(error) === SQLITE_CONSTRAINT_UNIQUE;
}

export function isForeignKeyViolation(error: unknown): boolean {
  return errcode(error) === SQLITE_CONSTRAINT_FOREIGNKEY;
}

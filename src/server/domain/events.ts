export const EVENT_TYPE_RE = /^[a-z0-9][a-z0-9._:-]{0,127}$/i;

export function isValidEventType(value: string): boolean {
  return EVENT_TYPE_RE.test(value);
}

export function normalizeEventTypes(input: unknown): string[] {
  if (!Array.isArray(input)) return ["*"];
  const items = input
    .filter((x): x is string => typeof x === "string")
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
  if (items.length === 0) return ["*"];
  return [...new Set(items)];
}

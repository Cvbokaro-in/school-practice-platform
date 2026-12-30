/** One JSON object per line, so `docker logs` can be searched and measured. Never pass tokens, emails or request bodies. */
export function log(level: "info" | "warn" | "error", msg: string, fields: Record<string, unknown> = {}): void {
  console[level === "info" ? "log" : level](JSON.stringify({ time: new Date().toISOString(), level, msg, ...fields }));
}

/** Make a safe download basename from a deck path, note field, or note-type name. */
export function safeFileBase(value: string): string {
  return value.replace(/[\\/:*?"<>|]+/g, "-").trim() || "export";
}

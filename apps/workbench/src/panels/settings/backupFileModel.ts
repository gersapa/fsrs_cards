const pad = (value: number): string => String(value).padStart(2, "0");

/**
 * The default name for a portable copy. Keeping the managed pattern means a
 * copy saved into the configured backup folder still appears in the list.
 */
export function defaultBackupFileName(now: Date): string {
  const stamp = [
    now.getFullYear(),
    pad(now.getMonth() + 1),
    pad(now.getDate()),
  ].join("");
  const time = [
    pad(now.getHours()),
    pad(now.getMinutes()),
    pad(now.getSeconds()),
  ].join("");
  return `library-${stamp}-${time}-manual.sqlite`;
}

/** Show a file's base name without assuming one path separator. */
export function baseName(path: string): string {
  const parts = path.split(/[\\/]/);
  return parts[parts.length - 1] || path;
}

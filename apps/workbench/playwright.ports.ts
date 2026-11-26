import { execFileSync } from "node:child_process";

/**
 * Allocate one free loopback TCP port from a Playwright config.
 *
 * Playwright loads its config synchronously, so this binds port 0 in a tiny
 * child Node process and reads the port back. The launcher may pre-allocate
 * ports and pass E2E_API_PORT / E2E_WEB_PORT; those win.
 */
export function allocatePortSync(): number {
  const script = [
    "const net=require('node:net');",
    "const server=net.createServer();",
    "server.once('error', (error) => {",
    "  console.error(String(error)); process.exit(1);",
    "});",
    "server.listen(0, '127.0.0.1', () => {",
    "  const address=server.address();",
    "  process.stdout.write(String(address.port));",
    "  server.close();",
    "});",
  ].join("");
  const output = execFileSync(process.execPath, ["-e", script], {
    encoding: "utf8",
    timeout: 10_000,
  });
  const port = Number(output.trim());
  if (!Number.isInteger(port) || port <= 0) {
    throw new Error(`could not allocate a loopback port (got ${output})`);
  }
  return port;
}

export function allocatePortWithEnv(variable: string): number {
  const configured = process.env[variable];
  if (configured) {
    const port = Number(configured);
    if (Number.isInteger(port) && port > 0) {
      return port;
    }
  }
  return allocatePortSync();
}

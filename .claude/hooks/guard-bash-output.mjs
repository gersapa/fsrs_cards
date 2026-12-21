#!/usr/bin/env node
// PreToolUse guard for Bash and PowerShell.
//
// Stops commands that would dump large output into the conversation before they
// run: denies them with a concrete, shell-appropriate rewrite (pipe through
// head/tail, use the Read or Grep tool, or add the command's own limit flags).
//
// Design notes:
// - Fails open: any parse error or unexpected shape exits 0 with no output.
// - Ignores quoted text and heredoc bodies so commit messages and -c snippets
//   do not trip the rules.
// - Allows anything already limited (pipe to head/tail/Select-Object -First,
//   head/tail -n, Get-Content -TotalCount, wc, redirect/Out-File).
// - Rules are deliberately narrow; the hard cap in .claude/settings.json
//   (bashOutputMaxChars) catches whatever slips through.
//
// Wired in .claude/settings.json (PreToolUse, matcher "Bash|PowerShell").

import { readFileSync } from "node:fs";

function allow() {
  process.exit(0);
}

function deny(reason) {
  process.stdout.write(
    JSON.stringify({
      hookSpecificOutput: {
        hookEventName: "PreToolUse",
        permissionDecision: "deny",
        permissionDecisionReason: reason,
      },
    })
  );
  process.exit(0);
}

let input;
try {
  input = JSON.parse(readFileSync(0, "utf8"));
} catch {
  allow();
}

const tool = input?.tool_name;
if (tool !== "Bash" && tool !== "PowerShell") allow();

const raw = typeof input?.tool_input?.command === "string" ? input.tool_input.command : "";
if (!raw.trim()) allow();

const pwsh = tool === "PowerShell";
const pipeFirst = pwsh ? "| Select-Object -First 80" : "| head -n 80";
const pipeLast = pwsh ? "| Select-Object -Last 80" : "| tail -n 80";
const exitCheck = pwsh ? '; "EXIT=$LASTEXITCODE"' : '; echo "EXIT=${PIPESTATUS[0]}"';

// Drop heredoc bodies and quoted strings before pattern matching.
const scan = raw
  .split(/<<-?\s*['"]?[A-Za-z_]/)[0]
  .replace(/'[^']*'/g, "''")
  .replace(/"[^"]*"/g, '""');

const segments = scan
  .split(/\s*(?:&&|\|\||;|\r?\n)\s*/)
  .map((s) => s.trim())
  .filter(Boolean);

function withoutStderr(seg) {
  return seg
    .replace(/\d?>&\d/g, " ")
    .replace(/\d?>\s*(?:\/dev\/null|NUL|\$null)/gi, " ");
}

function isRedirected(seg) {
  const s = withoutStderr(seg);
  return (
    />\s*[^&\s]/.test(s) ||
    /\|\s*(?:Out-File|Set-Content|Add-Content)\b/i.test(s)
  );
}

function isLimited(seg) {
  return (
    /\|\s*(?:head|tail|more|less|wc|Measure-Object)\b/i.test(seg) ||
    /\|\s*(?:Select-Object|select)\s+-(?:First|Last)\b/i.test(seg) ||
    /\b(?:head|tail)\s+-(?:n\s*)?\d+/i.test(seg) ||
    /-(?:TotalCount|Head|Tail|First|Last)\s+\d+/i.test(seg) ||
    /\|\s*(?:Out-File|Set-Content|Add-Content)\b/i.test(seg)
  );
}

const rules = [
  {
    test: (s) =>
      /(?:^|\s)(?:cat|Get-Content|gc)\s+[^<\s>]/i.test(s) ||
      (pwsh && /(?:^|\s)type\s+\S/i.test(s)),
    reason:
      "Reading whole files with cat/Get-Content floods context. Use the Read tool " +
      `with offset/limit, or pipe: ${pipeFirst} (or ${pipeLast} for logs).`,
  },
  {
    test: (s) => {
      if (!/\bgit\s+log\b/.test(s)) return false;
      if (/\s(?:-p|--patch)\b/.test(s)) return true;
      return !(/\s-\d+\b/.test(s) || /(?:^|\s)(?:-n|--max-count)\s*=?\s*\d+/.test(s));
    },
    reason:
      "git log without a count limit dumps history. Use `git log --oneline -5` " +
      `or pipe: ${pipeFirst}.`,
  },
  {
    test: (s) => {
      if (/\bgit\s+diff\b/.test(s)) {
        return !(
          /--(?:stat|name-only|name-status|numstat|shortstat|dirstat|check|summary|quiet|exit-code)\b/.test(s) ||
          /\s--\s+\S/.test(s)
        );
      }
      if (/\bgit\s+show\b/.test(s)) {
        return !(
          /--(?:stat|name-only|name-status|numstat|shortstat|summary|no-patch)\b/.test(s) ||
          /\s-(?:s|q)\b/.test(s)
        );
      }
      if (/\bgit\s+blame\b/.test(s)) return !/\s-L\s*\d+/.test(s);
      return false;
    },
    reason:
      "Bare git diff/show can be huge. Use `git diff --stat`, scope to a path " +
      `(\`git diff -- <path>\`), or pipe: ${pipeFirst}.`,
  },
  {
    test: (s) =>
      /^(?:rg|grep|git\s+grep|Select-String|sls)\b/i.test(s) &&
      !/(?:^|\s)(?:-l|--files-with-matches|-c|--count|-q|--quiet|-m\s*\d+|--max-count|-List|-Quiet)\b/i.test(
        s
      ),
    reason:
      "Unpiped search output can be large. Prefer the Grep tool, or add -l / -m 20 " +
      `/ pipe: ${pipeFirst}.`,
  },
  {
    test: (s) => {
      if (/\bpytest\b/.test(s)) {
        if (/(?:^|\s)(?:-v+|--verbose|--tb=long|--tb=auto)\b/.test(s)) return true;
        const quiet = /(?:^|\s)(?:-q+|--quiet|--collect-only|--co|--tb=no|--tb=line)\b/.test(s);
        const target =
          /(?:^|\s)(?:tests?\/|apps\/|[\w./\\-]+\.py\b|[\w./\\-]+::\w)/.test(s) ||
          /(?:^|\s)-k\s+\S/.test(s);
        return !quiet && !target;
      }
      if (
        /\bpnpm\s+(?:[^\s;|&]+\s+)*(?:run\s+)?\S*(?:test|build|typecheck|ci:|e2e|lint)/.test(s)
      ) {
        return true;
      }
      if (/\b(?:vitest|jest|playwright\s+test)\b/.test(s)) return true;
      return false;
    },
    reason:
      "Unpiped test/build output floods context. Re-run with quiet or piped output, " +
      `e.g. \`... 2>&1 ${pipeLast}${exitCheck}\` (keep the exit code visible).`,
  },
  {
    test: (s) => {
      if (/(?:^|\s)(?:ls|Get-ChildItem|gci|dir)\s/i.test(s)) {
        const recurse = pwsh
          ? /(?:^|\s)(?:-Recurse\b|-r\b|\/s\b)/i.test(s)
          : /(?:^|\s)(?:-[A-Za-z]*R[A-Za-z]*\b|--recursive\b|\/s\b)/.test(s);
        if (recurse) return true;
      }
      if (/^find\b/.test(s)) return true;
      if (/^tree\b/.test(s) && !/-L\s*\d+/.test(s)) return true;
      return false;
    },
    reason: `Recursive listings can be large. Add ${pipeFirst} or use \`rg --files ${pipeFirst}\`.`,
  },
  {
    test: (s) => /^git\s+ls-files\b/.test(s),
    reason: `Pipe the file list: \`git ls-files ${pipeFirst}\`.`,
  },
];

for (const seg of segments) {
  if (isRedirected(seg) || isLimited(seg)) continue;
  for (const rule of rules) {
    if (rule.test(seg)) deny(rule.reason);
  }
}

allow();

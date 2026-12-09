import { readFileSync, existsSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const LIMIT = Number(process.env.BATON_THRESHOLD_TOKENS) || 150000;

export function contextTokens(transcript) {
  let tokens = 0;
  for (const line of transcript.split("\n")) {
    if (!line.includes('"usage"')) continue;
    try {
      const u = JSON.parse(line).message?.usage;
      if (u) tokens = (u.input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0);
    } catch {}
  }
  return tokens;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { session_id, transcript_path } = JSON.parse(readFileSync(0, "utf8") || "{}");
  const marker = join(tmpdir(), `baton-${session_id}`);
  if (!transcript_path || existsSync(marker)) process.exit(0);
  const tokens = contextTokens(readFileSync(transcript_path, "utf8"));
  if (tokens < LIMIT) process.exit(0);
  writeFileSync(marker, "");
  console.log(JSON.stringify({
    systemMessage: `Context is at about ${Math.round(tokens / 1000)}k tokens. Run /baton:handoff to save the state before you /clear or /compact. (Shown once per session.)`,
  }));
}

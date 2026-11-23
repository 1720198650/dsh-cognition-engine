// 造一个接近真实规模的会话：500 条 message，总约 3 MB 文本
function makeMsgs(n: number, charsPer: number) {
  const out = [];
  for (let i = 0; i < n; i++) {
    out.push({ role: i % 2 ? "user" : "assistant", content: [{ type: "text", text: "x".repeat(charsPer) }] });
  }
  return out;
}
function estimateMessagesChars(messages: unknown): number {
  if (!Array.isArray(messages)) return 0;
  let total = 0;
  for (const m of messages) {
    if (m === null || typeof m !== "object") continue;
    const content = (m as { content?: unknown }).content;
    if (typeof content === "string") { total += content.length; continue; }
    if (!Array.isArray(content)) continue;
    for (const part of content) {
      if (typeof part === "string") { total += part.length; }
      else if (part !== null && typeof part === "object") {
        const text = (part as { text?: unknown }).text;
        if (typeof text === "string") total += text.length;
      }
    }
  }
  return total;
}

for (const [n, per] of [[200, 4000], [500, 6000], [1000, 8000]] as const) {
  const msgs = makeMsgs(n, per);
  const total = estimateMessagesChars(msgs);
  // 预热
  for (let i = 0; i < 50; i++) estimateMessagesChars(msgs);
  const t0 = performance.now();
  const N = 2000;
  for (let i = 0; i < N; i++) estimateMessagesChars(msgs);
  const ms = (performance.now() - t0) / N;
  console.log(`${n} 条消息 / ${(total/1e6).toFixed(1)} MB  →  单次 ${ms.toFixed(3)} ms`);
}

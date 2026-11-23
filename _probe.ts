import { detectCorrection } from "./src/correction.ts";
const msgs = [
  "Background subagent l4-deep finished and will do no further work",
  "Background subagent audit-evidence finished and will do no",
  "Agent z1119c sent a message: 【z1119c 复核】珠江变 6587–6599",
  "不对，你只跑单元测试就说能发了，我上次说过必须跑真实入口",
];
for (const m of msgs) {
  const r = detectCorrection(m);
  console.log(`corrected=${r.corrected} matched="${r.matched}" | ${m.slice(0, 50)}`);
}

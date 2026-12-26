#!/usr/bin/env bun
/** CLI：检测当前出口 IP 干不干净。用法：bun src/cli.ts [--json] */
import { checkCleanIp, formatReport } from "./check.ts";

const json = process.argv.includes("--json");

try {
  const report = await checkCleanIp();
  console.log(json ? JSON.stringify(report, null, 2) : formatReport(report));
  // 评分 <45 退出码 2，方便脚本判断要不要换 IP
  process.exit(report.score < 45 ? 2 : 0);
} catch (e) {
  console.error(`检测失败：${e instanceof Error ? e.message : String(e)}`);
  process.exit(1);
}

import { test, expect } from "bun:test";
import { scoreReport, formatReport } from "../src/check.ts";

test("住宅 IP 全通过 = 100 分干净", () => {
  const r = scoreReport(
    { ip: "1.2.3.4", hosting: false, proxy: false },
    [{ list: "zen.spamhaus.org", listed: false }],
    [{ name: "GitHub", url: "https://github.com/", status: 200, blocked: false, reason: "正常访问" }],
  );
  expect(r.score).toBe(100);
  expect(r.grade).toBe("干净");
});

test("机房 IP + 被 DataDome 拦 = 不干净", () => {
  const r = scoreReport(
    { ip: "5.6.7.8", hosting: true, proxy: true },
    [{ list: "zen.spamhaus.org", listed: true }],
    [{ name: "GitHub", url: "https://github.com/", status: 403, blocked: true, reason: "DataDome 拦截页" }],
  );
  expect(r.score).toBe(20);
  expect(r.grade).toBe("很脏");
  expect(formatReport(r)).toContain("换浏览器环境");
});

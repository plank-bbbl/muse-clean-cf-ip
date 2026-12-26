/**
 * IP 干净度检测核心逻辑。
 * 查出口 IP、归属（ASN / 机房或住宅）、常见 DNS 黑名单，
 * 并探测几个带 Cloudflare / DataDome 防护的站点是否拦截当前 IP，
 * 最后给出 0-100 干净度评分。
 */
import { promises as dns } from "node:dns";

export interface IpInfo {
  ip: string;
  country?: string;
  region?: string;
  city?: string;
  isp?: string;
  org?: string;
  asn?: string;
  /** ip-api 判定：机房 IP */
  hosting?: boolean;
  /** ip-api 判定：代理 / VPN 出口 */
  proxy?: boolean;
  /** ip-api 判定：移动网络 */
  mobile?: boolean;
}

export interface BlacklistResult {
  list: string;
  listed: boolean | null; // null = 查询失败，无法判定
}

export interface ProbeResult {
  name: string;
  url: string;
  status: number | null;
  blocked: boolean;
  reason: string;
}

export interface CleanReport {
  info: IpInfo;
  blacklists: BlacklistResult[];
  probes: ProbeResult[];
  score: number;
  grade: string;
  deductions: string[];
  advice: string[];
}

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36";

async function fetchText(url: string, timeoutMs = 10000): Promise<string> {
  const res = await fetch(url, {
    headers: { "user-agent": UA },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(`${url} -> HTTP ${res.status}`);
  return (await res.text()).trim();
}

/** 查当前出口 IP，多个服务互为备份。 */
export async function getExitIp(): Promise<string> {
  const services = [
    "https://api.ipify.org",
    "https://icanhazip.com",
    "https://ifconfig.me/ip",
  ];
  let lastErr: unknown;
  for (const s of services) {
    try {
      const ip = await fetchText(s);
      if (/^\d+\.\d+\.\d+\.\d+$/.test(ip) || ip.includes(":")) return ip;
    } catch (e) {
      lastErr = e;
    }
  }
  throw new Error(`查不到出口 IP：${String(lastErr)}`);
}

/** 查 IP 归属：国家、ISP、ASN、机房/代理/移动判定。 */
export async function getIpInfo(ip: string): Promise<IpInfo> {
  try {
    const raw = await fetchText(
      `http://ip-api.com/json/${ip}?fields=status,country,regionName,city,isp,org,as,proxy,hosting,mobile`,
    );
    const j = JSON.parse(raw);
    if (j.status === "success") {
      return {
        ip,
        country: j.country,
        region: j.regionName,
        city: j.city,
        isp: j.isp,
        org: j.org,
        asn: j.as,
        hosting: j.hosting,
        proxy: j.proxy,
        mobile: j.mobile,
      };
    }
  } catch {
    /* 归属查询失败不致命，继续其它检测 */
  }
  return { ip };
}

const DNSBLS = [
  "zen.spamhaus.org",
  "bl.spamcop.net",
  "dnsbl.sorbs.net",
  "b.barracudacentral.org",
];

/** DNS 黑名单检测（仅 IPv4）。 */
export async function checkBlacklists(ip: string): Promise<BlacklistResult[]> {
  if (!/^\d+\.\d+\.\d+\.\d+$/.test(ip)) {
    return DNSBLS.map((list) => ({ list, listed: null }));
  }
  const reversed = ip.split(".").reverse().join(".");
  return Promise.all(
    DNSBLS.map(async (list) => {
      try {
        const answers = await dns.resolve4(`${reversed}.${list}`);
        // DNSBL 约定：命中返回 127.0.0.x。返回其它网段多半是本地 DNS
        // 劫持/fake-IP（如 Clash 的 198.18.x.x）或查询被拒，无法判定。
        if (answers.some((a) => a.startsWith("127."))) {
          return { list, listed: true };
        }
        return { list, listed: null };
      } catch (e: any) {
        // ENOTFOUND / ENODATA = 不在名单里；其它错误 = 查不了
        if (e?.code === "ENOTFOUND" || e?.code === "ENODATA") {
          return { list, listed: false };
        }
        return { list, listed: null };
      }
    }),
  );
}

const PROBE_SITES = [
  { name: "GitHub", url: "https://github.com/" },
  { name: "Cloudflare", url: "https://www.cloudflare.com/" },
  { name: "Discord", url: "https://discord.com/" },
];

const BLOCK_MARKERS: Array<[RegExp, string]> = [
  [/datadome/i, "DataDome 拦截页"],
  [/just a moment/i, "Cloudflare 挑战页（Just a moment）"],
  [/attention required/i, "Cloudflare 拦截页（Attention Required）"],
  [/verify you are human/i, "人机验证页"],
  [/access (is )?temporarily restricted/i, "访问暂时受限"],
  [/访问暂时受限/, "访问暂时受限"],
];

/** 探测带风控防护的站点是否拦截当前 IP。只发普通 GET，不做任何绕过。 */
export async function probeSites(): Promise<ProbeResult[]> {
  const results: ProbeResult[] = [];
  for (const site of PROBE_SITES) {
    try {
      const res = await fetch(site.url, {
        headers: { "user-agent": UA, accept: "text/html" },
        redirect: "follow",
        signal: AbortSignal.timeout(15000),
      });
      const body = (await res.text()).slice(0, 20000);
      const mitigated = res.headers.get("cf-mitigated");
      let blocked = false;
      let reason = "正常访问";
      if (mitigated === "challenge") {
        blocked = true;
        reason = "Cloudflare 挑战（cf-mitigated: challenge）";
      } else if (res.status === 403 || res.status === 429 || res.status === 503) {
        const hit = BLOCK_MARKERS.find(([re]) => re.test(body));
        blocked = true;
        reason = hit ? hit[1] : `HTTP ${res.status}，疑似风控拦截`;
      } else {
        const hit = BLOCK_MARKERS.find(([re]) => re.test(body));
        if (hit) {
          blocked = true;
          reason = hit[1];
        }
      }
      results.push({ name: site.name, url: site.url, status: res.status, blocked, reason });
    } catch (e: any) {
      results.push({
        name: site.name,
        url: site.url,
        status: null,
        blocked: false,
        reason: `请求失败（${e?.cause?.code ?? e?.name ?? "网络错误"}），无法判定`,
      });
    }
  }
  return results;
}

export function scoreReport(
  info: IpInfo,
  blacklists: BlacklistResult[],
  probes: ProbeResult[],
): CleanReport {
  let score = 100;
  const deductions: string[] = [];
  const advice: string[] = [];

  if (info.hosting) {
    score -= 25;
    deductions.push("-25 机房 IP（云服务器出口，风控重点关照对象）");
  }
  if (info.proxy) {
    score -= 20;
    deductions.push("-20 被标记为代理 / VPN 出口");
  }
  if (info.mobile) {
    deductions.push("移动网络 IP，通常较干净（不扣分）");
  }

  for (const b of blacklists) {
    if (b.listed === true) {
      score -= 15;
      deductions.push(`-15 在黑名单 ${b.list} 中`);
    }
  }

  for (const p of probes) {
    if (p.blocked) {
      score -= 20;
      deductions.push(`-20 被 ${p.name} 拦截（${p.reason}）`);
    }
  }

  score = Math.max(0, Math.min(100, score));
  const grade =
    score >= 85 ? "干净" : score >= 65 ? "基本可用" : score >= 45 ? "不干净" : "很脏";

  if (score >= 85) {
    advice.push("这个 IP 挺干净，注册、登录类任务可以直接上。");
  } else if (score >= 65) {
    advice.push("日常浏览没问题；注册账号等敏感操作可能触发人机验证，提前做好接管准备。");
  } else {
    advice.push("这个 IP 不干净：换浏览器环境 / 换出口 IP 后再重试，不要在同一 IP 上反复刷。");
    advice.push("注册类任务先跑一遍本工具，评分 ≥65 再开始，省得填一半被拦。");
  }
  if (info.hosting || info.proxy) {
    advice.push("机房/代理 IP 是共享出口，你的前任可能已经把信誉刷爆了，换一个出口往往就好了。");
  }

  return { info, blacklists, probes, score, grade, deductions, advice };
}

export async function checkCleanIp(): Promise<CleanReport> {
  const ip = await getExitIp();
  const [info, blacklists, probes] = await Promise.all([
    getIpInfo(ip),
    checkBlacklists(ip),
    probeSites(),
  ]);
  return scoreReport(info, blacklists, probes);
}

export function formatReport(r: CleanReport): string {
  const lines: string[] = [];
  const i = r.info;
  lines.push("=== Muse 出口 IP 干净度报告 ===");
  lines.push(`出口 IP：${i.ip}`);
  const place = [i.country, i.region, i.city].filter(Boolean).join(" / ");
  if (place) lines.push(`归属地：${place}`);
  if (i.isp || i.org) lines.push(`运营商：${i.isp ?? i.org}`);
  if (i.asn) lines.push(`ASN：${i.asn}`);
  const kind = i.hosting
    ? "机房 IP"
    : i.proxy
      ? "代理 / VPN 出口"
      : i.mobile
        ? "移动网络"
        : "住宅 / 未知";
  lines.push(`IP 类型：${kind}`);
  lines.push("");
  lines.push("黑名单检测：");
  for (const b of r.blacklists) {
    lines.push(
      `  ${b.list}：${b.listed === true ? "⚠️ 在名单中" : b.listed === false ? "✅ 不在" : "❓ 查不了"}`,
    );
  }
  lines.push("");
  lines.push("风控站点探测：");
  for (const p of r.probes) {
    lines.push(
      `  ${p.name}：${p.blocked ? "🚫 被拦" : "✅ 通过"}（HTTP ${p.status ?? "-"}，${p.reason}）`,
    );
  }
  lines.push("");
  lines.push(`干净度评分：${r.score}/100（${r.grade}）`);
  if (r.deductions.length) {
    lines.push("扣分项：");
    for (const d of r.deductions) lines.push(`  ${d}`);
  }
  lines.push("");
  lines.push("建议：");
  for (const a of r.advice) lines.push(`  - ${a}`);
  return lines.join("\n");
}

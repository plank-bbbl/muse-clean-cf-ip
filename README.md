<div align="center">

# 🧼 让你的 Muse 换掉不干净的 CF IP

**出口 IP 干净度检测 + 遇到 Cloudflare / DataDome 拦截时的处理指令**

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
[![GitHub stars](https://img.shields.io/github/stars/plank-bbbl/muse-clean-cf-ip?style=social)](https://github.com/plank-bbbl/muse-clean-cf-ip)
[![Last commit](https://img.shields.io/github/last-commit/plank-bbbl/muse-clean-cf-ip)](https://github.com/plank-bbbl/muse-clean-cf-ip/commits/main)

</div>

> [!NOTE]
> 社区工具，非官方项目，与 Meta / Cloudflare / DataDome 无关。

## ✨ 这是什么

Muse 的云浏览器走**共享出口 IP**。同一个 IP 被很多人用过，信誉很容易被刷爆，
于是 Cloudflare / DataDome 等风控直接把你的 Muse 当机器人拦下来：

- Cloudflare「Just a moment…」挑战页、HTTP 403/429
- DataDome「访问暂时受限」，提示 IP 与机器人相同，**连验证控件都没有**
- 注册账号填到一半被拦、验证码白发

真实案例：给 Muse 注册 GitHub 账号时，云浏览器出口 IP 被 DataDome 硬拦截；
换一个浏览器环境（等于换出口 IP）后，注册表单立刻正常打开。

本仓库两件东西：

1. **检测工具** — 一条命令查当前出口 IP 干不干净，给评分和中文报告。
2. **[MUSE.md](MUSE.md) 通用指令** — 复制给任何 Muse，它被风控拦时
   知道先换浏览器环境、不要原地反复刷、实在不行请用户接管。

## 🚀 快速开始

```bash
git clone https://github.com/plank-bbbl/muse-clean-cf-ip.git
cd muse-clean-cf-ip
bun src/cli.ts          # 检测当前出口 IP
bun src/cli.ts --json   # JSON 输出，方便脚本判断
```

输出示例：

```
=== Muse 出口 IP 干净度报告 ===
出口 IP：203.0.113.7
归属地：United States / California / San Francisco
运营商：Example Cloud Inc.
ASN：AS64500 Example Cloud
IP 类型：机房 IP

黑名单检测：
  zen.spamhaus.org：✅ 不在
  bl.spamcop.net：✅ 不在
  ...

风控站点探测：
  GitHub：🚫 被拦（HTTP 403，DataDome 拦截页）
  Cloudflare：✅ 通过（HTTP 200，正常访问）
  Discord：✅ 通过（HTTP 200，正常访问）

干净度评分：55/100（不干净）
扣分项：
  -25 机房 IP（云服务器出口，风控重点关照对象）
  -20 被 GitHub 拦截（DataDome 拦截页）

建议：
  - 这个 IP 不干净：换浏览器环境 / 换出口 IP 后再重试，不要在同一 IP 上反复刷。
```

评分 <45 时退出码为 `2`，可以写进脚本自动判断要不要换 IP。

## 🔍 检测项

| 检测 | 方法 | 扣分 |
|---|---|---|
| 出口 IP | ipify / icanhazip / ifconfig.me 互备 | — |
| IP 归属 | ip-api.com：国家、ISP、ASN | — |
| 机房 IP | ip-api `hosting` 判定 | -25 |
| 代理 / VPN 出口 | ip-api `proxy` 判定 | -20 |
| DNS 黑名单 | Spamhaus / SpamCop / SORBS / Barracuda | 每个 -15 |
| 风控站点探测 | GitHub / Cloudflare / Discord 普通 GET，识别挑战页与拦截页 | 每个 -20 |

评分分档：≥85 干净 · ≥65 基本可用 · ≥45 不干净 · <45 很脏。

## 🔄 怎么换 IP

- **Muse 用户**：让 Muse 换一个浏览器环境重试，等于换出口 IP；
  还被拦就接管浏览器手动过验证。把 [MUSE.md](MUSE.md) 给你的 Muse，
  它会自动按这个顺序处理。
- **自己跑脚本**：换代理出口、换 VPN 节点、或换网络后重跑检测，
  评分 ≥65 再开始注册等敏感操作。

## ⚠️ 注意事项

- 本工具只发普通请求做检测，**不绕过**任何站点的风控或人机验证。
- 不要用它去规避站点明确禁止自动化的规则；被拦就换 IP 或请真人接管，
  尊重站点 ToS。
- 探测请求频率很低（每个站点一次），不要改成高频刷，刷只会让 IP 更脏。
- 评分是启发式的：机房 IP 不等于一定被拦，住宅 IP 也不保证干净，
  以实际访问结果为准。

## 🗂️ 项目结构

```
muse-clean-cf-ip/
├── src/
│   ├── check.ts   # 检测核心：出口 IP / 归属 / 黑名单 / 站点探测 / 评分
│   ├── cli.ts     # 命令行入口
│   └── index.ts   # 库导出
├── test/          # 评分逻辑测试
├── MUSE.md      # 给 Muse 的通用指令
└── README.md
```

也可以当库用：

```ts
import { checkCleanIp, formatReport } from "muse-clean-cf-ip";

const report = await checkCleanIp();
console.log(formatReport(report));
if (report.score < 65) console.log("换个 IP 再上");
```

## 🇯🇵 自建日本 IP 隧道

免费的纯日本 IP 很少，共享出口又容易被风控。自己有一台日本服务器
（腾讯云东京、Vultr、Linode 都行）的话，SSH 动态转发就能把它变成
一个独享的日本 SOCKS5 出口，不用装任何代理软件：

```bash
# 本地起隧道：127.0.0.1:1080 是 SOCKS5 入口（仅本机监听，不要对外开放）
ssh -N -D 127.0.0.1:1080 -i ~/.ssh/id_ed25519 -o IdentitiesOnly=yes \
    -o ServerAliveInterval=60 -o ServerAliveCountMax=10 \
    root@<你的日本服务器IP>
```

断线自动重连就套个 supervisor 循环（`while true; do ssh ...; sleep 5; done`），
pid 和日志自己管。验证出口：

```bash
curl --socks5-hostname 127.0.0.1:1080 https://api.ipify.org
# 返回的应该是你日本服务器的 IP
```

Muse 的工具走这个出口：

```bash
# 单条命令
curl --socks5-hostname 127.0.0.1:1080 https://example.com

# 整段会话（注意：先清掉已有的 http_proxy/https_proxy 环境变量，
# 否则部分工具会优先走旧代理，SOCKS5 形同虚设）
unset http_proxy https_proxy HTTP_PROXY HTTPS_PROXY
export ALL_PROXY=socks5h://127.0.0.1:1080
```

注意：

- 这是**你自己的服务器、自己用**，不要做成公开开放代理，
  也不要把服务器 IP、密码写进公开仓库。
- 机房 IP 不保证干净（GitHub 注册页照样可能 403），
  先用本工具测一遍评分再决定用在哪。
- 隧道只改变工具的出口；云浏览器是独立环境，接不了这个 SOCKS5，
  浏览器被拦还是换浏览器环境那套。

## 🤝 参与贡献

- [ ] 更多风控站点探测（欢迎提 PR，注明拦截页特征）
- [ ] IPv6 黑名单检测
- [ ] 评分权重可配置

## 📄 协议

[MIT](LICENSE) © 2026 鈴木

---

<div align="center">IP 不干净不是你的错，换一个就好 ⭐</div>

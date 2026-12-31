# Honeypot Defense Cockpit

[English](README.md) | [日本語](README.ja.md) | [简体中文](README.zh-CN.md)

一个只记录攻击者请求的 HTTP 蜜罐（`collector`），以及在自己的电脑上用 3D 地球仪和图表查看其日志的仪表盘（`dashboard`）。

> **已在本机上验证运行。** 用于部署到 VPS 的配置和操作手册（`infra/`）也已提供，但尚未在真实的 VPS 上试用。

<!-- readme-demo:demo:start -->

![仪表盘在 3D 地球仪上回放模拟攻击的画面](docs/images/demo.gif)

<!-- readme-demo:demo:end -->

## 主要功能

- **只做记录的蜜罐**：对 `/wp-login.php`、`/admin`、`/phpmyadmin`、`/.env` 等路径返回伪造的登录页面和伪造的配置文件。收到的内容只作为文本记录，绝不会作为命令或 SQL 执行。登录始终失败。
- **攻击自动分类**：按固定规则分为六类：扫描、登录尝试、疑似 SQL 注入、疑似路径遍历、疑似代码注入、其他。不使用 AI。
- **3D 地球仪**：用六边形柱体绘制夜晚的地球。请求越多的国家，柱体越高，金色也越亮。光点会以对应攻击类型的颜色，从来源国家飞向由护盾包围的自己的服务器。
- **记录回放**：将最近 100 条记录逐条循环播放，地球仪和图表会同时亮起。这并不是正在发生的攻击的实况。动画可以随时停止。
- **图表和列表**：在中央用大号数字显示总数，并排列各时段的柱状图、各攻击类型的占比，以及国家与被攻击路径的排名。此外还有最新 100 条记录的详情，每 5 秒更新一次。
- **模拟日志**：没有 VPS 也可以用虚构的日志试用界面。
- **用于 VPS 的配置**：提供阻断对外通信的防火墙、权限最小化的容器和日志轮转。未通过安全检查就无法公开。
- **不对外通信的仪表盘**：只在自己的电脑（`127.0.0.1`）上运行，不与其他服务器通信。记录下来的密码在选择显示之前一直隐藏。

## 运行环境

- Python 3.12 或更高版本（只使用标准库）
- Node.js 22.18 或更高版本
- 支持 WebGL 2 的浏览器（不支持时，可以用表格代替地球仪查看）

已在 Windows 11 上验证。请在 PowerShell 中，从仓库文件夹执行命令。在其他系统上，请将 `npm.cmd` 换成 `npm`，将 `py` 换成 `python3`。

## 安装与启动

### 1. 用模拟日志试用界面

```powershell
npm.cmd --prefix dashboard ci
py tools/generate_mock_logs.py
npm.cmd --prefix dashboard start
```

在浏览器中打开 `http://127.0.0.1:5173`。向他人展示时，按 `F11` 切换到全屏会更清楚。要停止，请在终端中按 `Ctrl+C`。仪表盘的界面为日语。

### 2. 在自己的电脑上试用蜜罐

保持仪表盘运行，在另一个终端中启动蜜罐。它只在 `127.0.0.1:8080` 上监听。

```powershell
cd collector
py -m honeypot --log-dir ../dashboard/data/live
```

再打开一个终端，发送示例请求。发送目标固定为自己的电脑。

```powershell
py tools/local_probe.py
```

将「データ」（数据）切换为「実ログ」（真实日志），即可看到发送的内容。试用结束后，删除 `dashboard/data/live`，以免与之后的真实日志混在一起。

### 3. 获取国家判定数据（仅查看真实日志时需要）

```powershell
npm.cmd --prefix dashboard run geoip
```

此命令会下载免费的 DB-IP Lite 数据库（约 8 MB）。下载后请重新启动仪表盘。数据每月更新，需要新版本时再次执行即可。

### 4. 部署到 VPS，记录真实的攻击

请按照 [infra/RUNBOOK.md](infra/RUNBOOK.md)（日语）的步骤进行。需要可使用 Ubuntu 长期支持版的虚拟机型 VPS。部署后，用以下命令获取日志（请将地址换成自己的服务器）。

```powershell
py tools/fetch_logs.py 203.0.113.5
```

## 配置项

以下各项均可省略。

### 仪表盘

将 `dashboard/.env.example` 复制为 `dashboard/.env`，修改后重新启动仪表盘。

| 环境变量 | 默认值 | 说明 |
|---|---|---|
| `COCKPIT_HOME_LABEL` | `東京` | 线条汇聚的地点（服务器）的名称 |
| `COCKPIT_HOME_LAT` | `35.68` | 该地点的纬度 |
| `COCKPIT_HOME_LNG` | `139.76` | 该地点的经度 |
| `COCKPIT_LIVE_LOG_DIR` | `data/live` | 存放真实日志的文件夹（相对于 `dashboard/` 的路径） |

### 蜜罐

| 参数 | 环境变量 | 默认值 | 说明 |
|---|---|---|---|
| `--host` | `HONEYPOT_HOST` | `127.0.0.1` | 监听地址 |
| `--port` | `HONEYPOT_PORT` | `8080` | 端口号 |
| `--log-dir` | `HONEYPOT_LOG_DIR` | `logs` | 写入日志的文件夹 |
| `--sensor` | `HONEYPOT_SENSOR` | `local` | 写入日志的服务器名称 |

## 注意事项与限制

- **公开之前，请阅读 [SECURITY.md](SECURITY.md)（日语），并完成所有检查项。** 如果配置有误，服务器可能会被用作攻击他人的跳板。
- 日志中原样包含来源 IP 地址，以及对方提交的 ID 和密码。请不要提交到 Git，也不要公开（已在 `.gitignore` 中排除）。
- 向他人展示界面时，请只展示最初可见的部分。其下方的「記録の詳細」（记录详情）会显示来源 IP 地址和对方提交的 ID。最初可见的部分也会原样显示攻击者发送的路径文字。
- 请不要在其他服务上尝试记录到的 ID 和密码。
- 界面上显示的国家是根据来源 IP 地址判定的，不一定是攻击者所在的地方。
- 模拟日志和本机试用时显示的国家是临时分配的。
- 只接收 HTTP。HTTPS、SSH 等不在范围内。
- 国家判定数据来自 [DB-IP](https://db-ip.com)（CC BY 4.0），地图来自 Natural Earth（公有领域），字体为 Chakra Petch（SIL Open Font License 1.1）。

详细规格见 [docs/SPEC.md](docs/SPEC.md)，设计理由和不会实现的功能见 [docs/DECISIONS.md](docs/DECISIONS.md)（均为日语）。

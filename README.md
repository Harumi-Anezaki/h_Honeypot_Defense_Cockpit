# Honeypot Defense Cockpit

[English](README.md) | [日本語](README.ja.md) | [简体中文](README.zh-CN.md)

An HTTP honeypot that only records what attackers send (`collector`), and a dashboard that shows its log on your own computer as a 3D globe and charts (`dashboard`).

> **It has been tested on a local computer.** Settings and a runbook for a VPS (`infra/`) are included, but they have not been tried on a real VPS yet.

<!-- readme-demo:demo:start -->

![The dashboard replaying simulated attacks on a 3D globe](docs/images/demo.gif)

<!-- readme-demo:demo:end -->

## Features

- **A honeypot that only records**: It answers `/wp-login.php`, `/admin`, `/phpmyadmin`, `/.env` and similar paths with fake login pages and fake settings files. Whatever it receives is stored as text and never run as a command or SQL. Logins always fail.
- **Automatic classification**: Fixed rules sort requests into six groups: scan, login attempt, SQL injection style, path traversal style, code injection style, and other. No AI is used.
- **3D globe**: Earth at night, built from hexagonal columns. Countries with more requests stand taller and glow in a brighter gold. Lights fly from the source country to your server, which sits under a shield, in the color of the attack type.
- **Replay of records**: The latest 100 records are played one by one, over and over, and light up the globe and the charts together. This is not a live view of attacks happening right now. You can stop the motion at any time.
- **Charts and lists**: The total stands in large digits in the middle, surrounded by a bar chart of requests by hour, the shares of the attack types, and rankings of countries and targeted paths. There are also the details of the latest 100 records, and everything is updated every five seconds.
- **Simulated logs**: You can try the dashboard with made-up logs, without a VPS.
- **Settings for a VPS**: A firewall that blocks outbound traffic, a container with minimal rights and log rotation. The honeypot cannot be made public until a safety check passes.
- **A dashboard that stays on your computer**: It runs only on `127.0.0.1` and contacts no other server. Recorded passwords stay hidden until you choose to show them.

## Requirements

- Python 3.12 or later (only the standard library is used)
- Node.js 22.18 or later
- A browser with WebGL 2 (without it, a table is available instead of the globe)

It has been tested on Windows 11. Run the commands in PowerShell from the repository folder. On other systems, use `npm` instead of `npm.cmd` and `python3` instead of `py`.

## Setup and Usage

### 1. Try the dashboard with simulated logs

```powershell
npm.cmd --prefix dashboard ci
py tools/generate_mock_logs.py
npm.cmd --prefix dashboard start
```

Open `http://127.0.0.1:5173` in your browser. When you show it to others, press `F11` for full screen. To stop, press `Ctrl+C` in the terminal. The dashboard itself is in Japanese.

### 2. Try the honeypot on your own computer

Leave the dashboard running and start the honeypot in another terminal. It listens only on `127.0.0.1:8080`.

```powershell
cd collector
py -m honeypot --log-dir ../dashboard/data/live
```

From a third terminal, send sample requests. The destination is fixed to your own computer.

```powershell
py tools/local_probe.py
```

Switch 「データ」 (data) to 「実ログ」 (real logs) to see what was sent. When you are done, delete `dashboard/data/live` so that these records do not mix with real logs later.

### 3. Get the country data (only needed for real logs)

```powershell
npm.cmd --prefix dashboard run geoip
```

This downloads the free DB-IP Lite database (about 8 MB). Restart the dashboard afterwards. The data is updated monthly, so run the command again whenever you want a newer version.

### 4. Put it on a VPS and record real attacks

Follow [infra/RUNBOOK.md](infra/RUNBOOK.md) (Japanese). You need a virtual-machine VPS that offers an Ubuntu LTS release. Afterwards, copy the logs with this command (replace the address with your server's).

```powershell
py tools/fetch_logs.py 203.0.113.5
```

## Configuration

Everything here is optional.

### Dashboard

Copy `dashboard/.env.example` to `dashboard/.env`, edit it and restart the dashboard.

| Variable | Default | Meaning |
|---|---|---|
| `COCKPIT_HOME_LABEL` | `東京` | Name of the place where the lines end (your server) |
| `COCKPIT_HOME_LAT` | `35.68` | Its latitude |
| `COCKPIT_HOME_LNG` | `139.76` | Its longitude |
| `COCKPIT_LIVE_LOG_DIR` | `data/live` | Folder with the real logs (relative to `dashboard/`) |

### Honeypot

| Option | Variable | Default | Meaning |
|---|---|---|---|
| `--host` | `HONEYPOT_HOST` | `127.0.0.1` | Address to listen on |
| `--port` | `HONEYPOT_PORT` | `8080` | Port number |
| `--log-dir` | `HONEYPOT_LOG_DIR` | `logs` | Folder for the log |
| `--sensor` | `HONEYPOT_SENSOR` | `local` | Server name written to the log |

## Notes and Limitations

- **Before exposing it, read [SECURITY.md](SECURITY.md) (Japanese) and complete every check.** With wrong settings, the server could be used to attack others.
- The log contains source IP addresses and the submitted IDs and passwords as they were sent. Do not commit or publish it (`.gitignore` already excludes it).
- When you show the screen to others, show only the part that is visible at first. The section below it, 「記録の詳細」 (record details), contains source IP addresses and submitted IDs. The paths sent by attackers appear as they are, even in the first part.
- Never try the recorded IDs and passwords on other services.
- The countries shown are derived from the source IP addresses. They do not tell you where an attacker is.
- The countries shown for simulated logs and local tests are made-up assignments.
- Only HTTP is received. HTTPS, SSH and other protocols are out of scope.
- Country data comes from [DB-IP](https://db-ip.com) (CC BY 4.0), the map from Natural Earth (public domain) and the typeface is Chakra Petch (SIL Open Font License 1.1).

See [docs/SPEC.md](docs/SPEC.md) for the full specification, and [docs/DECISIONS.md](docs/DECISIONS.md) for design reasons and what will not be built (both in Japanese).

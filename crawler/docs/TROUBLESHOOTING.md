Call-a-Crawl by Webline Cloud · Created by Navneet Kumar (https://whoisnavneet.com)

# Troubleshooting
| Symptom | Diagnosis / fix |
|---|---|
| Node not found | Run bundled executable directly; check architecture and extraction. |
| Linux permission denied | chmod +x bin/node; check noexec mount. |
| Exec format error | x64 binary on incompatible architecture; install supported system Node and npm ci. |
| EADDRINUSE | Windows: netstat -ano \| findstr :3001; Linux: ss -ltnp; use another port or stop conflicting service. |
| SQLite cannot open | Check parent directory exists and service account can write; verify WEBCRAWLER_DB. |
| SQLite busy | Stop other instances using same database; do not delete WAL files. |
| Browser executable missing | Install Playwright Chromium as runtime user; see INSTALL. |
| Browser missing libraries | Install Playwright OS dependencies. |
| 403 Forbidden host | Add exact hostname to ALLOWED_HOSTS and restart; do not enable allow-all. |
| 403 Cross-origin | Preserve original Host header and use same-origin UI/API. |
| Tunnel 502 | Check local health endpoint and connector on same host. |
| Crawl fails | Check DNS, TLS, target robots policy, target response and outbound firewall. Do not disable TLS verification. |
| Service exits | systemctl status call-a-crawl; journalctl -u call-a-crawl -n 100 --no-pager. |
| Download unavailable | Publish release ZIP and set website release URL. |

Health: `curl -i http://127.0.0.1:3001/api/health` or PowerShell `Invoke-RestMethod http://127.0.0.1:3001/api/health`. Expected ok:true, version:0.9.2. For bugs include OS, Node version, sanitized logs, reproduction and expected behavior. Never include cookies, tokens or database dumps.

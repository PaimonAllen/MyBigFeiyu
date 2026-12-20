# scripts · 根目录包装脚本（Windows PowerShell）

这些脚本只是把三方库 `third_party/dafeiyu-astrbot/deploy-kit/` 的能力包到本仓库根目录来用，
真正的逻辑都在三方库里，升级上游后自动跟随。

| 脚本 | 作用 |
|---|---|
| `prepare.ps1` | 一键准备：首次生成 `.env`，预置三方库 venv + 依赖（含 Windows 需要的 `tzdata`），再调用上游 `bootstrap.ps1`（payload 组装 + 离线回归测试 + 体检）。支持 `-WithBili`、`-Offline`、`-IndexUrl`（默认清华镜像，`-IndexUrl ""` 用上游默认 PyPI） |
| `preflight.ps1` | 部署前/后体检，包装上游 `preflight.py`，默认读取根目录 `.env` 并使用上游 venv 里的 Python。支持 `-Stage post`、`-WithBili`、`-Json`、`-EnvFile` |
| `install-payload.ps1` | 把 `third_party\dafeiyu-astrbot\payload\plugins\*` 复制进 AstrBot 数据目录（不删除已有 `config.json`） |

```powershell
powershell -ExecutionPolicy Bypass -File scripts\prepare.ps1
powershell -ExecutionPolicy Bypass -File scripts\preflight.ps1
powershell -ExecutionPolicy Bypass -File scripts\install-payload.ps1 -AstrBotData "<AstrBot数据目录>"
powershell -ExecutionPolicy Bypass -File scripts\preflight.ps1 -Stage post
```

完整步骤见 [../docs/启动清单.md](../docs/启动清单.md)。

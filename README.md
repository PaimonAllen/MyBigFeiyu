# MyBigFeiyu · 我们自己的 QQ 机器人 🐋

本仓库是 **MyBigFeiyu** —— 我们自己的 QQ AI 机器人工作区。

核心能力完整来自开源项目 **[whyever77/dafeiyu-astrbot](https://github.com/whyever77/dafeiyu-astrbot)**（🐋 大肥鱼 · AstrBot QQ 机器人全家桶，MIT 许可）。
我们以「完整三方库快照（fork）」的方式把它引入在 [`third_party/dafeiyu-astrbot/`](third_party/dafeiyu-astrbot/)：
**上游代码原样保留、未做修改**，我们自己的配置、脚本与后续自定义都放在仓库顶层，方便隔离与同步更新。

> 🙏 **特别感谢上游作者 whyever77 与所有贡献者**，把整套大肥鱼实践（AstrBot 插件、完整人格、部署套件、踩坑实录）完整开源。
> 完整引用、致谢与许可说明见 [CREDITS.md](CREDITS.md)；三方库来源、校验值与同步方法见 [docs/UPSTREAM.md](docs/UPSTREAM.md)。

---

## 目录结构

```text
MyBigFeiyu/
├── README.md                     # 本文件：项目总览
├── CREDITS.md                    # 引用、致谢与第三方许可
├── LICENSE                       # 本项目 MIT 许可（含上游版权声明）
├── .env.example                  # 密钥与账号模板（复制为 .env 后填写，勿提交）
├── .gitignore
├── bot/                          # 我们自己的 bot 定制层
│   ├── README.md
│   ├── config/                   # 插件配置示例（如 face_convert）
│   └── persona/                  # 人格自定义说明
├── docs/
│   ├── 启动清单.md               # 从零开启我们自己的 bot 的逐步清单
│   └── UPSTREAM.md               # 三方库来源、快照 commit、同步方法
├── scripts/                      # 根目录包装脚本（Windows PowerShell）
│   ├── prepare.ps1               # 一键准备：venv + 依赖 + payload + 离线回归测试 + 体检
│   ├── preflight.ps1             # 部署前/后体检（包装上游 preflight.py）
│   └── install-payload.ps1       # 把组装好的插件复制进 AstrBot 数据目录
└── third_party/
    ├── README.md
    └── dafeiyu-astrbot/          # 完整上游快照（MIT，保持原样）
```

---

## 快速开始（开启我们自己的 bot）

> 完整步骤、验收标准与排查见 **[docs/启动清单.md](docs/启动清单.md)**。核心三步：

```powershell
# 1. 准备密钥与账号（首次运行 prepare 也会自动生成 .env）
Copy-Item .env.example .env
# 编辑 .env，填好：DEEPSEEK_API_KEY / DASHSCOPE_API_KEY / QQ_ACCOUNT / OWNER_QQ

# 2. 一键准备（三方库 venv + 插件依赖 + payload 组装 + 离线回归测试 + 部署前体检）
#    默认走清华 PyPI 镜像，可用 -IndexUrl 换源；-WithBili 可连 B 站插件一起准备
powershell -ExecutionPolicy Bypass -File scripts\prepare.ps1

# 3. 安装并按 docs\启动清单.md 启动 AstrBot + NapCat 后，导入插件与人格：
powershell -ExecutionPolicy Bypass -File scripts\install-payload.ps1 -AstrBotData "<AstrBot数据目录>"

# 4. 全部启动后复查（6199 / 6185 / 6099 应均在监听）
powershell -ExecutionPolicy Bypass -File scripts\preflight.ps1 -Stage post
```

- `.env` 只留在本机、已被 `.gitignore` 排除，**不要提交**。
- 机器人强烈建议使用 **QQ 小号**（第三方协议端存在风控风险）；`OWNER_QQ` 填你自己的主人号。
- 想连 B 站自主活动插件一起准备：`scripts\prepare.ps1 -WithBili`。
- 上游详细文档（都在三方库内，相对路径有效）：`third_party/dafeiyu-astrbot/QUICKSTART.md`、`docs/部署指南.md`、`docs/导入指南.md`、`docs/踩坑合集.md`、`deploy/README.md`。

---

## 我们与上游的关系

| 项 | 说明 |
|---|---|
| 上游项目 | [whyever77/dafeiyu-astrbot](https://github.com/whyever77/dafeiyu-astrbot)（MIT） |
| 快照 commit | `64274354c4331591620a925b3df498725df4564f`（`main`，快照日期 2026-12-20） |
| 快照位置 | `third_party/dafeiyu-astrbot/`（314 个文件，保持上游原样） |
| 本项目自有部分 | 根目录文档、`bot/`、`scripts/` 等；我们自己的定制只写在这里 |

- 三方库目录是完整上游快照，**未改动**其中任何文件；更新上游的方法见 [docs/UPSTREAM.md](docs/UPSTREAM.md)。
- 上游文档里的命令默认以三方库根目录为当前目录。例如要直接跑上游命令，请先：
  `cd third_party\dafeiyu-astrbot`，或直接使用本仓库 `scripts\` 下的包装脚本。
- 上游自身也有多处致谢与单独许可（角色素材、AstrBot 补丁等），详见 [CREDITS.md](CREDITS.md)。

---

## 许可与声明

- 本项目自有部分：MIT，见根目录 [LICENSE](LICENSE)。
- `third_party/dafeiyu-astrbot/`：MIT，版权归 `dafeiyu-astrbot contributors`，见其 `LICENSE`。
- 角色素材/参考图：「大肥鱼项目署名许可 1.0」（需保留 **作者：YunYueSama / 仓库：https://github.com/YunYueSama/codex-deepseek-pet**）；`deploy/patches/` 中修改自 AstrBot 的文件为 AGPL-3.0。完整说明与原文位置见 [CREDITS.md](CREDITS.md)。
- **大肥鱼**是 DeepSeek 蓝鲸 Logo 的社区二创形象（非官方角色），本项目与腾讯、深度求索（DeepSeek）无关，也不代表其认可或背书。
- 第三方协议端（NapCat 等）登录个人 QQ 存在风控/冻结风险，请使用小号并遵守平台规则；群聊内容会发往所配置的模型 API，隐私群慎接。

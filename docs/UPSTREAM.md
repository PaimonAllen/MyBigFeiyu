# 三方库来源与同步（UPSTREAM）

## 快照信息

| 项 | 值 |
|---|---|
| 上游项目 | [whyever77/dafeiyu-astrbot](https://github.com/whyever77/dafeiyu-astrbot) |
| 上游分支 | `main` |
| 快照 commit | `64274354c4331591620a925b3df498725df4564f` |
| 快照日期 | 2026-12-20 |
| 快照位置 | `third_party/dafeiyu-astrbot/` |
| 文件数 | 314（不含目录） |
| 上游许可 | MIT（见 `third_party/dafeiyu-astrbot/LICENSE`）；另有素材 / 补丁的单独声明，见根目录 [CREDITS.md](../CREDITS.md) |
| 来源压缩包 | `https://codeload.github.com/whyever77/dafeiyu-astrbot/tar.gz/refs/heads/main`（对应上述 commit 的 GitHub 源码包） |
| 压缩包 SHA-256 | `03dc9b0ef5d2d9a5ac2737def087985a6c51f583084c3f993d1d3f6b17b31789` |
| 快照内容校验值 | `fc8b96471c0d219574dd6404dd90d7e87e6a097c5a82922e23ebd8a3bc7de161` |

> 快照内的上游文件保持原样，**未做任何修改**；我们的定制在根目录 `bot/`、`scripts/`、`docs/` 等处，不会与上游文件冲突。
> 快照内容校验值的算法：按相对路径排序，对每个文件的「相对路径 + `\0` + 文件字节 + `\0`」依次做 SHA-256。可在仓库根目录用下面的命令复核：
>
> ```powershell
> python -c "import pathlib,hashlib; r=pathlib.Path('third_party/dafeiyu-astrbot'); h=hashlib.sha256(); [(h.update(p.relative_to(r).as_posix().encode('utf-8')),h.update(b'\0'),h.update(p.read_bytes()),h.update(b'\0')) for p in sorted(r.rglob('*')) if p.is_file()]; print(h.hexdigest())"
> ```

## 为什么放在 `third_party/` 而不是直接铺在根目录

- **隔离**：上游代码可整体替换升级，我们自己的改动不受影响；
- **清晰**：一眼看出哪些是三方代码、哪些是自有配置 / 脚本；
- **许可**：完整保留上游 `LICENSE`、素材许可与补丁的 AGPL 声明；根目录再用 [CREDITS.md](../CREDITS.md) 统一致谢与说明。

## 同步上游更新

1. 查看上游最新 commit：
   ```powershell
   git ls-remote https://github.com/whyever77/dafeiyu-astrbot.git refs/heads/main
   ```
2. 下载对应 commit 的源码包（`<新commit>` 替换为上一步的 SHA）：
   ```powershell
   curl.exe -L -o "$env:TEMP\dafeiyu.tar.gz" "https://codeload.github.com/whyever77/dafeiyu-astrbot/tar.gz/<新commit>"
   ```
3. 用 Python 的 `tarfile` 解包并替换 `third_party/dafeiyu-astrbot/`（**不要**用 Windows 自带的 `tar`，实测会把 UTF-8 中文文件名解成乱码）：
   ```powershell
   python -c "import tarfile,pathlib,shutil; dst=pathlib.Path('third_party/dafeiyu-astrbot'); shutil.rmtree(dst); dst.mkdir(parents=True); t=tarfile.open(r'$env:TEMP\dafeiyu.tar.gz','r:gz'); [ (lambda rel,m: (dst/rel).mkdir(parents=True,exist_ok=True) if m.isdir() else ((dst/rel).parent.mkdir(parents=True,exist_ok=True),(dst/rel).write_bytes(t.extractfile(m).read())))(m.name.split('/',1)[1],m) for m in t.getmembers() if '/' in m.name ]; print('ok')"
   ```
4. 更新本文件的 commit、日期、文件数、压缩包与内容校验值。
5. 在仓库根目录运行 `powershell -ExecutionPolicy Bypass -File scripts\prepare.ps1`，确认离线回归测试与体检通过。
6. 如果上游行为或路径变化影响我们的脚本，在 `bot/` / `scripts/` 自有层适配；保持 `third_party/` 快照纯净。若必须临时修补上游，请把补丁放在自有层并在本文件记录原因。

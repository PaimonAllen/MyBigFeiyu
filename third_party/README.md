# third_party

当前版本不再内嵌任何第三方源码快照。运行时依赖（官方 QQ SDK、`/地震速报` 绘图用的 sharp）通过 `npm install` 安装；
被改编的 MIT 代码片段已经写入 `src/` 并在文件头部注明来源；角色素材放在 `bot/assets/big-blue-fish/`（各自许可随附）。

`licenses/` 保存所用上游项目的许可原文，供合规核对：

| 文件 | 对应项目 | 用途 / 许可 |
|---|---|---|
| `licenses/tencent-connect-qqbot-nodejs-LICENSE.txt` | [@tencent-connect/qqbot-nodejs](https://github.com/tencent-connect/qqbot-nodejs) | QQ 官方协议层 SDK（npm 依赖），MIT |
| `licenses/tencent-connect-dsh-qqbot-LICENSE.txt` | [tencent-connect/dsh-qqbot](https://github.com/tencent-connect/dsh-qqbot) | 改编了被动回复限额与 Markdown 分片，MIT，© 2026 Tencent Connect |
| `licenses/big-blue-fish-desktop-pet-LICENSE.txt` | [Bai-Cute/big-blue-fish-desktop-pet](https://github.com/Bai-Cute/big-blue-fish-desktop-pet) | 当前蓝色大肥鱼人设文本 + 立绘/图标/预览图/动作清单，**MITNC-1.0（MIT + NO CLAUDE 第 2 节）**，© 2026 Bai-Cute |
| `licenses/PC2005-cloud-dsh-pet-LICENSE.txt` | [PC2005-cloud/dsh-pet](https://github.com/PC2005-cloud/dsh-pet) | 上游角色动画来源，MIT，© 2026 PC2005-cloud（完整 440 段 WebM 不在 Git 中，按需下载） |
| `licenses/whyever77-dafeiyu-astrbot-LICENSE.txt` | [whyever77/dafeiyu-astrbot](https://github.com/whyever77/dafeiyu-astrbot) | v0.1 历史人设来源；当前人设已切换，许可仍保留备查，MIT |

注意：
- **MITNC-1.0 的第 2 节（NO CLAUDE）必须随素材/人设一起保留**；本仓库根目录 `LICENSE` 的 MIT 仅覆盖 MyBigFeiyu 自有部分，不覆盖 `bot/persona/dafeiyu.md` 的改编文本、`bot/assets/big-blue-fish/` 的导入素材、`bot/assets/avatar.png` 衍生头像。
- Git 历史中（提交 `8cf6222`）曾短暂保存过旧方案 whyever77/dafeiyu-astrbot 的完整快照，现已移除；当前工作树不包含该快照。

# third_party

当前版本不再内嵌任何第三方源码快照。运行时依赖（官方 QQ SDK）通过 `npm install` 安装；
被改编的 MIT 代码片段已经写入 `src/` 并在文件头部注明来源。

`licenses/` 保存所用上游项目的许可原文，供合规核对：

| 文件 | 对应项目 | 用途 |
|---|---|---|
| `licenses/tencent-connect-qqbot-nodejs-LICENSE.txt` | [@tencent-connect/qqbot-nodejs](https://github.com/tencent-connect/qqbot-nodejs) | QQ 官方协议层 SDK（npm 依赖） |
| `licenses/tencent-connect-dsh-qqbot-LICENSE.txt` | [tencent-connect/dsh-qqbot](https://github.com/tencent-connect/dsh-qqbot) | 改编了被动回复限额与 Markdown 分片 |
| `licenses/whyever77-dafeiyu-astrbot-LICENSE.txt` | [whyever77/dafeiyu-astrbot](https://github.com/whyever77/dafeiyu-astrbot) | 改编了大肥鱼人设文本 |

注：Git 历史中（提交 `8cf6222`）曾短暂保存过旧方案 whyever77/dafeiyu-astrbot 的完整快照，
现已按新方案移除；当前工作树与最新提交不包含该快照。

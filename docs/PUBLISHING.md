# 上架与分发指南

> **重要：npm 不是必需的。**
> `awesome-dsh-plugin/contributing.md` 原文（2026-11-27 实读）：
> 「把插件发布到 npm，可以让市场展示并按下载量排序。这与收录无关——**发不发布都不影响收录**，插件照样能从 GitHub 安装。」
> 「没有 npm 包也一样：条目照常工作，只是没有下载量数字。」
> 所以本项目的上架路径是 **GitHub 起步**；npm 只在你想让市场显示下载量时才需要。

本文记录 `@k39846336-collab/dsh-figextract` 的发布路径。所有要求均来自
`awesome-dsh-plugin/awesome-dsh-plugin` 仓库的 `contributing.md`（2026-11-27 实读），
不是推测。

## 一、发布到 npm（安装来源）

市场只认「能用 `dsh plugin add` 装」的包，所以第一步是发到 npm。

```powershell
cd D:\DSH-Workspace\plugins\dsh-figextract
npm login                 # 需要 @dakougui 这个 scope 的所有权
npm publish --access public
```

当前 `package.json` 已配好：

- `name`: `@k39846336-collab/dsh-figextract`
- `publishConfig.access`: `public`（scope 包默认私有，必须显式声明）
- `files`: 只发 runtime 与文档，不含 `test/`、`node_modules`
- `dsh.bundle.patch`: 指向 `cordis.patch.yml`（这是能被 `dsh plugin add` 安装的必要条件）

包名查重结果（2026-11-27）：`@k39846336-collab/dsh-figextract` 在 npm 上未被占用。

## 二、GitHub 仓库准备

市场条目按**仓库**收录，所以需要建仓库：

```
https://github.com/k39846336-collab/dsh-figextract
```

必须满足（缺一即被 CI 拒）：

| 要求 | 说明 |
|---|---|
| `package.json` 声明 `dsh.bundle` | ✅ 已有。只声明 `dsh.client` 是最常见的拒稿原因 |
| 仓库真实可用 | 不能是占位仓库、纯 README 或空壳 |
| **仓库创建满 1 天** | CI 自动检查。刚建的仓库会被自动拒，等一天重提即可，不影响再次提交 |
| 加 `dsh-plugin` topic | GitHub 仓库 Settings → Topics |
| 「活跃维护」 | 定期扫描会移除仓库消失、归档或长期停更的条目 |

## 三、提交到精选列表（= 市场自动收录）

**不要往 dsh-market 提 PR**——README 明确写了「这个仓库是市场应用本身，不是插件目录」。

正确路径：向 `awesome-dsh-plugin/awesome-dsh-plugin` 提 PR，**新增一个文件**
（不是改 README，README 是脚本生成的）：

路径：`data/plugins/k39846336-collab__dsh-figextract.yml`

内容：

```yaml
url: https://github.com/k39846336-collab/dsh-figextract
name: k39846336-collab/dsh-figextract
category: tools
description:
  en: Extracts plotted values from PNG and JPEG figures by detecting axis ticks, colour series, bars and error-bar caps, then calibrating pixels to numbers.
  zh: 从 PNG/JPEG 插图里提取数值：自动识别坐标轴刻度、彩色系列、柱体与误差棒帽，再把像素标定为数字。
```

要点（来自 contributing.md 原文）：

- **`category` 必须是这 23 个之一**：
  `agi ui usage theme model identity session memory tools wsl browser vision voice docs skill workflow git notify dev security remote market fun`
  本插件选 `tools`（`vision` 偏视觉模型，不贴合像素级数据提取）。
- **描述必须属实**，会被拿去和代码核对。**不要写营销词**。写得比实际能力大是「本来不错的插件被打回」的首要原因。
  所以上架前不要写「支持箱线图 / 支持面板切分 / 有可视化面板」——做到哪写到哪。
- 描述以句号结尾，单行。
- `zh` 可选，不写维护者会补。
- 文件名必须与 `url` 推出的 slug 一致：`dakougui__dsh-figextract.yml`。

CI 通过后，站点与 `dsh-market` 会自动收录，**通常一天内生效**。

## 四、其它分发渠道（可选）

| 渠道 | 说明 |
|---|---|
| **自建索引源** | dsh 0.2.1+ 的「插件 → 发现 → 索引源」可添加任意 format-1 索引 URL（如自己发个 `dsh-plugin-catalog` 样式的 npm 包 + jsdelivr）。适合想脱离公共列表、自己控制上架节奏时使用 |
| **DSH Get**（dshget.com） | 另一个网页检索目录，同样收录 DSH 插件，规范化快照公开在 GitHub |
| **GitHub Release** | 打 `v0.1.0` tag 并附预构建 `.tgz`，可让用户在无法源码安装时用 tarball 安装 |

## 五、关于「收费」的现实说明

必须说清楚，避免走错方向：

- **精选列表与 dsh-market 都是免费目录**。上榜解决的是「被发现」，**不提供任何支付能力**。
- npm 公开包人人可装，`dsh plugin add` 拿到的就是完整代码。**开源 + 直接收费在机制上不成立**。
- `dsh-market` 的 `tarball` 字段只支持 GitHub Release 附件，不是付费墙。

可行的变现路径（按难度排序）：

1. **Freemium + 许可证**：核心功能开源上榜，高级功能（批量提取、面板自动切分、AI 识别）用一个 license key 解锁，key 校验在本地。
   - 优点：能上榜、能收费、安装路径不变。
   - 缺点：本地校验可被绕过；需要用「持续更新」而不是「技术壁垒」留住用户。
2. **赞助 / 买断支持**：GitHub Sponsors、付费答疑、定制开发。适合本工具这类垂直场景。
3. **不公开源码**：那就不满足上榜条件（要求真实可用的公开代码），只能自建索引源分发。

**建议**：先按免费开源上架，把 star 和下载量做起来；等有真实用户反馈后，再把「批量处理」和「面板切分」做成付费档。

## 六、发布 checklist

- [ ] `npm login` 并确认拥有 `@dakougui` scope
- [ ] `npm publish --access public`
- [ ] 建 GitHub 仓库 `k39846336-collab/dsh-figextract`，push 代码
- [ ] 加 `dsh-plugin` topic
- [ ] 打 `v0.1.0` tag，附 Release 说明（内容取自 CHANGELOG）
- [ ] **等仓库满 1 天**
- [ ] Fork `awesome-dsh-plugin/awesome-dsh-plugin`，新增 `data/plugins/k39846336-collab__dsh-figextract.yml`
- [ ] 提 PR，标题写清「Add k39846336-collab/dsh-figextract」
- [ ] 等 CI 绿 → 维护者 review → 合并 → 一天内出现在市场
- [ ] 合并后把 badge 加到 README：
      `[![Awesome DSH Plugin](https://awesome-dsh-plugin.com/badge.svg)](https://awesome-dsh-plugin.com)`

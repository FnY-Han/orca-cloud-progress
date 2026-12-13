# Orca 云端任务进度（`orca-cloud-progress`）

> 派给云端 AI 或渲染机的长任务，最折磨人的从来不是等，而是**压根不知道它有没有开始干、干到哪一步、产出的哪一个文件才是给你看的**。

**`orca-cloud-progress`** 是一个常驻在 **Orca 右侧边栏 + 底部状态栏** 的开源原生插件。不管你在云端跑 AI 写文章、做视频渲染、还是触发 GitHub Actions 异步流水线，所有进度、成片和验收动作，都在 Orca 里一眼看清、一键闭环，不再来回切四五个窗口。

![Before vs After 对比](docs/images/03-before-after.png)

---

## 核心特性

### 1. 五段式实时心跳，不再干等黑盒
- **右下角常驻状态栏角标**：不用打开侧边栏，也能随时看到 `云端 1 进行中 · 1 待审` / `云端 1 需处理`；点一下或按 `Ctrl+Alt+C`（macOS `Cmd+Alt+C`）秒开右侧边栏。
- **四分组一键折叠**：「待审核 / 等待处理 / 进行中」默认展开，「已完成 / 空闲」默认收起不占屏。
- **实时五步清单**：发件触发 → 云端接单写工程 → 渲染出片（显示实时已耗时与上次同类参考耗时）→ 自动拉回体检 → 人工验收。失败或超时直接亮红灯，一句人话讲清卡在哪。

![云端任务进度总览](docs/images/01-hero-overview.png)

### 2. 同项目多版本自动合并，列表彻底清爽
- 同一个项目的首样 v1、首样 v2、修改版、正式全片、失败重做，不再拆成四五条零散记录，自动合并为 **1 张项目主卡**。
- 全片正在渲染时，主卡实时盯最新进度，同时把最近已出片的首样挂在下方随时可看；所有历史版本收进底部折叠区，需要回翻随时点开。

### 3. 只留 2~3 个关键产出物，每个文件附大白话说明
- 自动过滤 `.log`、`.json`、`SHA256SUMS`、缩略缓存和重复 `.mp4`，每条任务只展示最关键的 **2~3 个成品**。
- 不再甩一串看不懂的英文文件名，而是直接标明中文名称和用途：
  - **视频类**：`首样视频成片 / 视频成片`（附横竖屏、分辨率与时长）、`分镜画面总览图`、`安全区检查图`、`云端交付说明`
  - **图文类**：`完整排版预览页`、`公众号后台粘贴版`、`文章终稿全文`（附字数）

### 4. 点开直接在 Orca 内置标签页看，不用跳出外部软件
- **HTML 预览页**：直接在 Orca 内置标签页原样渲染，手机/桌面切换、一键复制富文本全部原生可用。
- **MP4 视频 / 图片 / Markdown**：点击同样在 Orca 标签页内直接播放、缩放看图或排版阅读，重复点击自动切回已有标签，不堆叠多余窗口。
- **审完即走，不折腾**：满意直接点「**满意·确认已审**」（持久化保存在插件存储，重启不丢），无需任何上传或回传；只有要改稿/改片时，才展开意见框把修改意见发回原对话，或一键「**跳到原项目/对话**」。

![Orca 内置标签页直接预览](docs/images/02-in-orca-preview.png)

---

## 快速安装与体验（内置演示模式）

> 插件内置**演示模式**：即使本机还没搭云端任务服务，安装后也能立刻看到完整的分组、心跳、版本合并和产出物效果。

### 方式一：直接从 GitHub 安装到 Orca

```bash
# 1. 先检查插件内容并获取授权指纹
orca plugin inspect https://github.com/kingkk469/orca-cloud-progress

# 2. 使用上一步打印的指纹安装并启用
orca plugin install https://github.com/kingkk469/orca-cloud-progress --approve <fingerprint>
```

### 方式二：本地开发调试

```bash
git clone https://github.com/kingkk469/orca-cloud-progress.git
cd orca-cloud-progress

# 生成类型定义、校验、跑单测
orca plugin types .
orca plugin validate .
orca plugin test .
orca plugin check .

# 热加载到本机 Orca（按提示加 --approve <fingerprint>）
orca plugin dev load .
```

安装完成后，按 `Ctrl+Alt+C`（macOS：`Cmd+Alt+C`）或点击 Orca 右下角状态栏「**云端进度**」即可打开右侧边栏。

---

## 接入你自己的云端 / 异步任务流

在 Orca 的插件设置（Settings → 云端任务进度）里，可以任选以下两种方式接入你自己的异步任务系统（Claude Cloud、Codex、GitHub Actions、Remotion、ComfyUI 等均可）：

1. **实时 HTTP 接口（推荐）**：填入 `apiUrl`（默认 `http://127.0.0.1:7790/api/board`），返回包含 `cards` 或 `jobs` 的 JSON；如果同服务提供 `/preview/<相对路径>` 与 `/view?p=<相对路径>`，插件会自动在 Orca 内置标签页打开 HTML / MP4 / 图片 / Markdown。
2. **纯本地 JSON 账本**：填入 `jobsPath`（指向任意本地 `jobs.json`），插件会自动监听文件变更并渲染全部视图。完整字段示例见 [`examples/sample-jobs.json`](examples/sample-jobs.json)。

### 插件配置项

| 设置项 | 默认值 | 说明 |
| --- | --- | --- |
| `apiUrl` | `http://127.0.0.1:7790/api/board` | 本地实时看板 JSON 接口地址 |
| `jobsPath` | 空 | 离线或纯文件模式下的 `jobs.json` 路径 |
| `allowedRoot` | 当前用户主目录 | 允许打开文件的安全白名单根目录（防路径穿越与软链逃逸） |
| `demoMode` | `true` | 未连接本地服务时是否展示内置演示数据 |
| `showCompleted` | `true` | 是否在列表底部显示折叠的「已完成 / 空闲」分组 |
| `notifyOnReady` | `false` | 新成品进入「待审核」时是否弹出桌面通知 |

---

## 目录结构

```text
orca-cloud-progress/
├── orca-plugin.json          # Orca 插件清单、状态栏、快捷键与配置项
├── src/
│   ├── protocol.ts           # Panel <-> Worker 通信协议类型
│   ├── normalize.ts          # 状态归一、同项目合并、关键产出物精简与中文解释
│   ├── worker.ts             # 后台轮询、文件监听、持久化已审、Orca 标签页预览与三级跳转
│   ├── panel.tsx             # 右侧边栏四分组清单与单任务详情视图
│   ├── demo.ts               # 开箱即看的内置演示数据
│   ├── panel.check.ts        # 渲染场景检查
│   ├── panel.test.tsx        # 面板交互单测
│   └── worker.test.ts        # Worker 合并、过滤、站内预览与持久化单测
├── examples/
│   └── sample-jobs.json      # 最小可接入账本 JSON 示例
└── docs/images/              # 展示配图
```

---

## License

[MIT](LICENSE)

# 口播配音 · Koubo TTS

> 把口播文案变成真人级配音的本地桌面工作台：**声音克隆、25 种语言、分段编辑、字幕导出**。
> 基于 [MiniMax](https://platform.minimaxi.com) 语音大模型 API，数据与密钥全部留在本机。

![口播配音](docs/screenshots/v101.png)

## 功能

- **多段编辑**：一段文案一个卡片，每段独立设置音色、语言、语速、情绪；支持上下移动、删除、整篇导入（按空行/换行/句号拆分）
- **声音克隆**：上传 10 秒～5 分钟清晰人声，云端克隆后存入本地音色库，可试听、可删除；克隆音色跨语言通用
- **多语言**：中文、粤语、英语、日语、韩语、西班牙语等 25 种语言逐段可选
- **音色库**：自动拉取账号下的 300+ 系统音色，按语言筛选、按名称搜索；**选择弹层里每条音色都能直接试听**（同一音色只合成一次，不重复计费）
- **长文本处理**：超长段落自动按句切块合成再拼接，单块失败可重试
- **字幕**：逐句时间轴，导出标准 SRT
- **导出**：合并为一个 MP3 + SRT，或按段拆成多个文件
- **本地优先**：API Key 用 Windows DPAPI 加密（不可用时退化为 AES-256-GCM），服务只监听 `127.0.0.1` 并带一次性 token
- **零构建前端**：原生 ES Modules，没有打包步骤

| 音色库 | 设置 |
|---|---|
| ![](docs/screenshots/voices.png) | ![](docs/screenshots/settings.png) |

| 弹层试听 | 底部播放器 |
|---|---|
| ![](docs/screenshots/picker-preview.png) | ![](docs/screenshots/player.png) |

## 快速开始

### 方式一：下载发行包（Windows，推荐）

1. 到 [Releases](https://github.com/mswudy/koubo-tts/releases) 下载 `koubo-tts-<版本>-win64.zip` 并**完整解压**
2. 双击文件夹里的 **`口播配音.vbs`**（也可以先运行 `创建桌面快捷方式.cmd`，之后双击桌面图标）
   - 启动器会在后台起本地服务，并用 Chrome / Edge 的「应用窗口」打开界面（无地址栏、无标签页）
   - 发行包自带 Node 运行时，机器上不需要安装任何东西
3. 打开后进入「设置」，填入你的 MiniMax API Key（[platform.minimaxi.com](https://platform.minimaxi.com) → 账户管理 → 接口密钥），点「测试连接」→「保存设置」
4. 导入文案 → 生成 → 导出

> 关闭窗口即可；后台服务如不想保留，双击 `停止服务.cmd`。

### 方式二：从源码运行

需要 Node.js 18+（推荐 20+）和 Chrome/Edge。

```bash
git clone https://github.com/mswudy/koubo-tts.git
cd koubo-tts

# 开发模式：启动本地服务，终端会打印带 token 的地址
node server/dev.js
# 打开 http://127.0.0.1:7788/

# 或者独立运行入口（端口被占用时自动复用）
node server/run.js
```

仓库根目录的 `data/` 是开发数据目录；正式使用时数据在 `%APPDATA%\口播配音\data`（可用环境变量 `KOUBO_DATA_DIR` 覆盖）。

## 配置项

| 项 | 说明 |
|---|---|
| API Key | 在「设置」页填写，本地 DPAPI 加密保存：`%APPDATA%\口播配音\data\secrets.json` |
| 服务地址 | `https://api.minimaxi.com`（国内）或 `https://api.minimax.chat`（海外） |
| 合成模型 | Speech 2.6 HD（默认）、2.6 Turbo、2.5 HD、02 HD/Turbo、01 HD/Turbo |
| 默认参数 | 语言、音色、语速、导出目录 |
| 数据目录 | `%APPDATA%\口播配音\data`（数据库 `db.json`、音频 `audio/`、样本 `samples/`） |
| 默认导出 | `%APPDATA%\口播配音\data\export` |

## 项目结构

```
├─ server/                 本地 HTTP 服务与合成引擎（零第三方依赖，仅用 Node 内置模块）
│  ├─ server.js            路由、静态资源、鉴权、音频 Range 响应
│  ├─ engine.js            长文切分 → 逐块合成 → 拼接 → 字幕时间轴偏移
│  ├─ minimax.js           MiniMax 客户端：t2a_v2 合成、files/upload、voice_clone、get_voice、delete_voice
│  ├─ mp3.js               MP3 帧解析 / 拼接 / 时长统计（不需要 ffmpeg）
│  ├─ export.js            合并 MP3、生成 SRT、分段导出
│  ├─ text.js              字数统计、长文切分
│  ├─ store.js             JSON 存储（原子写入）
│  ├─ secret.js            密钥加密（DPAPI，失败时 AES-256-GCM）
│  ├─ catalog.js           语言、模型、情绪清单
│  ├─ run.js               独立运行入口
│  └─ dev.js               开发入口
├─ web/                    前端（原生 ES Modules，无构建）
│  ├─ index.html / styles.css
│  └─ js/{app,api,util}.js
├─ electron/main.js        Electron 外壳（可选；内置启动日志、强制显示兜底）
├─ build/                  图标与 Windows 启动器模板
├─ scripts/                图标生成、无头截图/巡检、打包与自检脚本
└─ docs/screenshots/       界面截图
```

## 打包

```bash
pnpm install
pnpm build:portable   # 组装浏览器窗口版到 release/口播配音-浏览器版 并打 zip（不含任何密钥数据）
pnpm dist             # 可选：Electron 版（release/win-unpacked）
```

`scripts/build-portable.js` 会用本机的 `node.exe` 作为内置运行时。发布前请确认 `release/` 下的包不含 `resources/app/data`。

## 设计说明

- **为什么默认不用 Electron**：部分较新的 Windows 预览版上 Electron 内置的 Chromium 会在启动瞬间以 `0x80000003` 崩溃；「内置 Node + Chrome 应用窗口」的方案更轻（包体约 35MB）也更稳。Electron 外壳仍保留在 `electron/`，可按需使用。
- **试听**：选择弹层和音色库都支持试听，前端按 `音色 + 语言` 缓存，重复播放不会重复调用接口计费。
- **MP3 合并**：MiniMax 返回 32kHz / 128kbps CBR MP3，直接按帧拼接并核对总时长，无需 ffmpeg。
- **长文本**：默认单块 1800 字符，可在设置中调整。

## 常见问题

- **提示「账户余额不足」**：到 MiniMax 控制台充值。中文口播 1 分钟约 250～300 字符，费用约 ¥0.1。
- **提示「API Key 无效」**：确认 Key 来自 `platform.minimaxi.com` → 账户管理 → 接口密钥，然后在设置里点「测试连接」。
- **克隆效果不好**：样本要求 10 秒～5 分钟、单人、安静环境、无背景音乐和混响。
- **改了文字音频没更新**：改字后该段会显示「需重新生成」，点该段「重新生成」即可。
- **桌面图标是白纸**：Windows 解析不了含中文路径的图标，`创建桌面快捷方式.cmd` 会把图标复制到 `C:\ProgramData\koubo\logo.ico` 再引用。

## 免责声明

- 本项目与 MiniMax 官方无关，使用需遵守其服务条款与计费规则。
- 声音克隆仅限本人或已获得明确授权的声音；请勿用于冒充他人、诈骗、伪造语音等违法用途，由此产生的责任由使用者承担。
- 本项目按 MIT 协议开源，不提供任何明示或暗示的担保。

## License

[MIT](LICENSE)

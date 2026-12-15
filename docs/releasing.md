# 发版与桌面打包

面向维护者。目标：**打一个 tag，GitHub 自动产出 macOS DMG 与 Windows 安装包。**

## 触发与产物

| 方式 | 操作 |
|---|---|
| 打 tag（推荐） | 改 `Cargo.toml` 版本号 → `chore(release)` 提交 → `git tag -a` → `git push origin main <tag>`（见「版本号只有一个来源」） |
| 重打旧 tag | Actions → **Release** / **Release Windows** → Run workflow → 填 tag；注意重打只会用 **tag 里的工作流**，事后改了工作流不会生效 |

产物（同一个 tag 由两个 job 各自上传）：

- `Voxril_<version>_aarch64.dmg` + `SHA256SUMS-macos.txt`
- `Voxril_<version>_x64-setup.exe` + `SHA256SUMS-windows.txt`
- 应用内更新（配置了签名密钥才有）：
  - macOS `Voxril.app.tar.gz` + `.sig` + `latest-darwin-aarch64.json`
  - Windows `*-setup.exe.sig` + `latest-windows-x86_64.json`

校验文件必须分平台命名：两个 job 往同一个 Release 传同名 `SHA256SUMS.txt` 会互相覆盖。
更新清单同理——两个平台是两个独立 workflow，无法汇总成单个 `latest.json`，
所以用 Tauri 的 `{{target}}` 占位各发一份：客户端请求 `latest-darwin-aarch64.json` /
`latest-windows-x86_64.json`，互不覆盖。

## Release 正文（更新说明）

每次打 tag，两个 Release 工作流都会自动生成正文，方便用户判断是否升级：

- 取「上一个 tag → 当前 tag」之间的提交，按 `feat` / `fix` / `perf`+`refactor` / 其他分组，
  跳过 `chore(release)` 版本号提交；重打旧 tag 也会按同样规则重新生成
- 下载方式、硬件要求与 macOS 排错等静态内容放在 `.github/release-body.md`，
  两个平台共用，改文案只需改这一处
- 正文末尾会说明应用内更新与「可跳过升级」的选项；分组依据是提交标题的类型前缀，
  条目内容就是标题本身，因此提交信息要写清楚用户能感知的变化

## 应用内更新的签名密钥

客户端用 `tauri.conf.json` 里 `plugins.updater.pubkey` 校验更新包，私钥只在 CI 使用：

| 位置 | 内容 |
|---|---|
| 仓库 `src-tauri/tauri.conf.json` | 公钥（可公开） |
| GitHub Secrets `TAURI_SIGNING_PRIVATE_KEY` | 私钥全文 |
| GitHub Secrets `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` | 私钥密码 |

- 首次配置：`tauri signer generate -w <path>` 生成密钥对，公钥填进配置，私钥与密码写进 Secrets
- **私钥或密码丢失就无法再发布可用的更新包**，只能换新密钥并让用户手动装一次新版本
- 未配置 Secrets 时构建照常，只是不产出更新产物（`createUpdaterArtifacts` 由 CI 按需开启）
- 本地打包默认不生成更新产物，避免要求每个开发者都持有私钥

### 三个容易踩的前提

- **旧版本升不上来**：endpoint、公钥、updater 插件都编译在客户端里。v0.4.0 及更早的
  安装没有这些，收不到应用内更新，只能手动装一次新版本；此后才能一路自动升级
- **别发 prerelease**：endpoint 用的是 `releases/latest/download/`，GitHub 的 `latest`
  会跳过草稿与预发布，发成 prerelease 等于对所有用户隐藏了这个版本
- **只有 Apple Silicon 清单**：`latest-darwin-aarch64.json` 对应 `darwin-aarch64`，
  Intel Mac 请求 `latest-darwin-x86_64.json` 必然 404（本来也不支持 Intel，行为一致）

## R2 镜像同步（可选）

两个 Release 工作流各带一个 `r2-sync` job：GitHub 发布成功后，把本平台产物按**同名**
原样传到 Cloudflare R2 的 `voxril/` 目录。官网下载以它为主链
（国内直连远快于 `objects.githubusercontent.com`），GitHub Release 资产直链留作兜底。

| 位置 | 内容 |
|---|---|
| `vars.R2_SYNC` | 等于 `on` 才跑；未配置时整个 job 跳过，不影响 GitHub 发布 |
| `vars.R2_BUCKET` | 桶名 |
| `vars.R2_PUBLIC_BASE` | `https://dl.cosvast.cn`，不带结尾斜杠 |
| `secrets.R2_ACCESS_KEY_ID` / `R2_SECRET_ACCESS_KEY` | R2 API Token |
| `secrets.R2_ENDPOINT` | `https://<account-id>.r2.cloudflarestorage.com`，**不是自定义域** |

- **版本目录 + 根指针**：产物进 `<R2_PUBLIC_BASE>/voxril/<tag>/<原文件名>`，目录不可变，
  重打或补历史 tag 都只影响自己；根目录只保留 `latest-darwin-aarch64.json` /
  `latest-windows-x86_64.json` 两个「最新」指针，且仅当本次 tag 确实是 GitHub 上最新的
  正式版时才覆盖。名字里没有版本号的产物（`Voxril.app.tar.gz`、`SHA256SUMS-*.txt`）
  若全塞进扁平目录，补一次老 tag 就把当前版本降级了
- **不加 `--acl`**：R2 不支持对象级 ACL，公开读是在桶与自定义域上设置的
- **应用内更新同样以 R2 为主**：`tauri.conf.json` 的 `plugins.updater.endpoints`
  第一位是 `<R2_PUBLIC_BASE>/voxril/latest-{{target}}.json`，GitHub 那条排在后面兜底；
  Tauri 按顺序试，前面的取不到就退到下一个。上传前 `r2-sync` 会用 jq 把清单里的
  `platforms.*.url` 重写成 `voxril/<tag>/…` 直链（签名只覆盖安装包字节，改 URL 不影响校验）。
  所以**根指针必须写成功**，否则自动更新退回走 GitHub；而已经装在用户机器上的
  ≤0.4.16 二进制里只有 GitHub endpoint，不受这次改动影响
- **手动补镜像**：Actions → **R2 backfill** → 填 tag。它把该 release 的全部产物重新同步
  一遍而不重新构建，用于首次启用、或某次 `r2-sync` 因故没跑成时补救
- **region 固定 `auto`**：不给 region 时 aws cli 不会走自定义 endpoint，
  而是拿默认区域去连真实 AWS，报一句 `Could not connect to the endpoint URL`
- job 末尾用 `curl -sI` 匿名回读每个对象，兜住「传上去了但公开读没开」——
  只取状态码，整包下载 700 MB 的 dmg 会被超时掐断成假失败

## 发布后的自检

```bash
gh release download <tag> -p "latest-*.json" -D /tmp/chk && cat /tmp/chk/latest-*.json
curl -sI https://dl.cosvast.cn/voxril/<tag>/Voxril_<version>_aarch64.dmg | head -1   # 镜像同步过应 200
```

清单里的 `version` 必须等于 tag、`platforms` 只含本平台、`url` 指向本 Release 的资产。

用户端可自查：设置 → 关于 → 「版本信息」（或 macOS 菜单栏 Voxril → 关于 Voxril），
对话框里的「更新渠道」就是 endpoint 里 `{{target}}` 取的值，直接对应
`latest-<那个值>.json`。报障时点「复制诊断信息」能一次带走版本、渠道、
系统、显卡与推理后端（CPU / CUDA / MPS）、WebView、Python / PyTorch / FFmpeg
与目录路径。显卡一行同时说明「有没有 N 卡」和「装的是哪种 torch」，
用来区分「机器没卡」与「有卡但装的是 CPU 轮子」这两种完全不同的问题。

收不到更新提示，通常是这三类原因，按顺序排：

1. 装的是 **v0.4.0 或更早** —— 那个版本的二进制里没有 updater 插件、没有 endpoint、
   没有公钥，永远不会发起检查，只能手动装一次新版本
2. 客户端**连不上 github.com** —— 自动检查失败是静默的，不会报错也不会亮红点
3. 清单缺失 —— `releases/latest/download/` 只解析**最新的正式版**，
   发成 prerelease 或 draft 等于对所有用户隐藏

## 版本号只有一个来源

`src-tauri/Cargo.toml` 的 `version` 是仓库里唯一的版本号起点，其余三处都是派生物：

- `tauri.conf.json` 不写 `version`：Tauri 在该字段缺省时回落 `CARGO_PKG_VERSION`
  （tauri-codegen 的 `config.version` 为 `None` 分支），`package_info()`、About 对话框
  与应用内更新的「当前版本」都取这一个值
- `src-tauri/Cargo.lock`：任何 `cargo check/build` 都会自动同步，从不手改
- 根 `package.json`：`private` 包允许没有 `version` 字段，且全仓库无人读取

所以发版要动的只有一行：

```bash
# 1. 改 src-tauri/Cargo.toml 的 version = "0.4.7"
# 2. cargo 顺带把 Cargo.lock 同步好
git commit -am "chore(release): v0.4.7"
git tag -a v0.4.7 -m "Voxril v0.4.7"
git push origin main v0.4.7     # 推 tag 即触发两个 Release 工作流
```

忘了改 Cargo.toml 也不会发错版本：`release.yml` 用 `${TAG#v}` 生成 `tauri.ci.conf.json`，
再以 `tauri build --config` 覆盖，产物版本号永远等于 tag。代价只是本地构建的
「关于」对话框还显示旧值。

> 历史上这里还跑过一个 `src-tauri/src/bin/bump_version.rs`，在每次本地打包时自增补丁号。
> 它在根 `package.json` 的 `build` 与 `beforeBuildCommand` 里各被调用一次，
> 一次 `pnpm build` 就跳两个号，很快就攒出 0.4.6–0.4.11 这种从未发布的幻影版本，
> 与 tag 序列彻底脱节，已移除。

## 远端布局

`origin` 是 GitHub（发版与 CI 都在这条线上，`main` 直接跟踪 `origin/main`），
`gitee` 是同一份代码的国内镜像。推 tag 只推 `origin`；`gitee` 按需同步 `main`，
不打 tag —— 它没有 Actions，打上去也不会构建。

推完记得核对 CI 取到的确实是这一棵树：

```bash
git rev-parse v0.4.7^{tree} && git ls-remote origin refs/tags/v0.4.7
```

## 流程做了什么

`.github/workflows/release.yml`：

1. `macos-latest` runner 上装 Node / pnpm / Rust（`aarch64-apple-darwin`）
2. 构建前端（`pnpm -C web run build`）
3. `tauri build --bundles app` 只产出 `.app`（有证书时由 Tauri 自动完成签名）
4. 用 `hdiutil` 手写 DMG —— Tauri 自带的 DMG 脚本依赖 AppleScript 操作 Finder，在无图形会话的 CI 上不可靠
5. 有证书时对 DMG 追加 `notarytool` 公证与 `stapler`
6. 生成 `SHA256SUMS.txt`，与 DMG 一起上传到 Release

> 证书相关变量用 `SIGN_*` 中转，只有配置了 `APPLE_CERTIFICATE` 才会导出成 `APPLE_*` 交给 Tauri。未配置时它们是空字符串，直接透传会让 Tauri 误判为「要签名」并在导入空证书时失败。

## 签名与公证（可选，但强烈建议）

不配置也能发版，只是用户首次打开需要执行：

```bash
xattr -dr com.apple.quarantine /Applications/Voxril.app
```

配置以下 Secrets 后，产物为 **已签名 + 已公证**，用户双击即可打开，也不再出现「已损坏」。

| Secret | 内容 |
|---|---|
| `APPLE_CERTIFICATE` | `Developer ID Application` 证书 `.p12` 的 base64 |
| `APPLE_CERTIFICATE_PASSWORD` | 导出 `.p12` 时设置的密码 |
| `APPLE_SIGNING_IDENTITY` | 例如 `Developer ID Application: Your Name (ABCDE12345)` |
| `APPLE_ID` | Apple 开发者账号邮箱 |
| `APPLE_PASSWORD` | <https://appleid.apple.com> 生成的 **App 专用密码** |
| `APPLE_TEAM_ID` | 10 位 Team ID（开发者后台 Membership 里可查） |

### 准备证书

1. 加入 Apple Developer Program（个人/公司均可）
2. 在开发者后台创建 **Developer ID Application** 证书，下载并安装到钥匙串
3. 钥匙串中「我的证书」→ 右键导出为 `.p12`，设置密码
4. 转 base64：`base64 -i cert.p12 | pbcopy`，粘到 `APPLE_CERTIFICATE`

### 验证签名（本地）

```bash
codesign -dv --verbose=4 /Applications/Voxril.app
spctl -a -vv /Applications/Voxril.app     # 应输出 accepted / Notarized Developer ID
```

## 冷启动体验检查清单

发版前在一台**没装过 Voxril** 的 Mac 上确认：

- [ ] 双击 DMG → 拖入 Applications → 直接打开（已签名时不应有安全提示）
- [ ] 首次启动能看到内置运行时初始化、依赖安装与模型下载进度，不闪退（无需系统 Python）
- [ ] 选择一个工作区后重启，路径仍然保留
- [ ] 模型管理里依赖全部「已就绪」
- [ ] 有一个可用音色时，「一键翻唱」选中歌曲后能跑完三阶段，成品出现在作品列表并能播放

### 签名后的额外检查

内置 Python 运行时位于 `Voxril.app/Contents/Resources/bin/python/`，其中包含 `python3` 可执行文件和大量 `.so` / `.dylib`。启用 Apple 签名后：

- 确认这些 Mach-O 文件已随 App 一起签名，否则公证会失败
- 如 Tauri 未自动签名资源目录，在打包后对整个 App 执行一次 `codesign --deep --force --sign "$APPLE_SIGNING_IDENTITY" Voxril.app`，再提交公证
- 公证实测通过后，把这步写进 `release.yml` 的签名分支

运行时由 `tools/fetch_python_runtime.sh` 在构建前拉取（不入库），版本在脚本顶部的 `PB_TAG` / `PY_VERSION` 固定；升级时同步修改并回归冷启动。

## 常见失败

| 现象 | 原因 |
|---|---|
| `security import` 失败 | `.p12` 不是 base64、或证书密码错 |
| `notarytool` 401 | `APPLE_PASSWORD` 用了账号密码，需要 App 专用密码 |
| 构建报签名相关错误 | 证书已过期，或被 `CSC_IDENTITY_AUTO_DISCOVERY` 干扰（未配置证书时应为 `false`） |
| Release 没有附件 | `permissions: contents: write` 缺失，或 tag 与 `tagName` 不一致 |
| 产物体积异常 | 忘了 `--bundles dmg`，或 `target/` 缓存污染（清 `swatinem/rust-cache`） |

## 后续可选项

- **应用内更新**：已接入 `@tauri-apps/plugin-updater`。标题栏的下载图标检测到新版本后，
  由用户确认下载（签名校验），下载完成再提示重启安装。密钥与清单见上文「应用内更新的签名密钥」
- **Windows**：`release-windows.yml` 已启用，推 `v*` tag 会与 macOS 一起上传 `x64-setup.exe`；安装器行为（安装模式、界面语言）在 `src-tauri/tauri.windows.conf.json` 的 `bundle.windows.nsis` 里配置。首次启动会先让用户确认数据目录（默认 `<安装目录>/data`，弹窗显示该卷剩余空间），确认前不会安装环境或下载模型；目录不可写时同样由弹窗引导另选（指针存在 `%LOCALAPPDATA%\com.voxril\data-dir.txt`），不会静默回退系统盘。卸载不删数据目录
- **通用二进制**：Intel 版本已放弃，暂无计划

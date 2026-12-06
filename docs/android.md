# ShimmerOS Android

Capacitor 8 将应用界面打包到 Android WebView，文章目录和正文从 GitHub Pages 联网更新。应用名 **ShimmerOS**，包名 `io.github.shimmer0007.shimmeros`。最低 Android 7.0（API 24）；Android System WebView 需要 105 或更新版本。

## Windows 构建

安装项目依赖后，在项目根目录执行：

```powershell
npm run android:setup
npm run android:build
```

`android:setup` 从官方源下载并校验 Temurin JDK 21 和 Android Command-line Tools 23，然后安装 API 36、build-tools 36.0.0 和 platform-tools。工具默认保存在 `%LOCALAPPDATA%\ShimmerOS\android-toolchain`；环境变量只对脚本进程生效。Android CLI 以 `--no-metrics` 运行。

`android:build` 执行网页类型检查、生产构建、图标生成、Capacitor 同步和 Gradle `assembleDebug`，再校验 APK 签名与内置文章资源。首次构建需要联网下载 Gradle 和 Maven 依赖。

输出：`artifacts/ShimmerOS-3.0.1-debug.apk`，旁边提供 `.sha256` 校验文件。文件名版本读取 `package.json`。该包使用本机 Android debug keystore 签名，适合个人安装测试；使用同一签名，可以直接覆盖安装旧版。

可以使用已安装的 JDK 21 和 Android SDK：设置 `JAVA_HOME`、`ANDROID_HOME`，确保已安装 API 36 和 build-tools 36.0.0。如果默认目录已有便携工具，脚本会优先使用它。两个 PowerShell 脚本均接受 `-ToolsPath` 指定便携工具根目录。

## 安装与使用

将 APK 传到 Android 手机，打开文件，按系统提示允许当前文件管理器安装应用。也可以在启用 USB 调试并授权电脑后，使用 Android SDK 的 `adb install -r artifacts/ShimmerOS-3.0.1-debug.apk` 安装。

- 应用启动、恢复到前台和网络重连时，自动从 `https://shimmer0007.github.io` 同步最新文章目录；博客列表的“刷新文章”按钮也可手动同步。
- 打开文章时优先获取最新正文，阅读页提供“更新正文”。下载成功的正文持久保存在本机；联网失败时优先使用已保存的正文，再使用 APK 内置正文。没有离线副本的新文章会显示重试提示。
- 目录也会缓存在本机。新文章可以通过联网同步出现，删除的文章会从同步后的目录中移除。原生内容源来自 Astro `site` 配置，不需要 GitHub Token。
- 首页、窗口交互、内置文章、数学排版和地图数据仍随 APK 提供，支持首次离线启动。
- Google Fonts、文章外链图片、飞书文档、访客地图、GitHub API 和留言板仍依赖网络；离线时字体使用系统回退字体。
- “浏览器阅读”和外部链接交给系统浏览器或对应应用打开，使用线上文章地址，避免打开过期的独立页面快照。
- 系统返回键优先关闭搜索，再执行当前窗口内部后退、返回文章列表或关闭窗口；桌面根页面返回时将应用移到后台。
- 独立阅读页的系统返回键沿 WebView 历史返回，没有历史时返回首页。
- 状态栏、手势区域和刘海屏通过安全区变量处理，系统栏图标随深浅主题变化。

## 维护

**新增、修改和删除文章：正常部署 GitHub Pages 后，在应用中刷新即可，无需重新打包 APK。** 界面代码、原生功能、图标发生变化时，仍需执行 `npm run android:build` 并安装新版。

稳定数据接口为 `/post-index.json`（`{ version: 1, posts: [...] }`）和 `/post-content/<slug>.json`（`{ body: "..." }`），均由 Astro 构建生成。当前线上站点已有正文接口；在目录接口尚未部署时，应用会读取线上首页的 Astro 文章元数据作为兼容途径，仅解析数据、不执行远端脚本。目录接口随本次源码下一次 Pages 部署自动生成，届时应用会优先使用它。

下载有 8 秒超时，并请求重新验证 HTTP 缓存。同步失败或数据格式异常不会覆盖现有目录/正文缓存。断网只能阅读已经下载过的文章以及 APK 自带内容，图片和飞书正文不在离线正文缓存范围内。

`npm run android:sync` 只构建并同步网页；`npm run android:open` 使用本机 Android Studio 打开原生工程。应用图标来自 `public/favicon.png`，可用 `npm run android:icons` 重新生成。

原生工程 `android/` 和 Capacitor 配置应纳入版本控制；SDK、Gradle 缓存、构建产物、复制的网页资源以及签名密钥不应提交。

当前交付为 debug APK。若以后发布 Google Play，需另行设置正式签名、递增 `android/app/build.gradle` 中的 `versionCode`，生成 release AAB，并完成商店资料与审核。正式签名密钥应保存在仓库之外并单独备份。

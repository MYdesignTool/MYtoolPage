# MYtoolPage

MYdesignTool 的 After Effects 工具下载入口。静态站点，无构建步骤、后台服务或第三方字体依赖。

- GitHub Pages：Settings → Pages → Deploy from a branch → `main` → `/ (root)`。
- 部署后在仓库 Actions 中检查 `pages build and deployment`，再匿名打开站点，确认首页、样式、头图和工具入口都能访问。
- 页面与工具数据：`index.html`；样式：`style.css`；素材：`assets/`。
- 独立 JSX 小脚本放在 `scripts/`，在首页「AE 小脚本」分区添加卡片及相对下载链接，使用 `download` 属性。
- 项目下载按钮使用各项目的 `/releases/latest`，随 GitHub 标为 Latest 的稳定发布更新；不镜像安装包。
- Starfield 有正式安装包后，将其卡片从「开发中」改为「已发布」，并添加同样的 Latest 下载链接。
- 本地预览：在仓库根目录运行 `python -m http.server 8000`，打开 `http://localhost:8000/`。

首页插图为生成式图像，已裁切压缩为 WebP。

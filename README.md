# 中国时光机

全屏历史卫星影像地图，使用 React、TypeScript、Vite 和 OpenLayers。网站在浏览器中查询公开影像目录，按需加载单景真彩色瓦片，可纯静态部署到 GitHub Pages。

## 本地运行

使用 Node.js 22.12 或以上版本。

```bash
npm ci
npm run dev
```

访问终端显示的本地地址。打开「检索」，选择影像档案、UTC 拍摄日期和整景云量，再检索当前地图视野。点击影像行或时间轴日期切换影像，展开「当前影像」查看元数据。相同日期可能有多景，时间轴选择该日列表中的第一景。地图上的定位按钮可查看整景范围。初次打开会查询北京 2024 年 10 月的样例，之后移动地图或改动筛选条件可重新检索。

```bash
npm run build
npm run preview
```

构建结果在 `dist/`。Vite 使用相对资源路径，适用于 GitHub Pages 的仓库子路径。思源宋体使用本地托管的 Noto Serif SC 字体文件，许可随构建产物提供。界面按 Material Design 3 的颜色角色和交互状态组织，使用浅卡其 `#D8C7B5` 和范戴克棕 `#492D22`。

## GitHub Pages

目标仓库为 [tsfeng6/wayback-machine-cn](https://github.com/tsfeng6/wayback-machine-cn)。有发布意愿时，在仓库 Settings → Pages → Build and deployment → Source 中选择 GitHub Actions，并将项目源码提交到仓库根目录的 `main`。已有工作流会安装锁定依赖、执行类型检查与构建、上传 `dist/` 并发布。也可在 Actions 中手动运行。无需填写 API 密钥或配置站点后端。[GitHub Pages 官方说明](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)

## 数据源与实测

以下为 2026-11-28 的抽样。查询范围、上游收录和处理级别都会影响结果，目录声明的起始日期无法代表任一地区的最早可浏览日期。

| 来源 | 目录时间 | 中国样区观测 |
| --- | --- | --- |
| Microsoft Planetary Computer Landsat C2 L2 | 元数据起始 1982-08-22，终点开放 | 北京小样区在 1982–1983 年返回空结果，1984-04-17 查到一景。成都样区查到 1986-04-26，北京近期样区查到 2026-11-16。北京 1985、2024、2026 样景的真彩色瓦片均返回图像。 |
| Microsoft Planetary Computer Sentinel-2 L2A | 元数据起始 2015-06-27，终点开放 | 北京小样区通过升序查询找到 2015-08-07 的目录记录，2016、2024 样景验证了瓦片，北京近期样区查到 2026-11-27，乌鲁木齐样区查到 2026-10-01。 |
| USGS LandsatLook | `landsat-c2l2-sr` 元数据起始 1982-08-22 | 北京 2024 年查询返回 STAC 记录，但允许的跨域来源与 GitHub Pages 不匹配。抽测的 COG 地址返回 HTML，不是 TIFF Range 响应。站内提供官方 LandsatLook 入口。 |

- **跨域与读取**。使用 GitHub Pages 来源请求头测试了 Planetary Computer 的 STAC、TileJSON 和实际瓦片，抽样响应包含 `Access-Control-Allow-Origin: *`。Landsat 的未签名样本 COG 返回 409。两类影像各抽测一个资产，匿名 SAS 签名后，范围请求返回 206 和 1024 字节。应用直接使用公开渲染瓦片，COG 签名只是可行性验证。[Planetary Computer 文档](https://planetarycomputer.microsoft.com/docs/) · [SAS 访问说明](https://planetarycomputer.microsoft.com/docs/concepts/sas/) · [USGS STAC 说明](https://www.usgs.gov/landsat-missions/spatiotemporal-asset-catalog-stac)
- **检索边界**。两个集合当前必须分开查询。站点分别发送视野边界、含首尾日期的 UTC 区间和云量条件，每个集合按上游分页读取并合并排序。云量低于「不限」时，前端用元数据中的原始数值再次检查阈值。云量描述整景。时间轴反映已加载的拍摄日期。
- **署名与许可**。Landsat 数据由 USGS 提供，USGS 确认其 Landsat 数据属公开领域。Sentinel-2 依据 Copernicus 开放数据许可使用，地图会显示处理后影像的来源及拍摄年份。OpenStreetMap 作为定位底图，保留贡献者署名。匿名服务可能限流，发布后的容量和中国各地网络连通性需另行验证。[USGS Landsat 数据许可](https://www.usgs.gov/faqs/are-landsat-data-cloud-still-considered-be-within-public-domain) · [Copernicus 许可](https://ewds.climate.copernicus.eu/licences/ec-sentinel) · [OSM 瓦片使用政策](https://operations.osmfoundation.org/policies/tiles/)
- **MVP 范围**。站点覆盖两个目录中有数据的中国视野，按景浏览可用的 Level-2 真彩色产品。地点与日期的可用性以目录和瓦片服务为准。底图和瓦片依赖第三方服务。Pages 工作流已配置，远端部署尚未运行。

本地浏览器已验证仓库子路径加载、日期和整景云量检索、Landsat 与 Sentinel-2 切换、影像元数据、时间轴与分页。北京 1984–1985 年浏览器样例从首批 24 景加载到 48 景。

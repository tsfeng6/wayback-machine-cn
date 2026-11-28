# 中国时光机

全屏历史卫星影像地图，使用 React、TypeScript、Vite 和 OpenLayers。网站在浏览器中查询公开影像目录，按需加载选中影像的真彩色瓦片或 MSS GeoTIFF，可纯静态部署到 GitHub Pages。

## 本地运行

使用 Node.js 22.12 或以上版本。

```bash
npm ci
npm run dev
```

访问终端显示的本地地址。地图停稳后自动按当前视野查询，界面以距离地图中心最近的已知城镇作为区域提示。可用滚轮、双指手势、正负按钮或右侧滑杆缩放。在底部时间轴选择年份和季节，或打开「影像」调整档案和整景云量。每年提供夏季（6–8 月）和冬季（当年 12 月至次年 2 月）两个入口。每季最多显示一景，优先覆盖地图中心、云量较少的候选，旁边标注实际拍摄日期。展开「当前影像」查看元数据。全国全览用于导航，放大至城市或区域尺度后开始查询。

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
- **检索边界**。Planetary Computer 的两个集合分开查询。站点分别发送视野边界、含首尾日期的 UTC 区间和云量条件，每个集合先读取一页候选，必要时补查下一页。云量低于「不限」时，前端用元数据中的原始数值再次检查阈值。云量描述整景。时间轴每次只查询所选季节，不用其他季节影像填补空档。
- **署名与许可**。Landsat 数据由 USGS 提供，USGS 确认其 Landsat 数据属公开领域。Sentinel-2 依据 Copernicus 开放数据许可使用，地图会显示处理后影像的来源及拍摄年份。OpenStreetMap 作为定位底图，保留贡献者署名。匿名服务可能限流，发布后的容量和中国各地网络连通性需另行验证。[USGS Landsat 数据许可](https://www.usgs.gov/faqs/are-landsat-data-cloud-still-considered-be-within-public-domain) · [Copernicus 许可](https://ewds.climate.copernicus.eu/licences/ec-sentinel) · [OSM 瓦片使用政策](https://operations.osmfoundation.org/policies/tiles/)
- **MVP 范围**。按景浏览中国及周边区域可匹配的 Level-2 与早期 MSS 影像。实际覆盖以场景目录和资产服务为准。底图和影像依赖第三方服务。

本地浏览器已验证仓库子路径加载、日期和整景云量检索、Landsat 与 Sentinel-2 切换、影像元数据、时间轴与分页。北京 1984–1985 年浏览器样例从首批 24 景加载到 48 景。

## 城市识别和 1960 年档案

城镇名称来自 [Natural Earth 公共领域地点数据](https://www.naturalearthdata.com/downloads/10m-cultural-vectors/10m-populated-places/)，以地图中心附近的地点提示位置。数据库未收录的小地名显示「当前区域」，影像仍按实际视野检索。

[USGS Declassified Satellite Imagery 1](https://www.usgs.gov/centers/eros/science/usgs-eros-archive-declassified-data-declassified-satellite-imagery-1?qt-science_center_objects=0) 涵盖 1960–1972 年 CORONA 等解密档案。该集合使用的是 [EarthExplorer](https://earthexplorer.usgs.gov/) 中的 Declass 1 目录，本页单独提供入口。NASA CMR 的两个 CORONA 集合记录存在，抽测公开粒度检索均为零，未验证到可直接用于中国地图叠加的 1960 年公开瓦片。年份可从 1960 年选择，站内 Landsat 影像最早始于 1972 年。早于该时段的部分已知样景可在地图中预览。站内可叠加数据的实际起点取决于目录和视野。

「解密影像档案」中的少量区域样景来自 [SpaceFromSpace 公开地图索引](https://spacefromspace.com/declassified-map-search/)，例如 1961-12-12 罗布泊和 1967-09-20 北京。按年份和视野匹配。点击「在地图查看」叠加档案预览，保留原拍摄日期和外部来源链接，返回季节影像后继续按夏冬浏览。配准由 SpaceFromSpace 完成，授权为 CC BY 4.0，瓦片由 Soar 的公共图层提供。站内目前有四个已接入样景。

## Landsat 1–3 MSS

可分别从「影像档案」选择 Landsat 1、2、3 MSS，也可在「全部影像档案」中与后续影像一起浏览。日期、范围、整景云量和 USGS 场景编号来自 [Collection 2 Level-1 批量元数据](https://www.usgs.gov/landsat-missions/bulk-metadata-service)。按卫星、WRS 路径/行和拍摄日匹配 Google Cloud 公共镜像中的 Collection 1 红光波段，浏览器按字节范围读取已选 GeoTIFF，并使用影像内的坐标信息配准显示。影像呈灰度，60 米指产品像元间距。放大时保留原始像元边缘，超过原图比例会提示，并可一键回到原比例。视野匹配使用 USGS 场景外接矩形，实际覆盖以影像为准。云量未知的 MSS 场景仍会保留。

站内索引只收录中国及周边区域内已匹配到公共 B5 资产的场景。完整档案见 [USGS Landsat 1–5 MSS](https://www.usgs.gov/centers/eros/science/usgs-eros-archive-landsat-archives-landsat-1-5-multispectral-scanner)。仓库中的索引是元数据，GeoTIFF 不随站点发布。下载 USGS 的 `LANDSAT_MSS_C2_L1.csv.gz` 后，可在仓库根目录用 `python3 scripts/build-mss-index.py <CSV 路径>` 更新索引。

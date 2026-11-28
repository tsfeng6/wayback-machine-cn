import { useEffect, useRef, useState } from 'react'
import { Crosshair, Layers, Minus, Plus, Scan, Sun } from 'lucide-react'
import Map from 'ol/Map.js'
import View from 'ol/View.js'
import { Attribution, ScaleLine } from 'ol/control.js'
import TileLayer from 'ol/layer/Tile.js'
import type WebGLTileLayer from 'ol/layer/WebGLTile.js'
import type TileSource from 'ol/source/Tile.js'
import VectorLayer from 'ol/layer/Vector.js'
import VectorSource from 'ol/source/Vector.js'
import XYZ from 'ol/source/XYZ.js'
import GeoJSON from 'ol/format/GeoJSON.js'
import { defaults as defaultInteractions } from 'ol/interaction/defaults.js'
import { fromLonLat, get as getProjection, getPointResolution, toLonLat, transformExtent } from 'ol/proj.js'
import { Stroke, Style } from 'ol/style.js'
import { catalogs, isMssCollection, loadTileJson, mssPixelSizeMeters, requestError, type BBox, type Scene } from './catalog'
import { archiveLink, archiveTiles, type ArchiveExample } from './archive'
import type { Viewport } from './viewport'
import 'ol/ol.css'

const beijing = [116.40, 39.91]
const locations = [
  { name: '北京', center: beijing },
  { name: '上海', center: [121.47, 31.23] },
  { name: '广州', center: [113.26, 23.13] },
  { name: '成都', center: [104.07, 30.67] },
  { name: '乌鲁木齐', center: [87.62, 43.82] },
]

type Props = {
  scene: Scene | undefined
  archive?: ArchiveExample
  onViewport: (viewport: Viewport) => void
}

function currentBbox(map: Map): BBox {
  const extent = transformExtent(map.getView().calculateExtent(map.getSize()), 'EPSG:3857', 'EPSG:4326')
  return [
    Math.max(-180, extent[0]), Math.max(-85.05113, extent[1]),
    Math.min(180, extent[2]), Math.min(85.05113, extent[3]),
  ]
}

export function AtlasMap({ scene, archive, onViewport }: Props) {
  const target = useRef<HTMLDivElement>(null)
  const map = useRef<Map>(null)
  const imagery = useRef<TileLayer<XYZ>>(null)
  const mssImagery = useRef<WebGLTileLayer>(null)
  const footprints = useRef<VectorSource>(null)
  const base = useRef<TileLayer<XYZ>>(null)
  const [baseVisible, setBaseVisible] = useState(true)
  const [opacity, setOpacity] = useState(100)
  const [zoom, setZoom] = useState(10)
  const [tileState, setTileState] = useState('')
  const [retry, setRetry] = useState(0)
  const [baseError, setBaseError] = useState(false)

  useEffect(() => {
    if (!target.current) return
    const osm = new XYZ({
      url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
      crossOrigin: 'anonymous',
      maxZoom: 19,
      wrapX: false,
      attributions: '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a> 贡献者',
    })
    osm.on('tileloaderror', () => setBaseError(true))
    base.current = new TileLayer({ source: osm, className: 'ol-layer atlas-base' })
    imagery.current = new TileLayer<XYZ>({ cacheSize: 128 })
    footprints.current = new VectorSource({ wrapX: false })
    const outline = new VectorLayer({
      source: footprints.current,
      style: [
        new Style({ stroke: new Stroke({ color: '#492d22', width: 4, lineDash: [7, 5] }) }),
        new Style({ stroke: new Stroke({ color: '#d8c7b5', width: 2, lineDash: [7, 5] }) }),
      ],
    })
    const instance = new Map({
      target: target.current,
      layers: [base.current, imagery.current, outline],
      controls: [new Attribution({ collapsible: false }), new ScaleLine()],
      interactions: defaultInteractions({ mouseWheelZoom: true, pinchZoom: true, pinchRotate: false }),
      view: new View({
        center: fromLonLat(beijing), zoom: 10, minZoom: 3, maxZoom: 19,
        enableRotation: false, extent: getProjection('EPSG:3857')?.getExtent(),
      }),
    })
    map.current = instance
    const report = () => {
      const size = instance.getSize()
      const center = instance.getView().getCenter()
      if (!center || !size?.every(Boolean)) return
      const [longitude, latitude] = toLonLat(center)
      onViewport({ bounds: currentBbox(instance), longitude, latitude })
    }
    const updateZoom = () => setZoom(instance.getView().getZoom() ?? 10)
    instance.on('moveend', report)
    instance.getView().on('change:resolution', updateZoom)
    const observer = new ResizeObserver(() => {
      instance.updateSize()
      report()
    })
    observer.observe(target.current)
    report()
    return () => {
      observer.disconnect()
      instance.un('moveend', report)
      instance.getView().un('change:resolution', updateZoom)
      if (mssImagery.current) {
        instance.removeLayer(mssImagery.current)
        mssImagery.current.dispose()
        mssImagery.current = null
      }
      instance.dispose()
      map.current = null
    }
  }, [onViewport])

  useEffect(() => { base.current?.setVisible(baseVisible) }, [baseVisible])
  useEffect(() => {
    imagery.current?.setOpacity(opacity / 100)
    mssImagery.current?.setOpacity(opacity / 100)
  }, [opacity])

  useEffect(() => {
    const layer = imagery.current
    const source = footprints.current
    if (!layer || !source) return
    layer.setSource(null)
    layer.setExtent(undefined)
    mssImagery.current?.setSource(null)
    mssImagery.current?.setVisible(false)
    source.clear()
    setTileState('')
    if (!scene && !archive) return

    const geometry = scene?.geometry
      ? new GeoJSON().readGeometry(scene.geometry, { featureProjection: 'EPSG:3857' })
      : undefined
    if (geometry) {
      source.addFeatures(new GeoJSON().readFeatures(
        { type: 'Feature', geometry: scene?.geometry, properties: {} },
        { featureProjection: 'EPSG:3857' },
      ))
      layer.setExtent(geometry.getExtent())
    } else if (scene?.bbox?.length === 4) {
      layer.setExtent(transformExtent(scene.bbox, 'EPSG:4326', 'EPSG:3857'))
    }

    const controller = new AbortController()
    const { signal } = controller
    const fail = (error: unknown) => {
      if (!signal.aborted) setTileState(requestError(error))
    }
    const trackTiles = (tiles: TileSource) => {
      let pending = 0
      let failed = 0
      tiles.on('tileloadstart', () => {
        if (signal.aborted) return
        pending++
        setTileState('正在加载影像瓦片…')
      })
      const finish = (error: boolean) => {
        if (signal.aborted) return
        pending = Math.max(0, pending - 1)
        if (error) failed++
        if (!pending) {
          setTileState(failed ? '部分瓦片未能加载。' : '')
          failed = 0
        }
      }
      tiles.on('tileloadend', () => finish(false))
      tiles.on('tileloaderror', () => finish(true))
    }

    if (archive) {
      const extent = transformExtent(archive.bounds, 'EPSG:4326', 'EPSG:3857')
      layer.setExtent(extent)
      map.current?.getView().fit(extent, { padding: [85, 44, 120, 44], maxZoom: 14, duration: motionDuration(330) })
      setTileState('正在加载档案影像…')
      archiveTiles(archive, signal).then(({ url, minZoom }) => {
        if (signal.aborted) return
        const tiles = new XYZ({
          url, minZoom, maxZoom: 18, crossOrigin: 'anonymous', wrapX: false,
          attributions: 'USGS / NARA · <a href="' + archiveLink(archive) +
            '" target="_blank" rel="noopener noreferrer">SpaceFromSpace</a> · Soar · ' +
            '<a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener noreferrer">CC BY 4.0</a>',
        })
        trackTiles(tiles)
        layer.setSource(tiles)
        setTileState('')
      }).catch(fail)
      return () => controller.abort()
    }

    if (!scene) return
    if (isMssCollection(scene.collection)) {
      setTileState('正在读取 MSS 影像…')
      void import('./mssRaster').then(async ({ createMssLayer, createMssSource, waitForMssSource }) => {
        signal.throwIfAborted()
        const instance = map.current
        if (!instance) return
        const raster = createMssSource(scene.id, signal)
        await waitForMssSource(raster, AbortSignal.any([signal, AbortSignal.timeout(35000)]))
        signal.throwIfAborted()
        if (!mssImagery.current) {
          mssImagery.current = createMssLayer()
          instance.getLayers().insertAt(2, mssImagery.current)
        }
        trackTiles(raster)
        mssImagery.current.setOpacity(layer.getOpacity())
        mssImagery.current.setSource(raster)
        mssImagery.current.setVisible(true)
        setTileState('')
      }).catch(fail)
      return () => controller.abort()
    }

    setTileState('正在请求影像瓦片…')
    loadTileJson(scene, signal).then(tileJson => {
      if (signal.aborted) return
      const tiles = new XYZ({
        urls: tileJson.tiles,
        minZoom: tileJson.minzoom ?? 0,
        maxZoom: Math.min(tileJson.maxzoom ?? 19, 19),
        crossOrigin: 'anonymous',
        wrapX: false,
        attributions: (scene.collection === 'sentinel-2-l2a'
          ? 'Contains modified Copernicus Sentinel data ' + scene.properties.datetime.slice(0, 4)
          : catalogs['landsat-c2-l2'].credit) + ' · Microsoft Planetary Computer',
      })
      trackTiles(tiles)
      layer.setSource(tiles)
      setTileState('')
    }).catch(fail)
    return () => controller.abort()
  }, [scene, archive, retry])

  function motionDuration(duration: number) {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : duration
  }

  function move(center: number[], nextZoom: number) {
    map.current?.getView().animate({ center: fromLonLat(center), zoom: nextZoom, duration: motionDuration(330) })
  }

  function fitScene() {
    const raster = mssImagery.current?.getSource()
    const rasterProjection = raster?.getProjection()
    const rasterExtent = raster?.getTileGrid()?.getExtent()
    const extent = rasterExtent && rasterProjection
      ? transformExtent(rasterExtent, rasterProjection, 'EPSG:3857')
      : imagery.current?.getExtent()
    if (extent?.every(Number.isFinite)) {
      map.current?.getView().fit(extent, { padding: [85, 44, 150, 44], maxZoom: 15, duration: motionDuration(330) })
    }
  }

  function changeZoom(delta: number) {
    const view = map.current?.getView()
    if (view) view.animate({ zoom: view.getConstrainedZoom((view.getZoom() ?? 10) + delta), duration: motionDuration(200) })
  }

  const view = map.current?.getView()
  const center = view?.getCenter()
  const resolution = view?.getResolution()
  const nativeResolution = view && center
    ? mssPixelSizeMeters / getPointResolution(view.getProjection(), 1, center, 'm')
    : undefined
  const enlargedMss = Boolean(scene && isMssCollection(scene.collection) &&
    resolution && nativeResolution && resolution < nativeResolution * 0.99)
  const busy = tileState.startsWith('正在')
  return (
    <>
      <div className="map-target" tabIndex={0} aria-label="卫星影像地图，可拖动、缩放或用方向键移动" ref={target} />
      <div className="map-top">
        <label className="map-location">
          <Crosshair size={16} aria-hidden="true" />
          <select aria-label="跳转到城市" value="" onChange={event => {
            const location = locations.find(item => item.name === event.target.value)
            if (location) move(location.center, 10)
          }}>
            <option value="" disabled>城市</option>
            {locations.map(location => <option key={location.name}>{location.name}</option>)}
          </select>
        </label>
        <button className="map-pill state-control" onClick={() => move([104.2, 35.8], 4.5)}>全览</button>
      </div>
      <div className="map-tools">
        <div className="map-controls zoom-controls">
          <button className="state-control" title="放大" aria-label="放大" onClick={() => changeZoom(1)}><Plus size={18} /></button>
          <input className="map-zoom" type="range" min="3" max="19" step="any" value={zoom}
            aria-label="地图缩放" aria-valuetext={zoom.toFixed(1) + ' 级'}
            onChange={event => map.current?.getView().setZoom(Number(event.currentTarget.value))}
            onKeyDown={event => {
              const increase = event.key === 'ArrowUp' || event.key === 'ArrowRight'
              const decrease = event.key === 'ArrowDown' || event.key === 'ArrowLeft'
              if (!increase && !decrease) return
              event.preventDefault()
              changeZoom(increase ? 1 : -1)
            }} />
          <button className="state-control" title="缩小" aria-label="缩小" onClick={() => changeZoom(-1)}><Minus size={18} /></button>
        </div>
        <div className="map-controls">
          <button className="state-control" title="定位到影像" aria-label="定位到影像" onClick={fitScene} disabled={!archive && !scene?.geometry && !scene?.bbox}><Scan size={18} /></button>
          <button className="state-control" title="切换底图" aria-label="切换底图" aria-pressed={baseVisible} onClick={() => setBaseVisible(value => !value)}><Layers size={18} /></button>
        </div>
      </div>
      {(scene || archive) && <label className="map-opacity">
        <Sun size={15} aria-hidden="true" />
        <input aria-label="影像透明度" type="range" min="0" max="100" value={100 - opacity} onChange={event => setOpacity(100 - Number(event.target.value))} />
        <output>{100 - opacity}%</output>
      </label>}
      {enlargedMss && !tileState && !(baseError && baseVisible) && <div className="map-message">
        <span>MSS {mssPixelSizeMeters} 米/像元 · 已超原图比例</span>
        <button className="state-control" onClick={() => {
          if (nativeResolution) view?.animate({ resolution: nativeResolution, duration: motionDuration(200) })
        }}>回到原比例</button>
      </div>}
      {(tileState || (baseError && baseVisible)) && <div className="map-message" role="status">
        {tileState || '底图部分瓦片未能加载。'}
        {tileState && !busy && <button className="state-control" onClick={() => setRetry(value => value + 1)}>重试影像</button>}
      </div>}
    </>
  )
}

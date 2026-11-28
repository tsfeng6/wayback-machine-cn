import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { CalendarDays, Check, ChevronDown, ChevronLeft, ChevronRight, Cloud, ExternalLink, Globe2, Satellite, SlidersHorizontal } from 'lucide-react'
import { AtlasMap } from './AtlasMap'
import { archiveExamples, archiveLink, type ArchiveExample } from './archive'
import { catalogs, coronaEnd, earthExplorer, cloudLabel, isMssCollection, mssCatalogs, itemUrl,
  platformLabel, previewUrl, requestError, usgs, utcToday, type Filters, type Scene } from './catalog'
import { firstYear, initialPeriod, loadSeason, meetsViewport, seasonDates, seasonNames, type SeasonSelection } from './seasons'
import { isLocalView, sameViewport, viewportLabel, type Viewport } from './viewport'

function Timeline({ period, lastYear, onChange, status, scene }: {
  period: SeasonSelection
  lastYear: number
  onChange: (period: SeasonSelection) => void
  status: string
  scene?: Scene
}) {
  const { year, season } = period
  const years = Array.from({ length: lastYear - firstYear + 1 }, (_, index) => lastYear - index)
  return (
    <section className="timeline" aria-label="季节时间轴">
      <div className="timeline-controls">
        <CalendarDays className="timeline-icon" size={17} aria-hidden="true" />
        <button className="timeline-step state-control" aria-label="上一年" disabled={year <= firstYear} onClick={() => onChange({ year: year - 1, season })}><ChevronLeft size={17} /></button>
        <select className="timeline-year" aria-label="影像年份" value={year} onChange={event => onChange({ year: Number(event.currentTarget.value), season })}>
          {years.map(value => <option key={value} value={value}>{value} 年</option>)}
        </select>
        <button className="timeline-step state-control" aria-label="下一年" disabled={year >= lastYear} onClick={() => onChange({ year: year + 1, season })}><ChevronRight size={17} /></button>
        <div className="timeline-seasons" role="group" aria-label="选择季节">
          {(['summer', 'winter'] as const).map(value => (
            <button key={value} className="season state-control" aria-pressed={season === value} onClick={() => onChange({ year, season: value })}>
              {season === value && <Check className="season-check" size={14} aria-hidden="true" />}
              {seasonNames[value]}
            </button>
          ))}
        </div>
      </div>
      <div className="timeline-status" role="status">
        {scene ? <time dateTime={scene.properties.datetime}>{scene.properties.datetime.slice(0, 10)}</time> : status}
      </div>
    </section>
  )
}

function SceneDetails({ scene }: { scene: Scene }) {
  const properties = scene.properties
  const date = new Date(properties.datetime)
  const footprintId = properties['s2:mgrs_tile'] ?? (
    properties['landsat:wrs_path'] && properties['landsat:wrs_row']
      ? properties['landsat:wrs_path'] + ' / ' + properties['landsat:wrs_row']
      : undefined
  )
  const preview = previewUrl(scene)
  return (
    <details className="scene-details">
      <summary>当前影像 · {platformLabel(scene)}</summary>
      <dl>
        <div><dt>传感器平台</dt><dd>{platformLabel(scene)}</dd></div>
        <div><dt>{isMssCollection(scene.collection) ? '像元间距' : '真彩色分辨率'}</dt><dd>{catalogs[scene.collection].resolution}</dd></div>
        {isMssCollection(scene.collection) && <div><dt>显示方式</dt><dd>红光波段灰度</dd></div>}
        <div><dt>拍摄时间 UTC</dt><dd><time dateTime={properties.datetime}>{properties.datetime.length > 10 && Number.isFinite(date.valueOf()) ? date.toISOString().slice(0, 19).replace('T', ' ') : properties.datetime}</time></dd></div>
        <div><dt>整景云量</dt><dd>{cloudLabel(scene)}</dd></div>
        {footprintId && <div><dt>网格 / 轨道</dt><dd>{footprintId}</dd></div>}
      </dl>
      <p className="scene-id" title={scene.id}>{scene.id}</p>
      <div className="detail-links">
        <a href={itemUrl(scene)} target="_blank" rel="noreferrer">{isMssCollection(scene.collection) ? 'USGS 元数据' : 'STAC 元数据'} <ExternalLink size={12} /></a>
        {preview && <a href={preview} target="_blank" rel="noreferrer">整景预览 <ExternalLink size={12} /></a>}
      </div>
    </details>
  )
}

export default function App() {
  const [panelOpen, setPanelOpen] = useState(false)
  const today = utcToday()
  const [period, setPeriod] = useState(() => initialPeriod(today))
  const [activeArchive, setActiveArchive] = useState<ArchiveExample>()
  function changePeriod(next: SeasonSelection) {
    setActiveArchive(undefined)
    setPeriod(next)
  }
  const [collection, setCollection] = useState<Filters['collection']>('all')
  const [cloud, setCloud] = useState(30)
  const [viewport, setViewport] = useState<Viewport>()
  const [pending, setPending] = useState(false)
  const [result, setResult] = useState<{ filters: Filters; scene?: Scene; errors: string[] }>()
  const [retry, setRetry] = useState(0)
  const panelToggle = useRef<HTMLButtonElement>(null)

  const dates = seasonDates(period)
  const { start } = dates
  const end = dates.end > today ? today : dates.end
  const filters = useMemo<Filters>(() => ({ collection, start, end, cloud, order: 'newest' }), [collection, start, end, cloud])
  const localView = Boolean(viewport && isLocalView(viewport))
  const place = viewport && localView ? viewportLabel(viewport) : ''
  const minDate = catalogs[collection === 'all' ? 'landsat-mss-1' : collection].minDate
  const archiveInRange = collection === 'all' && String(period.year) + '-01-01' <= coronaEnd
  const earlyOnly = end < minDate
  const future = start > today
  const earlyScenes = archiveInRange && viewport && localView
    ? archiveExamples({ start: period.year + '-01-01', end: period.year + '-12-31' }, viewport.bounds) : []
  const selected = localView && result?.filters === filters && result.scene && viewport &&
    meetsViewport(result.scene, viewport.bounds) ? result.scene : undefined
  const errors = result?.filters === filters ? result.errors : []
  const status = future ? '该季尚未开始' : !viewport ? '正在定位地图…' :
    !localView ? '放大地图以查看影像' : pending ? '正在查找影像…' :
      earlyOnly ? '该季无站内影像' : errors.length ? '查找失败，请重试' : '没有符合条件的影像'
  const onViewport = useCallback((next: Viewport) => {
    setViewport(previous => previous && sameViewport(previous, next) ? previous : next)
  }, [])

  useEffect(() => {
    if (!viewport || !localView || future || earlyOnly) {
      setPending(false)
      setResult(undefined)
      return
    }

    const controller = new AbortController()
    const { signal } = controller
    setPending(true)
    const timer = window.setTimeout(() => {
      loadSeason(filters, viewport, signal).then(data => {
        if (!signal.aborted) setResult({ filters, ...data })
      }).catch(error => {
        if (!signal.aborted) setResult({ filters, errors: [requestError(error)] })
      }).finally(() => {
        if (!signal.aborted) setPending(false)
      })
    }, 550)
    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [viewport, localView, future, earlyOnly, filters, retry])

  return (
    <div className="app">
      <main className="workspace">
        <div className="dock">
          <header className="topbar">
            <div className="brand-symbol" aria-hidden="true"><Globe2 size={21} strokeWidth={1.5} /></div>
            <div className="brand-title">
              <h1>中国时光机</h1>
              {place && <p>{place}</p>}
            </div>
            <button className="panel-toggle state-control" ref={panelToggle} aria-expanded={panelOpen} aria-controls="search-panel" onClick={() => setPanelOpen(open => !open)}>
              <SlidersHorizontal size={16} /> 影像 <ChevronDown size={14} />
            </button>
          </header>
          <aside id="search-panel" className="sidebar" aria-label="影像筛选" hidden={!panelOpen} onKeyDown={event => {
            if (event.key !== 'Escape' || event.defaultPrevented) return
            event.preventDefault()
            setPanelOpen(false)
            panelToggle.current?.focus()
          }}>
            <div className="filters">
              <label className="outlined-field">
                <span className="outlined-field-label">影像档案</span>
                <select value={collection} onChange={event => {
                  setActiveArchive(undefined)
                  setCollection(event.currentTarget.value as Filters['collection'])
                }}>
                  <option value="all">全部影像档案</option>
                  {Object.entries(mssCatalogs).map(([key, catalog]) => <option key={key} value={key}>{catalog.name}</option>)}
                  <option value="landsat-c2-l2">Landsat Collection 2 Level-2</option>
                  <option value="sentinel-2-l2a">Sentinel-2 L2A</option>
                </select>
              </label>
              <p className="season-note">夏季 6–8 月 · 冬季 12 月至次年 2 月</p>
              <label className="cloud-filter">
                <span><Cloud size={16} /> 整景云量</span>
                <output>{cloud === 100 ? '不限' : cloud + '%'}</output>
                <input aria-label="最大整景云量" type="range" min="0" max="100" value={cloud} onChange={event => setCloud(Number(event.currentTarget.value))} />
              </label>
              {(collection === 'all' || isMssCollection(collection)) && cloud < 100 &&
                <p className="filter-note">保留云量未知的早期 MSS 影像</p>}
            </div>

            {archiveInRange && <div className="archive">
              <a href={earthExplorer} target="_blank" rel="noreferrer">1960–1972 解密影像档案 <ExternalLink size={12} /></a>
              {earlyScenes.length > 0 && <ul aria-label="当前视野的外部解密影像样景">
                {earlyScenes.map(example => <li key={example.listingId}>
                  <button type="button" className="archive-preview state-control" onClick={() => {
                    setActiveArchive(example)
                    setPanelOpen(false)
                    panelToggle.current?.focus()
                  }}>
                    <time dateTime={example.date}>{example.date}</time> {example.place} · 在地图查看
                  </button>
                  <a className="archive-source-link" aria-label={example.place + '来源档案'} href={archiveLink(example)} target="_blank" rel="noreferrer"><ExternalLink size={14} /></a>
                </li>)}
              </ul>}
              {earlyOnly && <p>该季早于站内 Landsat 档案。已配准的解密样景可单独预览。</p>}
            </div>}

            <section className="result-panel" aria-label="季节影像" aria-busy={pending}>
              {pending && <div className="search-progress" aria-hidden="true" />}
              <div className="result-heading">
                <h2>{period.year} 年{seasonNames[period.season]}</h2>
                <a href={usgs} target="_blank" rel="noreferrer">USGS <ExternalLink size={12} /></a>
              </div>
              <div className="results">
                {selected ? (
                  <div className="result-row">
                    <span className="scene-icon"><Satellite size={17} strokeWidth={1.5} /></span>
                    <span className="result-desc"><time dateTime={selected.properties.datetime}>{selected.properties.datetime.slice(0, 10)}</time><span>{platformLabel(selected)}</span></span>
                    <span className="result-cloud"><Cloud size={14} />{cloudLabel(selected)}</span>
                  </div>
                ) : <p className="empty">{status}</p>}
                {!pending && errors.length > 0 && <>
                  <div className="error" role="alert">{errors.map(error => <p key={error}>{error}</p>)}</div>
                  <button className="more state-control" onClick={() => setRetry(value => value + 1)}>重试</button>
                </>}
              </div>
            </section>
            {selected && <SceneDetails scene={selected} />}
          </aside>
        </div>

        <section className="map-shell" aria-label="历史地图与时间轴">
          <AtlasMap scene={activeArchive ? undefined : selected} archive={activeArchive} onViewport={onViewport} />
          {activeArchive && <div className="archive-banner">
            <span>档案 · {activeArchive.place} <time dateTime={activeArchive.date}>{activeArchive.date}</time></span>
            <button className="state-control" onClick={() => setActiveArchive(undefined)}>返回季节影像</button>
          </div>}
          <Timeline period={period} lastYear={Number(today.slice(0, 4))} onChange={changePeriod}
            status={activeArchive ? '档案预览中' : status} scene={activeArchive ? undefined : selected} />
        </section>
      </main>
    </div>
  )
}

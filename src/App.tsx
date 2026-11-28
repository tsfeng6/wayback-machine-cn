import { useCallback, useEffect, useRef, useState } from 'react'
import { CalendarDays, Check, ChevronDown, ChevronLeft, ChevronRight, Cloud, ExternalLink, Globe2, Satellite, SlidersHorizontal } from 'lucide-react'
import { AtlasMap } from './AtlasMap'
import { archiveExamples } from './archive'
import { archiveStart, catalogs, coronaEnd, earthExplorer, cloudLabel, isMssCollection, mssCatalogs, itemUrl, loadPage, platformLabel, previewUrl, requestError, sceneKey, searchCursors, usgs, utcToday, type Cursor, type Filters, type Scene } from './catalog'
import { isLocalView, sameViewport, viewportLabel, type Viewport } from './viewport'

function initialFilters(): Filters {
  return { collection: 'all', start: archiveStart, end: utcToday(), cloud: 30, order: 'newest' }
}

function Timeline({ scenes, selected, onSelect, emptyText }: {
  scenes: Scene[]
  selected?: Scene
  onSelect: (scene: Scene) => void
  emptyText: string
}) {
  const strip = useRef<HTMLDivElement>(null)
  const active = useRef<HTMLButtonElement>(null)
  const groups = new Map<string, Scene[]>()
  for (const scene of scenes) {
    const date = scene.properties.datetime.slice(0, 10)
    const group = groups.get(date)
    if (group) group.push(scene)
    else groups.set(date, [scene])
  }
  const dates = [...groups.keys()].sort()
  const selectedDay = selected?.properties.datetime.slice(0, 10)
  const position = selectedDay ? dates.indexOf(selectedDay) : -1
  useEffect(() => {
    const container = strip.current
    const button = active.current
    if (!container || !button) return
    const distance = button.getBoundingClientRect().left - container.getBoundingClientRect().left
    if (distance < 0 || distance + button.offsetWidth > container.clientWidth) {
      container.scrollLeft += distance - (container.clientWidth - button.offsetWidth) / 2
    }
  }, [selectedDay, position, dates.length])

  function selectDate(date: string) {
    const first = groups.get(date)?.[0]
    if (first) onSelect(first)
  }

  return (
    <section className="timeline" aria-label="拍摄时间轴">
      <CalendarDays className="timeline-icon" size={17} aria-hidden="true" />
      <button className="timeline-step state-control" aria-label="上一个拍摄日" disabled={position <= 0} onClick={() => selectDate(dates[position - 1])}><ChevronLeft size={17} /></button>
      <div className="timeline-strip" ref={strip}>
        {dates.length ? dates.map(date => (
          <button key={date} ref={date === selectedDay ? active : undefined} aria-pressed={date === selectedDay} title={date + ' · ' + groups.get(date)?.length + ' 景'}
            className="day state-control" onClick={() => selectDate(date)}>
            {date === selectedDay && <Check size={14} aria-hidden="true" />}
            <time dateTime={date}>{date}</time>
          </button>
        )) : <p role="status">{emptyText}</p>}
      </div>
      <button className="timeline-step state-control" aria-label="下一个拍摄日" disabled={position < 0 || position >= dates.length - 1} onClick={() => selectDate(dates[position + 1])}><ChevronRight size={17} /></button>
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
  const [filters, setFilters] = useState<Filters>(initialFilters)
  const [viewport, setViewport] = useState<Viewport>()
  const [scenes, setScenes] = useState<Scene[]>([])
  const [selectedKey, setSelectedKey] = useState<string>()
  const [pending, setPending] = useState(false)
  const [cursors, setCursors] = useState<Cursor[]>([])
  const [errors, setErrors] = useState<string[]>([])
  const request = useRef<AbortController>(null)
  const selectedRow = useRef<HTMLButtonElement>(null)
  const results = useRef<HTMLDivElement>(null)
  const panelToggle = useRef<HTMLButtonElement>(null)
  const selected = scenes.find(scene => sceneKey(scene) === selectedKey)
  const selectedScene = useRef<Scene>(undefined)
  const lastFilters = useRef<Filters>(undefined)

  useEffect(() => { selectedScene.current = selected }, [selected])
  const today = utcToday()
  const validDates = Boolean(filters.start && filters.end && filters.start >= archiveStart &&
    filters.start <= filters.end && filters.end <= today)
  const filterError = validDates ? '' : '请输入有效日期，开始日期须早于或等于结束日期。'
  const localView = Boolean(viewport && isLocalView(viewport))
  const place = viewport && localView ? viewportLabel(viewport) : ''
  const minDate = catalogs[filters.collection === 'all' ? 'landsat-mss-1' : filters.collection].minDate
  const archiveInRange = filters.collection === 'all' && validDates && filters.start <= coronaEnd
  const earlyOnly = validDates && filters.end < minDate
  const earlyScenes = archiveInRange && viewport && localView ? archiveExamples(filters, viewport.bounds) : []
  const onViewport = useCallback((next: Viewport) => {
    setViewport(previous => previous && sameViewport(previous, next) ? previous : next)
  }, [])

  const runSearch = useCallback(async (
    next: Cursor[], previous: Scene[], view: Viewport, order: Filters['order'], preserveSelection = false,
  ) => {
    request.current?.abort()
    const controller = new AbortController()
    request.current = controller
    setPending(true)
    setErrors([])
    setCursors([])
    const settled = await Promise.allSettled(next.map(cursor => loadPage(cursor, controller.signal)))
    if (controller.signal.aborted) return
    const merged = new Map(previous.map(scene => [sceneKey(scene), scene]))
    const messages: string[] = []
    const upcoming: Cursor[] = []
    settled.forEach((result, index) => {
      const cursor = next[index]
      if (result.status === 'rejected') {
        messages.push(catalogs[cursor.collection].name + '：' + requestError(result.reason))
        upcoming.push(cursor)
        return
      }
      for (const scene of result.value.scenes) if (!merged.has(sceneKey(scene))) merged.set(sceneKey(scene), scene)
      if (result.value.cursor) upcoming.push(result.value.cursor)
    })
    const direction = order === 'oldest' ? 1 : -1
    const ordered = [...merged.values()].sort((a, b) =>
      direction * (Date.parse(a.properties.datetime) - Date.parse(b.properties.datetime)))
    setScenes(ordered)
    setSelectedKey(key => {
      if (preserveSelection && key && merged.has(key)) return key
      const { longitude, latitude } = view
      const nearCenter = ordered.find(scene => {
        const box = scene.bbox
        return box && box[0] <= longitude && box[2] >= longitude && box[1] <= latitude && box[3] >= latitude
      })
      const preferred = order === 'oldest' ? ordered[0] : (nearCenter ?? ordered[0])
      return preferred ? sceneKey(preferred) : undefined
    })
    setCursors(upcoming)
    setErrors(messages)
    setPending(false)
  }, [])

  useEffect(() => {
    request.current?.abort()
    setCursors([])
    setErrors([])
    const next = viewport && localView && validDates ? searchCursors(filters, viewport.bounds) : []
    if (!viewport || !next.length) {
      setPending(false)
      setScenes([])
      setSelectedKey(undefined)
      return
    }

    setPending(true)
    const timer = window.setTimeout(() => {
      const active = selectedScene.current
      const box = active?.bbox
      const [west, south, east, north] = viewport.bounds
      const keep = lastFilters.current === filters && active && box &&
        box[0] <= east && box[1] <= north && box[2] >= west && box[3] >= south
      lastFilters.current = filters
      void runSearch(next, keep ? [active] : [], viewport, filters.order, Boolean(keep))
    }, 550)
    return () => window.clearTimeout(timer)
  }, [viewport, localView, validDates, filters, runSearch])

  useEffect(() => () => request.current?.abort(), [])

  useEffect(() => {
    const container = results.current
    const row = selectedRow.current
    if (!container || !row) return
    const offset = row.getBoundingClientRect().top - container.getBoundingClientRect().top
    if (offset < 0 || offset + row.offsetHeight > container.clientHeight) {
      container.scrollTop += offset - (container.clientHeight - row.offsetHeight) / 2
    }
  }, [selectedKey, panelOpen])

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
                <select value={filters.collection} onChange={event => {
                  const collection = event.currentTarget.value as Filters['collection']
                  setFilters(previous => ({ ...previous, collection }))
                }}>
                  <option value="all">全部影像档案</option>
                  {Object.entries(mssCatalogs).map(([key, catalog]) => <option key={key} value={key}>{catalog.name}</option>)}
                  <option value="landsat-c2-l2">Landsat Collection 2 Level-2</option>
                  <option value="sentinel-2-l2a">Sentinel-2 L2A</option>
                </select>
              </label>
              <fieldset>
                <legend className="date-label">
                  <span>拍摄日期</span> <span>UTC · 1960 起</span>
                </legend>
                <div className="date-fields">
                  <label className="outlined-field">
                    <span className="outlined-field-label">开始日期</span>
                    <input type="date" min={archiveStart} max={today} value={filters.start} required
                      aria-invalid={Boolean(filterError)} aria-describedby={filterError ? 'filter-error' : undefined}
                      onInput={event => {
                        const start = event.currentTarget.value
                        setFilters(previous => ({ ...previous, start }))
                      }} />
                  </label>
                  <label className="outlined-field">
                    <span className="outlined-field-label">结束日期</span>
                    <input type="date" min={archiveStart} max={today} value={filters.end} required
                      aria-invalid={Boolean(filterError)} aria-describedby={filterError ? 'filter-error' : undefined}
                      onInput={event => {
                        const end = event.currentTarget.value
                        setFilters(previous => ({ ...previous, end }))
                      }} />
                  </label>
                </div>
              </fieldset>
              <label className="cloud-filter">
                <span><Cloud size={16} /> 整景云量</span>
                <output>{filters.cloud === 100 ? '不限' : filters.cloud + '%'}</output>
                <input aria-label="最大整景云量" type="range" min="0" max="100" value={filters.cloud} onChange={event => {
                    const cloud = Number(event.currentTarget.value)
                    setFilters(previous => ({ ...previous, cloud }))
                  }} />
              </label>
              {(filters.collection === 'all' || isMssCollection(filters.collection)) && filters.cloud < 100 &&
                <p className="filter-note">保留云量未知的早期 MSS 影像</p>}
              <label className="outlined-field">
                <span className="outlined-field-label">排序</span>
                <select value={filters.order} onChange={event => {
                  const order = event.currentTarget.value as Filters['order']
                  setFilters(previous => ({ ...previous, order }))
                }}>
                  <option value="newest">最新优先</option>
                  <option value="oldest">最早优先</option>
                </select>
              </label>
              {filterError && <p className="error" id="filter-error" role="alert">{filterError}</p>}
            </div>

            {archiveInRange && <div className="archive">
              <a href={earthExplorer} target="_blank" rel="noreferrer">1960–1972 解密影像档案 <ExternalLink size={12} /></a>
              {earlyScenes.length > 0 && <ul aria-label="当前视野的解密影像样景">
                {earlyScenes.map(example => <li key={example.href}>
                  <a href={example.href} target="_blank" rel="noreferrer">
                    <time dateTime={example.date}>{example.date}</time> {example.place} <ExternalLink size={12} />
                  </a>
                </li>)}
              </ul>}
              {filters.end < minDate && <p>官方档案可在 EarthExplorer 的 Declass 1 中浏览。样景链接在外部地图打开。</p>}
            </div>}

            <section className="result-panel" aria-label="检索结果" aria-busy={pending}>
              {pending && <div className="search-progress" aria-hidden="true" />}
              <div className="result-heading"><h2>{place || '影像'} <span>{pending ? '更新中' : scenes.length + ' 景'}</span></h2><a href={usgs} target="_blank" rel="noreferrer">USGS <ExternalLink size={12} /></a></div>
              <div className="results" ref={results}>
                {errors.length > 0 && <div className="error" role="alert">{errors.map(error => <p key={error}>{error}</p>)}</div>}
                {pending && !scenes.length && <p className="empty" role="status">正在自动查找影像…</p>}
                {!pending && !scenes.length && !errors.length && validDates && <p className="empty">
                  {!localView ? '放大到城市附近，自动查找影像。' : earlyOnly ? '该时段无站内瓦片。' : '没有符合条件的影像。'}
                </p>}
                {scenes.map(scene => {
                  const key = sceneKey(scene)
                  return (
                    <button key={key} ref={selectedKey === key ? selectedRow : undefined} className="result-row state-control" aria-pressed={selectedKey === key} onClick={() => setSelectedKey(key)}>
                      <span className="scene-icon"><Satellite size={17} strokeWidth={1.5} /></span>
                      <span className="result-desc"><time dateTime={scene.properties.datetime}>{scene.properties.datetime.slice(0, 10)}</time><span>{platformLabel(scene)}</span></span>
                      <span className="result-cloud"><Cloud size={14} />{cloudLabel(scene)}</span>
                    </button>
                  )
                })}
                {pending && scenes.length > 0 && <p className="empty" role="status">加载中…</p>}
                {viewport && cursors.length > 0 && <button className="more state-control" onClick={() =>
                  void runSearch(cursors, scenes, viewport, filters.order, true)
                }>{errors.length ? '重试 / 继续加载' : '加载更多影像'}</button>}
              </div>
            </section>
            {selected && <SceneDetails scene={selected} />}
          </aside>
        </div>

        <section className="map-shell" aria-label="历史地图与时间轴">
          <AtlasMap scene={selected} onViewport={onViewport} />
          <Timeline scenes={scenes} selected={selected} onSelect={scene => setSelectedKey(sceneKey(scene))}
            emptyText={pending || !viewport ? '正在查找影像…' : !validDates ? '请选择有效日期' :
              !localView ? '放大地图以查看影像' : errors.length ? '查找失败，请重试' : '暂无拍摄日期'} />
        </section>
      </main>
    </div>
  )
}

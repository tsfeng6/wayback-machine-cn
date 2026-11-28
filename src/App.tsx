import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { CalendarDays, Check, ChevronDown, ChevronLeft, ChevronRight, Cloud, ExternalLink, Globe2, Satellite, Search } from 'lucide-react'
import { AtlasMap } from './AtlasMap'
import { catalogs, cloudLabel, itemUrl, loadPage, platformLabel, previewUrl, requestError, sceneKey, searchCursors, usgs, utcToday, type BBox, type Cursor, type Filters, type Scene } from './catalog'

const initial: Filters = { collection: 'all', start: '2024-10-01', end: '2024-10-31', cloud: 30 }

function sameView(a: BBox, b: BBox) {
  return a.every((value, index) => Math.abs(value - b[index]) < 0.0001)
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
        <div><dt>真彩色分辨率</dt><dd>{catalogs[scene.collection].resolution}</dd></div>
        <div><dt>拍摄时间 UTC</dt><dd><time dateTime={properties.datetime}>{Number.isFinite(date.valueOf()) ? date.toISOString().slice(0, 19).replace('T', ' ') : properties.datetime}</time></dd></div>
        <div><dt>整景云量</dt><dd>{cloudLabel(scene)}</dd></div>
        {footprintId && <div><dt>网格 / 轨道</dt><dd>{footprintId}</dd></div>}
      </dl>
      <p className="scene-id" title={scene.id}>{scene.id}</p>
      <div className="detail-links">
        <a href={itemUrl(scene)} target="_blank" rel="noreferrer">STAC 元数据 <ExternalLink size={12} /></a>
        {preview && <a href={preview} target="_blank" rel="noreferrer">整景预览 <ExternalLink size={12} /></a>}
      </div>
    </details>
  )
}

export default function App() {
  const [panelOpen, setPanelOpen] = useState(false)
  const [filters, setFilters] = useState<Filters>(initial)
  const [bounds, setBounds] = useState<BBox>()
  const [searched, setSearched] = useState<{ bounds: BBox; filters: Filters }>()
  const [scenes, setScenes] = useState<Scene[]>([])
  const [selectedKey, setSelectedKey] = useState<string>()
  const [pending, setPending] = useState(false)
  const [cursors, setCursors] = useState<Cursor[]>([])
  const [errors, setErrors] = useState<string[]>([])
  const [filterError, setFilterError] = useState('')
  const request = useRef<AbortController>(null)
  const didStart = useRef(false)
  const selectedRow = useRef<HTMLButtonElement>(null)
  const results = useRef<HTMLDivElement>(null)
  const panelToggle = useRef<HTMLButtonElement>(null)
  const selected = scenes.find(scene => sceneKey(scene) === selectedKey)
  const dirty = Boolean(searched && bounds && (!sameView(bounds, searched.bounds) ||
    filters.collection !== searched.filters.collection || filters.start !== searched.filters.start ||
    filters.end !== searched.filters.end || filters.cloud !== searched.filters.cloud))
  const onBounds = useCallback((next: BBox) => {
    setBounds(previous => previous && sameView(previous, next) ? previous : next)
  }, [])

  const runSearch = useCallback(async (next: Cursor[], previous: Scene[], initialSelectionBounds?: BBox) => {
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
    const ordered = [...merged.values()].sort((a, b) => Date.parse(b.properties.datetime) - Date.parse(a.properties.datetime))
    setScenes(ordered)
    setSelectedKey(key => {
      if (key && merged.has(key)) return key
      if (initialSelectionBounds) {
        const [west, south, east, north] = initialSelectionBounds
        const x = (west + east) / 2
        const y = (south + north) / 2
        const nearCenter = ordered.find(scene => {
          const box = scene.bbox
          return box && box[0] < x && box[2] > x && box[1] < y && box[3] > y
        })
        if (nearCenter) return sceneKey(nearCenter)
      }
      return ordered.length ? sceneKey(ordered[0]) : undefined
    })
    setCursors(upcoming)
    setErrors(messages)
    setPending(false)
  }, [])

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!bounds) return
    if (!filters.start || !filters.end || filters.start > filters.end || filters.end > utcToday()) {
      setFilterError('请选择有效的起止日期，结束日期须晚于或等于开始日期。')
      return
    }
    didStart.current = true
    setFilterError('')
    setSearched({ bounds, filters })
    setScenes([])
    setSelectedKey(undefined)
    void runSearch(searchCursors(filters, bounds), [], bounds)
  }

  useEffect(() => {
    if (!bounds || didStart.current) return
    const timer = window.setTimeout(() => {
      didStart.current = true
      setSearched({ bounds, filters: initial })
      void runSearch(searchCursors(initial, bounds), [], bounds)
    }, 180)
    return () => window.clearTimeout(timer)
  }, [bounds, runSearch])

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

  const today = utcToday()
  const minDate = filters.collection === 'sentinel-2-l2a' ? catalogs['sentinel-2-l2a'].minDate : catalogs['landsat-c2-l2'].minDate

  return (
    <div className="app">
      <main className="workspace">
        <div className="dock">
          <header className="topbar">
            <div className="brand-symbol" aria-hidden="true"><Globe2 size={21} strokeWidth={1.5} /></div>
            <h1>中国时光机</h1>
            <button className="panel-toggle state-control" ref={panelToggle} aria-expanded={panelOpen} aria-controls="search-panel" onClick={() => setPanelOpen(open => !open)}>
              <Search size={16} /> 检索 <ChevronDown size={14} />
            </button>
          </header>
          <aside id="search-panel" className="sidebar" aria-label="影像检索" hidden={!panelOpen} onKeyDown={event => {
            if (event.key !== 'Escape' || event.defaultPrevented) return
            event.preventDefault()
            setPanelOpen(false)
            panelToggle.current?.focus()
          }}>
            <form className="filters" onSubmit={submit}>
              <label className="outlined-field">
                <span className="outlined-field-label">影像档案</span>
                <select value={filters.collection} onChange={event => {
                  const collection = event.currentTarget.value as Filters['collection']
                  setFilters(previous => ({ ...previous, collection }))
                }}>
                  <option value="all">全部影像档案</option>
                  <option value="landsat-c2-l2">Landsat Collection 2 Level-2</option>
                  <option value="sentinel-2-l2a">Sentinel-2 L2A</option>
                </select>
              </label>
              <fieldset>
                <legend className="date-label">
                  <span>拍摄日期</span> <span>UTC · {minDate} 起</span>
                </legend>
                <div className="date-fields">
                  <label className="outlined-field">
                    <span className="outlined-field-label">开始日期</span>
                    <input type="date" min="1982-08-22" max={today} value={filters.start} required
                      aria-invalid={Boolean(filterError)} aria-describedby={filterError ? 'filter-error' : undefined}
                      onInput={event => {
                        const start = event.currentTarget.value
                        setFilters(previous => ({ ...previous, start }))
                        setFilterError('')
                      }} />
                  </label>
                  <label className="outlined-field">
                    <span className="outlined-field-label">结束日期</span>
                    <input type="date" min="1982-08-22" max={today} value={filters.end} required
                      aria-invalid={Boolean(filterError)} aria-describedby={filterError ? 'filter-error' : undefined}
                      onInput={event => {
                        const end = event.currentTarget.value
                        setFilters(previous => ({ ...previous, end }))
                        setFilterError('')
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
              <button className="search-action state-control" type="submit" disabled={!bounds || pending}><Search size={16} /> {pending ? '检索中…' : dirty ? '重新检索' : '检索此视野'}</button>
              {filterError && <p className="error" id="filter-error" role="alert">{filterError}</p>}
            </form>

            <section className="result-panel" aria-label="检索结果" aria-busy={pending}>
              {pending && <div className="search-progress" aria-hidden="true" />}
              <div className="result-heading"><h2>影像 <span>{scenes.length} 景</span></h2><a href={usgs} target="_blank" rel="noreferrer">USGS <ExternalLink size={12} /></a></div>
              <div className="results" ref={results}>
                {errors.length > 0 && <div className="error" role="alert">{errors.map(error => <p key={error}>{error}</p>)}</div>}
                {pending && !scenes.length && <p className="empty" role="status">检索中…</p>}
                {!pending && !scenes.length && !errors.length && searched && <p className="empty">没有符合条件的影像。</p>}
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
                {cursors.length > 0 && <button className="more state-control" onClick={() => void runSearch(cursors, scenes, searched?.bounds)}>{errors.length ? '重试 / 继续加载' : '加载更多影像'}</button>}
              </div>
            </section>
            {selected && <SceneDetails scene={selected} />}
          </aside>
        </div>

        <section className="map-shell" aria-label="历史地图与时间轴">
          <AtlasMap scene={selected} onBounds={onBounds} />
          <Timeline scenes={scenes} selected={selected} onSelect={scene => setSelectedKey(sceneKey(scene))}
            emptyText={pending || !searched ? '检索中…' : errors.length ? '检索失败，请重试' : '暂无拍摄日期'} />
        </section>
      </main>
    </div>
  )
}

import type { Geometry } from 'geojson'

export const host = 'https://planetarycomputer.microsoft.com'
const stac = host + '/api/stac/v1'
const data = host + '/api/data/v1'
export const usgs = 'https://landsatlook.usgs.gov/'
export const earthExplorer = 'https://earthexplorer.usgs.gov/'
export const archiveStart = '1960-01-01'
export const coronaEnd = '1972-12-31'
export const catalogs = {
  'landsat-c2-l2': { name: 'Landsat', minDate: '1982-08-22', resolution: '30 米', credit: 'Landsat imagery courtesy of the U.S. Geological Survey' },
  'sentinel-2-l2a': { name: 'Sentinel-2', minDate: '2015-06-27', resolution: '10 米' },
} as const
export type Collection = keyof typeof catalogs
export const collections = Object.keys(catalogs) as Collection[]
export type BBox = [number, number, number, number]
export type Filters = { collection: Collection | 'all'; start: string; end: string; cloud: number; order: 'newest' | 'oldest' }

type Asset = { href: string }
export type Scene = {
  id: string
  collection: Collection
  geometry: Geometry | null
  bbox?: BBox
  properties: {
    datetime: string
    platform?: string
    'eo:cloud_cover'?: number
    'landsat:wrs_path'?: string
    'landsat:wrs_row'?: string
    's2:mgrs_tile'?: string
  }
  assets: Record<string, Asset | undefined>
}
type ScenePage = { features: Scene[]; links?: { rel: string; href: string; method?: string }[] }
export type Cursor = { collection: Collection; url: string; cloud: number }
export type TileJson = { tiles: string[]; minzoom?: number; maxzoom?: number }

export function utcToday() {
  return new Date().toISOString().slice(0, 10)
}

export function searchCursors(filters: Filters, bbox: BBox): Cursor[] {
  const chosen = filters.collection === 'all' ? collections : [filters.collection]
  return chosen.filter(collection => filters.end >= catalogs[collection].minDate).map(collection => {
    const parameters = new URLSearchParams({
      collections: collection,
      bbox: bbox.map(value => value.toFixed(5)).join(','),
      datetime: (filters.start < catalogs[collection].minDate ? catalogs[collection].minDate : filters.start) +
        'T00:00:00Z/' + filters.end + 'T23:59:59.999Z',
      limit: '24',
      sortby: (filters.order === 'oldest' ? '+' : '-') + 'properties.datetime',
    })
    if (filters.cloud < 100) {
      parameters.set('filter-lang', 'cql2-text')
      parameters.set('filter', 'eo:cloud_cover <= ' + filters.cloud)
    }
    return { collection, url: stac + '/search?' + parameters, cloud: filters.cloud }
  })
}

function trustedUrl(href: string | undefined, prefix: string) {
  if (!href) return undefined
  try {
    const url = new URL(href, prefix + '/')
    if (url.href.startsWith(prefix + '/')) return url.href
  } catch {
    return undefined
  }
}

async function getJson<T>(url: string, signal: AbortSignal): Promise<T> {
  const response = await fetch(url, {
    signal: AbortSignal.any([signal, AbortSignal.timeout(25000)]),
    credentials: 'omit',
  })
  if (!response.ok) {
    if (response.status === 429) throw new Error('服务请求过多，请稍后重试。')
    throw new Error('服务返回 HTTP ' + response.status + '。')
  }
  return response.json() as Promise<T>
}

export function requestError(error: unknown) {
  if (error instanceof Error && error.name === 'TimeoutError') return '服务响应超时，请重试。'
  if (error instanceof TypeError) return '无法连接服务，请检查网络后重试。'
  return error instanceof Error ? error.message : '请求失败，请重试。'
}

export async function loadPage(cursor: Cursor, signal: AbortSignal) {
  const page = await getJson<ScenePage>(cursor.url, signal)
  if (!Array.isArray(page.features)) throw new Error('影像目录返回的数据格式有误。')
  const link = page.links?.find(link => link.rel === 'next' && (!link.method || link.method === 'GET'))
  const next = trustedUrl(link?.href, stac)
  return {
    scenes: page.features.filter(scene => {
      const cloud = scene.properties?.['eo:cloud_cover']
      return scene.collection === cursor.collection && scene.properties?.datetime &&
        (cursor.cloud === 100 || (typeof cloud === 'number' && cloud >= 0 && cloud <= cursor.cloud))
    }),
    cursor: next && next !== cursor.url ? { ...cursor, url: next } : undefined,
  }
}

export function sceneKey(scene: Scene) {
  return scene.collection + '/' + scene.id
}

export function itemUrl(scene: Scene) {
  return stac + '/collections/' + scene.collection + '/items/' + encodeURIComponent(scene.id)
}

export function previewUrl(scene: Scene) {
  return trustedUrl(scene.assets?.rendered_preview?.href, data)
}

export async function loadTileJson(scene: Scene, signal: AbortSignal) {
  const parameters = new URLSearchParams({ collection: scene.collection, item: scene.id, format: 'png' })
  if (scene.collection === 'landsat-c2-l2') {
    for (const asset of ['red', 'green', 'blue']) parameters.append('assets', asset)
    parameters.set('color_formula', 'gamma RGB 2.7, saturation 1.5, sigmoidal RGB 15 0.55')
  } else {
    parameters.set('assets', 'visual')
    parameters.set('asset_bidx', 'visual|1,2,3')
    parameters.set('nodata', '0')
  }
  const tileJson = await getJson<TileJson>(data + '/item/tilejson.json?' + parameters, signal)
  if (!Array.isArray(tileJson.tiles) || !tileJson.tiles.length || tileJson.tiles.some(tile => !trustedUrl(tile, data))) {
    throw new Error('影像服务未返回可用的瓦片地址。')
  }
  return tileJson
}

export function cloudLabel(scene: Scene) {
  const value = scene.properties['eo:cloud_cover']
  return typeof value === 'number' ? new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 1 }).format(value) + '%' : '未知'
}

export function platformLabel(scene: Scene) {
  const platform = scene.properties.platform
  if (!platform) return catalogs[scene.collection].name
  const sentinel = /^sentinel-2([a-z])$/i.exec(platform)
  if (sentinel) return 'Sentinel-2' + sentinel[1].toUpperCase()
  return platform.charAt(0).toUpperCase() + platform.slice(1)
}

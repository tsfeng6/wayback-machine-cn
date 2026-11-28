import type { BBox, MssCollection, MssCursor, Scene } from './catalog'

type RecordRow = [id: string, datetime: string, bounds: BBox, cloud: number | null, metadataId: string]
type Manifest = Record<MssCollection, [file: string, bounds: BBox][]>
const fileCache = new Map<string, Promise<unknown>>()

function loadFile<T>(name: string): Promise<T> {
  const cached = fileCache.get(name)
  if (cached) return cached as Promise<T>
  const url = new URL('archives/' + name, document.baseURI)
  const request = fetch(url, { signal: AbortSignal.timeout(25000) }).then(response => {
    if (!response.ok) throw new Error('早期影像目录返回 HTTP ' + response.status + '。')
    return response.json() as Promise<T>
  }).catch(error => {
    fileCache.delete(name)
    throw error
  })
  fileCache.set(name, request)
  return request
}

function intersects([left, bottom, right, top]: BBox, [west, south, east, north]: BBox) {
  return left <= east && right >= west && bottom <= north && top >= south
}

export async function loadMssPage(cursor: MssCursor, signal: AbortSignal) {
  const manifest = await loadFile<Manifest>('manifest.json')
  signal.throwIfAborted()
  const files = manifest[cursor.collection].filter(([, bounds]) => intersects(bounds, cursor.bounds))
  const records = (await Promise.all(files.map(([file]) => loadFile<RecordRow[]>(file)))).flat()
  signal.throwIfAborted()
  const { filters, offset } = cursor
  const matches = records.filter(([, datetime, bounds, cloud]) => {
    const day = datetime.slice(0, 10)
    return day >= filters.start && day <= filters.end &&
      intersects(bounds, cursor.bounds) &&
      (filters.cloud === 100 || cloud === null || cloud <= filters.cloud)
  })
  const direction = filters.order === 'oldest' ? 1 : -1
  matches.sort((a, b) => direction * (a[1].localeCompare(b[1]) || a[0].localeCompare(b[0])))
  const end = offset + 24
  const scenes: Scene[] = matches.slice(offset, end).map(([id, datetime, bbox, cloud, mssMetadataId]) => ({
    id,
    collection: cursor.collection,
    mssMetadataId,
    bbox,
    geometry: null,
    properties: {
      datetime,
      platform: 'landsat-' + id[3],
      'eo:cloud_cover': cloud ?? undefined,
      'landsat:wrs_path': id.slice(10, 13),
      'landsat:wrs_row': id.slice(13, 16),
    },
    assets: {},
  }))
  return { scenes, cursor: end < matches.length ? { ...cursor, offset: end } : undefined }
}

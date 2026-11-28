import type { BBox, Filters } from './catalog'

export type ArchiveExample = {
  place: string
  date: string
  bounds: BBox
  listingId: number
  path: string
}

const examples: ArchiveExample[] = [
  { place: '罗布泊', date: '1961-12-12', bounds: [88.692869, 40.550151, 90.757303, 41.059499], listingId: 140645, path: 'lop-nur-china-19611212-ds009029022dv094' },
  { place: '黑龙江沿岸', date: '1962-11-05', bounds: [125.627167, 50.252553, 129.882131, 51.694025], listingId: 134711, path: 'amur-oblast-russia-heilongjiang-china-19621105-ds009047036df021' },
  { place: '香港、深圳及澳门', date: '1964-11-25', bounds: [113.203180, 21.787436, 114.924209, 23.265229], listingId: 23275, path: 'hong-kong-shenzen-macao-19641125-ds1014-2101df149' },
  { place: '北京', date: '1967-09-20', bounds: [115.776028, 39.902813, 117.408692, 40.269918], listingId: 133077, path: 'beijing-china-19670920-ds1101-1069df096' },
]

export function archiveExamples(filters: Pick<Filters, 'start' | 'end'>, [west, south, east, north]: BBox) {
  return examples.filter(({ date, bounds: [left, bottom, right, top] }) =>
    date >= filters.start && date <= filters.end &&
    left <= east && right >= west && bottom <= north && top >= south,
  )
}

export function archiveLink(example: ArchiveExample) {
  return 'https://spacefromspace.com/declassified-satellite-images/' + example.path + '/'
}

export async function archiveTiles(example: ArchiveExample, signal: AbortSignal) {
  const response = await fetch('https://api.soar.earth/v1/listings/' + example.listingId, {
    headers: { Subdomain: 'soar.earth' },
    credentials: 'omit',
    signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
  })
  if (!response.ok) throw new Error('档案影像服务返回 HTTP ' + response.status + '。')
  const item = await response.json() as { id: number; tileUrl?: string; minZoom?: number; license?: string }
  const expected = 'https://tile.soar.earth/tile/' + example.listingId + '?'
  const template = item.tileUrl
  if (item.id !== example.listingId || item.license !== 'CC BY 4.0' || !template?.startsWith(expected) ||
    !['{z}', '{x}', '{y}'].every(field => template.includes(field))) {
    throw new Error('档案未返回可用的公开瓦片。')
  }
  // Soar's listing gives TMS rows, which run in the opposite direction to XYZ.
  return { url: template.replace('{y}', '{-y}'), minZoom: item.minZoom ?? 0 }
}

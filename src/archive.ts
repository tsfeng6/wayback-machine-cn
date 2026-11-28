import type { BBox, Filters } from './catalog'

type ArchiveExample = { place: string; date: string; bounds: BBox; path: string }

// Scene limits and dates come from the publisher's map index. Its scene pages host the viewer.
const examples: ArchiveExample[] = [
  { place: '罗布泊', date: '1961-12-12', bounds: [87.833, 40.416, 91.983, 41.1], path: 'lop-nur-china-19611212-ds009029022dv094' },
  { place: '黑龙江沿岸', date: '1962-11-05', bounds: [125.55, 50.266, 130, 51.733], path: 'amur-oblast-russia-heilongjiang-china-19621105-ds009047036df021' },
  { place: '香港、深圳及澳门', date: '1964-11-25', bounds: [112.683, 21.766, 115.666, 22.866], path: 'hong-kong-shenzen-macao-19641125-ds1014-2101df149' },
  { place: '北京', date: '1967-09-20', bounds: [114.517, 39.679, 117.479, 40.282], path: 'beijing-china-19670920-ds1101-1069df096' },
]

export function archiveExamples(filters: Pick<Filters, 'start' | 'end'>, [west, south, east, north]: BBox) {
  return examples.filter(({ date, bounds: [left, bottom, right, top] }) =>
    date >= filters.start && date <= filters.end &&
    left <= east && right >= west && bottom <= north && top >= south,
  ).map(({ place, date, path }) => ({
    place, date, href: 'https://spacefromspace.com/declassified-satellite-images/' + path + '/',
  }))
}

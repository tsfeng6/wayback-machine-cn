import GeoJSON from 'ol/format/GeoJSON.js'
import { archiveStart, catalogs, loadPage, requestError, searchCursors, type BBox, type Filters, type Scene } from './catalog'
import type { Viewport } from './viewport'

export const firstYear = Number(archiveStart.slice(0, 4))
export const seasonNames = { summer: '夏季', winter: '冬季' } as const
export type Season = keyof typeof seasonNames
export type SeasonSelection = { year: number; season: Season }

export function initialPeriod(today: string): SeasonSelection {
  const year = Number(today.slice(0, 4))
  const month = Number(today.slice(5, 7))
  if (month < 6) return { year: year - 1, season: 'winter' }
  return { year, season: month === 12 ? 'winter' : 'summer' }
}

export function seasonDates({ year, season }: SeasonSelection) {
  if (season === 'summer') return { start: year + '-06-01', end: year + '-08-31' }
  const next = year + 1
  const lastFebruaryDay = new Date(Date.UTC(next, 2, 0)).getUTCDate()
  return { start: year + '-12-01', end: next + '-02-' + lastFebruaryDay }
}

export function meetsViewport(scene: Scene, [west, south, east, north]: BBox) {
  const box = scene.bbox
  return Boolean(box && west <= box[2] && east >= box[0] && south <= box[3] && north >= box[1])
}

function coversCenter(scene: Scene, view: Viewport) {
  const { longitude, latitude } = view
  if (!meetsViewport(scene, [longitude, latitude, longitude, latitude])) return false
  if (!scene.geometry) return true
  return new GeoJSON().readGeometry(scene.geometry)?.intersectsCoordinate([longitude, latitude]) ?? false
}

function cloudRank(scene: Scene) {
  const cloud = scene.properties['eo:cloud_cover']
  return typeof cloud === 'number' && cloud >= 0 && cloud <= 100 ? cloud : 101
}

function pickScene(scenes: Scene[], view: Viewport, middle: number) {
  const ranked = scenes.map(scene => ({
    scene,
    centered: Number(coversCenter(scene, view)),
    clouds: cloudRank(scene),
    daysFromMiddle: Math.abs(Date.parse(scene.properties.datetime) - middle),
  }))
  ranked.sort((a, b) => b.centered - a.centered || a.clouds - b.clouds ||
    a.daysFromMiddle - b.daysFromMiddle || a.scene.id.localeCompare(b.scene.id))
  return ranked[0]?.scene
}

export async function loadSeason(filters: Filters, view: Viewport, signal: AbortSignal) {
  const requests = searchCursors(filters, view.bounds)
  const results = await Promise.allSettled(requests.map(async cursor => {
    const page = await loadPage(cursor, signal)
    const scenes = [...page.scenes]
    // Some services return approximate cloud matches or shapes only touching the viewport edge.
    if (page.cursor && !scenes.some(scene => coversCenter(scene, view))) {
      const more = await loadPage(page.cursor, signal).catch(error => {
        if (!scenes.length || signal.aborted) throw error
        return undefined
      })
      if (more) scenes.push(...more.scenes)
    }
    return scenes
  }))
  signal.throwIfAborted()
  const scenes: Scene[] = []
  const errors: string[] = []
  results.forEach((result, index) => {
    if (result.status === 'fulfilled') scenes.push(...result.value)
    else errors.push(catalogs[requests[index].collection].name + '：' + requestError(result.reason))
  })
  const midpoint = (Date.parse(filters.start) + Date.parse(filters.end)) / 2
  return { scene: pickScene(scenes, view, midpoint), errors }
}

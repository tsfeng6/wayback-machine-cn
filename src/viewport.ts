import places from './places.json'
import type { BBox } from './catalog'

export type Viewport = { bounds: BBox; longitude: number; latitude: number }

export function sameViewport(a: Viewport, b: Viewport) {
  return a.bounds.every((value, index) => Math.abs(value - b.bounds[index]) < 0.0001)
}

export function isLocalView({ bounds: [west, south, east, north] }: Viewport) {
  return east - west <= 16 && north - south <= 12
}

export function viewportLabel({ longitude, latitude }: Viewport) {
  const longitudeScale = Math.cos(latitude * Math.PI / 180)
  let bestDistance = (65 / 111) ** 2
  let nearest: string | undefined
  for (const [name, lon, lat] of places as [string, number, number][]) {
    const distance = ((lon - longitude) * longitudeScale) ** 2 + (lat - latitude) ** 2
    if (distance < bestDistance) {
      nearest = name
      bestDistance = distance
    }
  }
  return nearest ? nearest + '附近' : '当前区域'
}

import WebGLTileLayer from 'ol/layer/WebGLTile.js'
import GeoTIFF from 'ol/source/GeoTIFF.js'
import { unByKey } from 'ol/Observable.js'

export function createMssLayer() {
  return new WebGLTileLayer({
    cacheSize: 64,
    style: { color: ['color', ['*', ['band', 1], 255], ['*', ['band', 1], 255], ['*', ['band', 1], 255], ['band', 2]] },
  })
}

export function createMssSource(id: string, sceneSignal: AbortSignal) {
  const match = /^(LM0[1-3])_L1(?:TP|GT|GS)_(\d{3})(\d{3})_\d{8}_\d{8}_01_(?:T1|T2|RT)$/.exec(id)
  if (!match) throw new Error('MSS 影像编号无效。')
  const [, mission, path, row] = match
  const key = [mission, '01', path, row, id, id + '_B5.TIF'].join('/')
  const url = 'https://storage.googleapis.com/download/storage/v1/b/gcp-public-data-landsat/o/' +
    encodeURIComponent(key) + '?alt=media'
  return new GeoTIFF({
    sources: [{
      url,
      nodata: 0,
      loader: (href, headers, signal) => fetch(href, {
        headers, credentials: 'omit',
        signal: AbortSignal.any(signal
          ? [signal, sceneSignal, AbortSignal.timeout(25000)]
          : [sceneSignal, AbortSignal.timeout(25000)]),
      }),
    }],
    sourceOptions: { allowFullFile: false, cacheSize: 64 },
    interpolate: false,
    wrapX: false,
    attributions: 'USGS / NASA Landsat MSS · Google Cloud Public Dataset',
  })
}

export function waitForMssSource(source: GeoTIFF, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    function cleanup() {
      unByKey(listener)
      signal.removeEventListener('abort', check)
    }
    function check() {
      const state = source.getState()
      if (signal.aborted || state === 'error') {
        cleanup()
        reject(signal.aborted ? signal.reason : source.getError() ?? new Error('无法读取 MSS GeoTIFF。'))
      } else if (state === 'ready') {
        cleanup()
        resolve()
      }
    }
    const listener = source.on('change', check)
    signal.addEventListener('abort', check, { once: true })
    check()
  })
}

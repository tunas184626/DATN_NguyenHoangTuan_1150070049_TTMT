import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { closePool, getPool } from './pool.js'
import type { CreateAssetInput } from '../modules/assets/schemas.js'

interface GeoJsonFeature {
  type: 'Feature'
  geometry: object
  properties: Record<string, unknown>
}

const SOURCE_TYPE_TO_ASSET_TYPE: Record<string, CreateAssetInput['type']> = {
  water_plant: 'water_plant',
  raw_water_lake: 'raw_water_lake',
  pipeline: 'pipeline',
  canal: 'canal',
  irrigation_canal: 'canal',
  irrigation_area: 'canal',
  supply_zone: 'supply_zone',
  boundary: 'boundary',
}

const DEFAULT_NAMES: Record<string, string> = {
  water_plant: 'Nhà máy nước',
  raw_water_lake: 'Hồ nước thô',
  pipeline: 'Tuyến ống',
  canal: 'Kênh/thủy lợi',
  supply_zone: 'Khu vực cấp nước',
  boundary: 'Ranh giới khu vực',
}

async function seed(): Promise<void> {
  const file = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../public/data/cad-vector/operational-map-wgs84.geojson')
  const collection = JSON.parse(await readFile(file, 'utf8')) as { features: GeoJsonFeature[] }
  const features = collection.features.filter((feature) => Object.hasOwn(SOURCE_TYPE_TO_ASSET_TYPE, String(feature.properties.type)))
  const counts = new Map<string, number>()
  let changedCount = 0
  const client = await getPool().connect()
  try {
    await client.query('begin')
    for (const feature of features) {
      const sourceId = String(feature.properties.id)
      const sourceType = String(feature.properties.type)
      const type = SOURCE_TYPE_TO_ASSET_TYPE[sourceType]!
      const name = String(feature.properties.name || DEFAULT_NAMES[type] || 'Đối tượng hạ tầng')
      counts.set(type, (counts.get(type) ?? 0) + 1)
      const result = await client.query(
        `with parsed as (
           select ST_SetSRID(ST_GeomFromGeoJSON($6::json), 4326) as geom
         ), valid_geom as (
           select case when ST_IsValid(geom) then geom else ST_MakeValid(geom) end as geom from parsed
         )
         insert into assets (asset_code, name, type, status, description, attributes, geom)
         select $1,$2,$3,'pending_data',$4,$5,geom from valid_geom
         on conflict (asset_code) do update set
           name = excluded.name, type = excluded.type, attributes = assets.attributes || excluded.attributes,
           geom = excluded.geom, version = assets.version + 1, updated_at = now()
         where assets.created_by is null and assets.updated_by is null and assets.deleted_at is null
           and assets.attributes @> '{"importCrs":"EPSG:9210","targetCrs":"EPSG:4326"}'
           and (assets.name, assets.type, assets.attributes, assets.geom) is distinct from
             (excluded.name, excluded.type, assets.attributes || excluded.attributes, excluded.geom)`,
        [sourceId, name, type, String(feature.properties.description ?? ''), JSON.stringify({
          source: feature.properties.sourceName ?? feature.properties.source,
          sourceType,
          sourceLayer: feature.properties.cadLayer,
          sourceEntityHandle: feature.properties.sourceEntityHandle,
          importCrs: 'EPSG:9210',
          targetCrs: 'EPSG:4326',
          coordinateProvenance: feature.properties.coordinateProvenance,
          referenceOnly: feature.properties.referenceOnly ?? true,
        }), JSON.stringify(feature.geometry)],
      )
      changedCount += result.rowCount ?? 0
    }
    await client.query('commit')
    const summary = [...counts.entries()].map(([key, value]) => `${key}=${value}`).join(', ')
    console.log(`Processed ${features.length} WGS84 assets (${summary}). Inserted or updated: ${changedCount}.`)
  } catch (error) {
    await client.query('rollback')
    throw error
  } finally {
    client.release()
  }
}

seed().then(closePool).catch(async (error) => {
  console.error(error)
  await closePool()
  process.exitCode = 1
})

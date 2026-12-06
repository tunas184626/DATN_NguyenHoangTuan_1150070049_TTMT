import type { AnyMapFeature, LayerDataState, LayerKey, SearchItem } from '../types/gis'
import { layerKeyToLabel, mapFeatureTypeLabel } from './asset'
import { normalizeSearchText } from './textUtils'

export interface FeatureEnvelope {
  id: string
  feature: AnyMapFeature
  layerKey: LayerKey
}

const LAYER_ORDER: LayerKey[] = [
  'waterPlant',
  'rawWaterLakes',
  'pipelines',
  'canals',
  'supplyZones',
  'boundaries',
  'labels',
  'incidents',
]

export function flattenLayerData(data: LayerDataState): FeatureEnvelope[] {
  return LAYER_ORDER.flatMap((layerKey) => {
    const collection = data[layerKey]
    return collection.features.map((feature) => ({
      id: feature.properties.id,
      feature,
      layerKey,
    }))
  })
}

export function getFeatureById(
  data: LayerDataState,
  featureId: string,
): FeatureEnvelope | null {
  for (const layerKey of LAYER_ORDER) {
    const found = data[layerKey].features.find((feature) => feature.properties.id === featureId)
    if (found) {
      return { id: found.properties.id, feature: found, layerKey }
    }
  }

  return null
}

export function buildSearchItems(data: LayerDataState): SearchItem[] {
  return flattenLayerData(data).map(({ feature, layerKey }) => {
    const { properties } = feature
    const keywords = [
      properties.name,
      properties.id,
      layerKeyToLabel(layerKey),
      mapFeatureTypeLabel(properties.type),
      properties.type === 'incident' ? properties.incidentCode : properties.assetCode,
    ].map(normalizeSearchText).filter(Boolean)

    return {
      id: properties.id,
      label: properties.name,
      keywords,
      layerKey,
    }
  })
}

export function featureToObjectTitle(feature: AnyMapFeature): string {
  const typeLabel = mapFeatureTypeLabel(feature.properties.type)
  return `${feature.properties.name} - ${typeLabel}`
}

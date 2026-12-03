const MINDANAO_BOUNDS = {
  minLat: 4,
  maxLat: 10.8,
  minLng: 119,
  maxLng: 127.8,
}

type CoordinateStatus = {
  state: 'blank' | 'valid' | 'invalid' | 'reversed'
  message: string
  latitude: number | null
  longitude: number | null
  canSwap: boolean
}


function isWithinMindanao(latitude: number, longitude: number) {
  return (
    latitude >= MINDANAO_BOUNDS.minLat &&
    latitude <= MINDANAO_BOUNDS.maxLat &&
    longitude >= MINDANAO_BOUNDS.minLng &&
    longitude <= MINDANAO_BOUNDS.maxLng
  )
}

export function analyzeCoordinates(latitudeValue: string, longitudeValue: string): CoordinateStatus {
  const latitudeText = latitudeValue.trim()
  const longitudeText = longitudeValue.trim()

  if (!latitudeText && !longitudeText) {
    return {
      state: 'blank',
      message: 'GPS is optional. Leave both fields blank if no coordinate is available.',
      latitude: null,
      longitude: null,
      canSwap: false,
    }
  }

  if (!latitudeText || !longitudeText) {
    return {
      state: 'invalid',
      message: 'Both latitude and longitude are required when adding GPS coordinates.',
      latitude: null,
      longitude: null,
      canSwap: false,
    }
  }

  const latitude = Number(latitudeText)
  const longitude = Number(longitudeText)

  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
    return {
      state: 'invalid',
      message: 'Latitude and longitude must be valid numbers.',
      latitude: null,
      longitude: null,
      canSwap: false,
    }
  }

  if (latitude === 0 && longitude === 0) {
    return {
      state: 'invalid',
      message: 'Coordinates 0, 0 are invalid.',
      latitude: null,
      longitude: null,
      canSwap: false,
    }
  }

  if (isWithinMindanao(latitude, longitude)) {
    return {
      state: 'valid',
      message: 'GPS coordinate is valid and within Mindanao.',
      latitude,
      longitude,
      canSwap: false,
    }
  }

  if (isWithinMindanao(longitude, latitude)) {
    return {
      state: 'reversed',
      message: 'The coordinates appear reversed. Use Swap Coordinates before saving.',
      latitude: null,
      longitude: null,
      canSwap: true,
    }
  }

  return {
    state: 'invalid',
    message: 'GPS coordinate is outside the allowed Mindanao range.',
    latitude: null,
    longitude: null,
    canSwap: false,
  }
}


/** Keep the previous GPS precedence unless an administrator explicitly prefers the registry. */
export function chooseMapCoordinate<T extends { source: 'project' | 'update' | 'none'; timestamp: number }>(
  candidates: T[], registryOverride: boolean, isLinked: boolean,
): T | undefined {
  return (registryOverride ? candidates.find(candidate => candidate.source === 'project') : undefined)
    ?? (isLinked ? candidates.find(candidate => candidate.source === 'update') : undefined)
    ?? [...candidates].sort((a, b) => b.timestamp - a.timestamp)[0]
}

// What the client and integrations may offer. Never includes configuration
// values: only whether an optional feature can be used.
export function getCapabilities(config) {
  const ai = config.ai.enabled && Boolean(config.ai.baseUrl && config.ai.textModel)
  return {
    ai,
    aiVision: ai && Boolean(config.ai.visionModel),
    aiImage: ai && Boolean(config.ai.imageModel)
  }
}

export interface Capabilities {
  ai: boolean
  aiVision: boolean
  aiImage: boolean
}

const NONE: Capabilities = { ai: false, aiVision: false, aiImage: false }

// Optional features stay hidden when the server cannot be asked.
export async function loadCapabilities(): Promise<Capabilities> {
  try {
    const response = await fetch('/api/capabilities')
    if (!response.ok) return NONE
    const body = await response.json() as Partial<Capabilities>
    return { ai: body.ai === true, aiVision: body.aiVision === true, aiImage: body.aiImage === true }
  } catch {
    return NONE
  }
}

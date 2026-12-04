function parseBoolean(value, fallback = false) {
  if (value === undefined || value === '') return fallback
  return value.toLowerCase() === 'true'
}

function parsePort(value, fallback) {
  if (!value) return fallback
  const port = Number.parseInt(value, 10)
  // 0 asks the OS for a free port (used by tests).
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error('PLATAI_PORT must be a valid port number')
  }
  return port
}

export function loadConfig(env = process.env) {
  const dataDir = env.PLATAI_DATA_DIR || './data'

  return {
    version: env.PLATAI_VERSION || 'dev',

    server: {
      host: env.PLATAI_HOST || '0.0.0.0',
      port: parsePort(env.PLATAI_PORT, 3192),
      dataDir,
      dbPath: env.PLATAI_DB_PATH || `${dataDir}/platai.db`
    },

    imports: {
      allowPrivateNetwork: parseBoolean(env.IMPORT_ALLOW_PRIVATE_NETWORK, false)
    },

    ai: {
      enabled: parseBoolean(env.AI_ENABLED, false),
      baseUrl: env.AI_BASE_URL || '',
      apiKey: env.AI_API_KEY || '',
      textModel: env.AI_TEXT_MODEL || '',
      visionModel: env.AI_VISION_MODEL || '',
      imageModel: env.AI_IMAGE_MODEL || ''
    }
  }
}

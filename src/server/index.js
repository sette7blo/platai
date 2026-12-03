import { loadConfig } from './config/config.js'
import { openDatabase } from './db/connection.js'
import { createApp } from './app.js'

const config = loadConfig()

let db
try {
  db = openDatabase(config.server.dbPath)
} catch (error) {
  if (error.code !== 'PLATAI_DATA_NOT_WRITABLE') throw error
  console.error(error.message)
  process.exit(1)
}
const server = createApp({ config, db })

// Discarded inbox items are kept 30 days and unused images 24 hours, so
// running this at startup and once a day is enough.
function sweepMedia() {
  try {
    const purged = server.purgeInbox()
    if (purged) console.log(`Removed ${purged} discarded inbox item(s)`)
    const removed = server.sweepMedia()
    if (removed.length) console.log(`Removed ${removed.length} unused image(s)`)
  } catch (error) {
    console.error('Media sweep failed:', error)
  }
}
sweepMedia()
setInterval(sweepMedia, 24 * 60 * 60 * 1000).unref()

server.listen(config.server.port, config.server.host, () => {
  console.log(`Platai listening on http://${config.server.host}:${config.server.port}`)
  console.log(`Database: ${config.server.dbPath}`)
})

function shutdown() {
  console.log('Shutting down Platai...')
  server.close(() => {
    db.close()
    process.exit(0)
  })
}

process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)

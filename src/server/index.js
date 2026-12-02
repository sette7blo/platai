import { loadConfig } from './config/config.js'
import { openDatabase } from './db/connection.js'
import { createApp } from './app.js'

const config = loadConfig()
const db = openDatabase(config.server.dbPath)
const server = createApp({ config, db })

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

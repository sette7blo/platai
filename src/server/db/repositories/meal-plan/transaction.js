// Databases with a transaction opened here. Tracked rather than read from
// db.isTransaction, which older Node 22 releases do not have.
const open = new WeakSet()

// Runs `run` in a transaction, or inside the one already open, so a write
// made of several repository calls (apply a template) commits as one.
export function inTransaction(db, run) {
  if (open.has(db)) return run()
  db.exec('BEGIN IMMEDIATE')
  open.add(db)
  try {
    const result = run()
    db.exec('COMMIT')
    return result
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  } finally {
    open.delete(db)
  }
}

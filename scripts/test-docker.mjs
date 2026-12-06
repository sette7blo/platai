// Isolated Compose integration test. Never uses the operator's .env or database.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const image = process.argv[2] || 'platai:local'
const project = `platai-smoke-${process.pid}-${Date.now()}`
const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'platai-docker-'))
const composeFile = path.join(directory, 'compose.yaml')
const envFile = path.join(directory, '.env')
fs.copyFileSync(path.join(root, 'deploy', 'compose.yaml'), composeFile)
fs.writeFileSync(envFile, [
  `PLATAI_IMAGE=${image}`, 'PLATAI_BIND_ADDRESS=127.0.0.1', 'PLATAI_HTTP_PORT=0', 'AI_ENABLED=false'
].join('\n') + '\n', { mode: 0o600 })
const composeArgs = ['compose', '--project-directory', directory, '--env-file', envFile,
  '--file', composeFile, '--project-name', project]

function docker(args, { tolerateFailure = false } = {}) {
  const result = spawnSync('docker', args, { encoding: 'utf8', timeout: 180000,
    env: { ...process.env, COMPOSE_DISABLE_ENV_FILE: 'true', PLATAI_IMAGE: image,
      PLATAI_BIND_ADDRESS: '127.0.0.1', PLATAI_HTTP_PORT: '0' } })
  if (result.status !== 0 && !tolerateFailure) {
    throw new Error(result.stderr || result.error?.message || `Docker exited ${result.status}`)
  }
  return result.stdout.trim()
}
const compose = (args, options) => docker([...composeArgs, ...args], options)
const up = () => compose(['up', '--detach', '--pull', 'never', '--wait', '--wait-timeout', '120'])

try {
  compose(['config', '--quiet'])
  up()
  let base = `http://${compose(['port', 'platai', '3192'])}`
  const json = async (pathname, method = 'GET', body) => {
    const response = await fetch(`${base}${pathname}`, {
      method, signal: AbortSignal.timeout(10000),
      ...(body ? { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {})
    })
    assert.ok(response.ok, `${method} ${pathname}: ${response.status}`)
    return response.json()
  }

  assert.deepEqual(await json('/api/capabilities'), { ai: false, aiVision: false, aiImage: false })
  const html = await (await fetch(base)).text()
  const script = html.match(/src="([^" ]+\.js)"/)?.[1]
  assert.ok(script, 'built client HTML references a JavaScript bundle')
  const asset = await fetch(`${base}${script}`)
  assert.ok(asset.ok)
  assert.match(asset.headers.get('content-type') || '', /javascript/)
  await json('/api/api-keys', 'POST', { name: 'smoke' })

  const id = compose(['ps', '--quiet', 'platai'])
  docker(['exec', id, 'node', '--input-type=module', '-e', `
    import assert from 'node:assert/strict'; import fs from 'node:fs';
    assert.notEqual(process.getuid(), 0);
    for (const item of ['/app/.env', '/app/.git', '/app/node_modules/typescript', '/app/node_modules/vite']) {
      assert.equal(fs.existsSync(item), false, item + ' must not ship in runtime');
    }
    assert.throws(() => fs.writeFileSync('/app/container-write-test', 'no'), /EROFS|EACCES/);
    assert.ok(fs.existsSync('/data/platai.db'));
  `])

  // Remove and recreate the container, keeping this test's named volume.
  compose(['down', '--timeout', '30'])
  up()
  base = `http://${compose(['port', 'platai', '3192'])}`
  const { apiKeys } = await json('/api/api-keys')
  assert.deepEqual(apiKeys.map((key) => key.name), ['smoke'], 'data survives container replacement')
  console.log('PASS Compose starts healthy, serves the built app, and keeps data across container replacement.')
  console.log('PASS non-root, read-only runtime excludes secrets and build tools.')
} finally {
  // Cleanup is restricted to resources created under this random test project.
  compose(['down', '--volumes', '--timeout', '30'], { tolerateFailure: true })
  fs.rmSync(directory, { recursive: true, force: true })
}

import assert from 'node:assert/strict'
import http from 'node:http'
import test from 'node:test'
import zlib from 'node:zlib'

import { checkUrl, decodeText, fetchRemote, isPublicAddress } from '../src/server/imports/fetch-page.js'

// A local site. Tests allow only 127.0.0.1, standing in for "the public
// internet", so every other address is treated as private.
async function withSite(routes, run) {
  const server = http.createServer((req, res) => {
    const route = routes[req.url]
    if (!route) {
      res.writeHead(404)
      res.end()
      return
    }
    route(req, res)
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const base = `http://127.0.0.1:${server.address().port}`
  try {
    return await run(base, server.address().port)
  } finally {
    server.closeAllConnections()
    await new Promise((resolve) => server.close(resolve))
  }
}

const onlyLoopback = { isAllowedAddress: (address) => address === '127.0.0.1' }
const html = (body) => (req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
  res.end(body)
}

async function refusedWith(promise, status, pattern) {
  await assert.rejects(promise, (error) => {
    assert.equal(error.statusCode, status, error.message)
    if (pattern) assert.match(error.message, pattern)
    return true
  })
}

test('private, loopback and reserved addresses are not public', () => {
  for (const address of ['127.0.0.1', '10.1.2.3', '172.16.0.1', '172.31.255.255', '192.168.1.1', '169.254.169.254',
    '100.64.0.1', '0.0.0.0', '224.0.0.1', '255.255.255.255', '198.18.0.1', '::1', '::', 'fe80::1', 'fd00::1',
    'fc00::1', 'ff02::1', '::ffff:127.0.0.1', '::ffff:7f00:1', '64:ff9b::a00:1', '2001:db8::1', 'localhost', '']) {
    assert.equal(isPublicAddress(address), false, address)
  }
  for (const address of ['93.184.216.34', '8.8.8.8', '172.32.0.1', '2606:4700::1111', '::ffff:8.8.8.8']) {
    assert.equal(isPublicAddress(address), true, address)
  }
})

test('only plain http and https URLs are accepted', () => {
  for (const url of ['file:///etc/passwd', 'ftp://example.com/', 'javascript:alert(1)', 'not a url', 'http://user:pw@example.com/']) {
    assert.throws(() => checkUrl(url), (error) => error.statusCode === 400, url)
  }
  assert.equal(checkUrl('https://example.com/a').href, 'https://example.com/a')
})

test('a page is fetched, decompressed and decoded', () => withSite({
  '/plain': html('<p>café</p>'),
  '/gzip': (req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html', 'Content-Encoding': 'gzip' })
    res.end(zlib.gzipSync('<p>zipped</p>'))
  },
  '/latin1': (req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=iso-8859-1' })
    res.end(Buffer.from([0x63, 0x61, 0x66, 0xe9]))
  }
}, async (base) => {
  const plain = await fetchRemote(`${base}/plain`, onlyLoopback)
  assert.equal(plain.contentType, 'text/html')
  assert.equal(decodeText(plain.body, plain.charset), '<p>café</p>')
  assert.equal(decodeText((await fetchRemote(`${base}/gzip`, onlyLoopback)).body), '<p>zipped</p>')
  const latin = await fetchRemote(`${base}/latin1`, onlyLoopback)
  assert.equal(decodeText(latin.body, latin.charset), 'café')
}))

test('private addresses are refused by default, by name and by literal', () => withSite({ '/': html('hi') }, async (base, port) => {
  await refusedWith(fetchRemote(`${base}/`), 422, /IMPORT_ALLOW_PRIVATE_NETWORK/)
  await refusedWith(fetchRemote(`http://localhost:${port}/`), 422, /private network/)
  await refusedWith(fetchRemote('http://10.0.0.1/'), 422)
  await refusedWith(fetchRemote('http://169.254.169.254/latest/meta-data/'), 422)
  await refusedWith(fetchRemote(`http://[::1]:${port}/`), 422)
  await refusedWith(fetchRemote(`http://[::ffff:127.0.0.1]:${port}/`), 422)
  const allowed = await fetchRemote(`${base}/`, { allowPrivateNetwork: true })
  assert.equal(decodeText(allowed.body), 'hi')
}))

test('redirects are followed and each one is checked again', () => withSite({
  '/start': (req, res) => { res.writeHead(302, { Location: '/middle' }); res.end() },
  '/middle': (req, res) => { res.writeHead(301, { Location: '/end' }); res.end() },
  '/end': html('arrived'),
  '/to-private': (req, res) => { res.writeHead(302, { Location: 'http://10.0.0.1/admin' }); res.end() },
  '/to-loopback-name': (req, res) => { res.writeHead(302, { Location: `http://127.0.0.2:${req.socket.localPort}/end` }); res.end() },
  '/to-file': (req, res) => { res.writeHead(302, { Location: 'file:///etc/passwd' }); res.end() },
  '/loop': (req, res) => { res.writeHead(302, { Location: '/loop' }); res.end() }
}, async (base) => {
  const page = await fetchRemote(`${base}/start`, onlyLoopback)
  assert.equal(page.url, `${base}/end`)
  assert.equal(decodeText(page.body), 'arrived')
  await refusedWith(fetchRemote(`${base}/to-private`, onlyLoopback), 422, /private network/)
  await refusedWith(fetchRemote(`${base}/to-loopback-name`, onlyLoopback), 422, /private network/)
  await refusedWith(fetchRemote(`${base}/to-file`, onlyLoopback), 400)
  await refusedWith(fetchRemote(`${base}/loop`, onlyLoopback), 422, /redirected too many times/)
}))

test('size, type, status and time limits apply', () => withSite({
  '/big': (req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html' })
    res.end(Buffer.alloc(2048, 'a'))
  },
  '/big-chunked': (req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html', 'Transfer-Encoding': 'chunked' })
    for (let i = 0; i < 4; i++) res.write(Buffer.alloc(1024, 'a'))
    res.end()
  },
  '/bomb': (req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html', 'Content-Encoding': 'gzip' })
    res.end(zlib.gzipSync(Buffer.alloc(100 * 1024)))
  },
  '/pdf': (req, res) => {
    res.writeHead(200, { 'Content-Type': 'application/pdf' })
    res.end('%PDF')
  },
  '/missing': (req, res) => { res.writeHead(500); res.end() },
  '/slow': () => {}
}, async (base) => {
  const limits = { ...onlyLoopback, maxBytes: 1024, contentTypes: ['text/html'] }
  await refusedWith(fetchRemote(`${base}/big`, limits), 422, /larger than/)
  await refusedWith(fetchRemote(`${base}/big-chunked`, limits), 422, /larger than/)
  await refusedWith(fetchRemote(`${base}/bomb`, { ...limits, maxBytes: 10 * 1024 }), 422, /larger than/)
  await refusedWith(fetchRemote(`${base}/pdf`, limits), 422, /application\/pdf/)
  await refusedWith(fetchRemote(`${base}/missing`, limits), 422, /status 500/)
  await refusedWith(fetchRemote(`${base}/slow`, { ...limits, timeoutMs: 200 }), 504)
  await refusedWith(fetchRemote('http://127.0.0.1:1/', onlyLoopback), 502)
}))

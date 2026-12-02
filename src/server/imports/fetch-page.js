// Fetching remote pages and images for import. security.md section 6: only
// http(s), no private or reserved addresses unless allowed, every redirect
// re-checked, timeouts, a size limit and known content types only.
import dns from 'node:dns'
import http from 'node:http'
import https from 'node:https'
import net from 'node:net'
import zlib from 'node:zlib'

import { httpError } from '../shared/http.js'

const MAX_REDIRECTS = 5
const CONNECT_TIMEOUT_MS = 5000
const TOTAL_TIMEOUT_MS = 15000
const USER_AGENT = 'Mozilla/5.0 (compatible; Platai recipe import)'

const BLOCKED = new net.BlockList()
for (const [network, prefix] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16],
  ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15],
  ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4]
]) BLOCKED.addSubnet(network, prefix, 'ipv4')
for (const [network, prefix] of [
  ['::', 128], ['::1', 128], ['100::', 64], ['2001:db8::', 32], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8]
]) BLOCKED.addSubnet(network, prefix, 'ipv6')

// IPv4 hidden in IPv6 (::ffff:10.0.0.1, 64:ff9b::a00:1) is judged as IPv4.
function embeddedIpv4(address) {
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address)
  if (mapped) return mapped[1]
  const match = /^(?:::ffff:|64:ff9b::)([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i.exec(address)
  if (!match) return null
  const high = parseInt(match[1], 16)
  const low = parseInt(match[2], 16)
  return [high >> 8, high & 255, low >> 8, low & 255].join('.')
}

export function isPublicAddress(address) {
  const family = net.isIP(address)
  if (!family) return false
  if (family === 6) {
    const v4 = embeddedIpv4(address)
    if (v4) return isPublicAddress(v4)
    return !BLOCKED.check(address, 'ipv6')
  }
  return !BLOCKED.check(address, 'ipv4')
}

function refused() {
  return httpError('That address is on a private network. Set IMPORT_ALLOW_PRIVATE_NETWORK=true to allow it.', 422)
}

export function checkUrl(value) {
  let url
  try {
    url = new URL(value)
  } catch {
    throw httpError('url must be a web address', 400)
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw httpError('url must start with http:// or https://', 400)
  if (url.username || url.password) throw httpError('url must not contain a user name or password', 400)
  return url
}

// A lookup that refuses disallowed addresses, so the address that is checked
// is the address that is connected to (no DNS rebinding in between).
function guardedLookup(isAllowed) {
  return (hostname, options, callback) => {
    dns.lookup(hostname, { ...options, all: true }, (error, addresses) => {
      if (error) return callback(error)
      const allowed = addresses.filter((entry) => isAllowed(entry.address))
      if (!allowed.length) return callback(refused())
      if (options.all) return callback(null, allowed)
      callback(null, allowed[0].address, allowed[0].family)
    })
  }
}

function decompress(response) {
  const encoding = String(response.headers['content-encoding'] || '').toLowerCase()
  if (encoding === 'gzip' || encoding === 'x-gzip') return response.pipe(zlib.createGunzip())
  if (encoding === 'deflate') return response.pipe(zlib.createInflate())
  if (encoding === 'br') return response.pipe(zlib.createBrotliDecompress())
  return response
}

function requestOnce(url, { isAllowed, accept, signal }) {
  return new Promise((resolve, reject) => {
    const hostname = url.hostname.replace(/^\[|\]$/g, '')
    if (net.isIP(hostname) && !isAllowed(hostname)) return reject(refused())

    const client = url.protocol === 'https:' ? https : http
    const req = client.request(url, {
      method: 'GET',
      lookup: guardedLookup(isAllowed),
      signal,
      headers: { 'User-Agent': USER_AGENT, Accept: accept, 'Accept-Encoding': 'gzip, deflate, br' }
    })
    const connectTimer = setTimeout(() => req.destroy(httpError('The site took too long to answer', 504)), CONNECT_TIMEOUT_MS)
    req.on('socket', (socket) => socket.once(url.protocol === 'https:' ? 'secureConnect' : 'connect', () => clearTimeout(connectTimer)))
    req.on('response', (response) => {
      clearTimeout(connectTimer)
      resolve(response)
    })
    req.on('error', (error) => {
      clearTimeout(connectTimer)
      reject(error)
    })
    req.end()
  })
}

async function readBody(stream, maxBytes) {
  const chunks = []
  let size = 0
  for await (const chunk of stream) {
    size += chunk.length
    if (size > maxBytes) throw httpError(`The page is larger than ${Math.round(maxBytes / 1024 / 1024)} MB`, 422)
    chunks.push(chunk)
  }
  return Buffer.concat(chunks)
}

function networkError(error) {
  if (error.statusCode) return error
  if (error.name === 'AbortError') return httpError('The site took too long to answer', 504)
  return httpError('The site could not be reached', 502)
}

// Returns { url, contentType, body } of the final response.
// `contentTypes` lists accepted media types ("text/html", "image/").
export async function fetchRemote(value, {
  allowPrivateNetwork = false,
  isAllowedAddress = allowPrivateNetwork ? (address) => Boolean(net.isIP(address)) : isPublicAddress,
  contentTypes,
  accept = '*/*',
  maxBytes = 5 * 1024 * 1024,
  timeoutMs = TOTAL_TIMEOUT_MS
} = {}) {
  let url = checkUrl(value)
  const signal = AbortSignal.timeout(timeoutMs)
  try {
    for (let redirects = 0; ; redirects++) {
      const response = await requestOnce(url, { isAllowed: isAllowedAddress, accept, signal })
      const status = response.statusCode
      if (status >= 300 && status < 400 && response.headers.location) {
        response.resume()
        if (redirects >= MAX_REDIRECTS) throw httpError('The page redirected too many times', 422)
        url = checkUrl(new URL(response.headers.location, url).href)
        continue
      }
      if (status < 200 || status >= 300) {
        response.resume()
        throw httpError(`The site answered with status ${status}`, 422)
      }
      const contentType = String(response.headers['content-type'] || '').split(';')[0].trim().toLowerCase()
      if (contentTypes && !contentTypes.some((type) => type.endsWith('/') ? contentType.startsWith(type) : contentType === type)) {
        response.resume()
        throw httpError(`The address returned ${contentType || 'an unknown type'}, not a ${contentTypes.join(' or ')} document`, 422)
      }
      const declared = Number(response.headers['content-length'])
      if (Number.isFinite(declared) && declared > maxBytes) {
        response.resume()
        throw httpError(`The page is larger than ${Math.round(maxBytes / 1024 / 1024)} MB`, 422)
      }
      const charset = /charset=([^;]+)/i.exec(String(response.headers['content-type'] || ''))?.[1]?.trim()
      return { url: url.href, contentType, charset, body: await readBody(decompress(response), maxBytes) }
    }
  } catch (error) {
    throw networkError(error)
  }
}

export function decodeText(body, charset) {
  try {
    return new TextDecoder(charset || 'utf-8').decode(body)
  } catch {
    return new TextDecoder('utf-8').decode(body)
  }
}

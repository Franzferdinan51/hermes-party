import {upgrade} from './ws.mjs'
import {RoomManager} from './room.mjs'
import {createServer as httpServer} from 'node:http'
import {createReadStream} from 'node:fs'
import {realpath, stat} from 'node:fs/promises'
import {networkInterfaces} from 'node:os'
import {extname, join, relative} from 'node:path'
import {fileURLToPath, pathToFileURL} from 'node:url'

const ROOT = fileURLToPath(new URL('../', import.meta.url))
const MIME = {
  '.html': 'text/html; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml',
  '.ogg': 'audio/ogg', '.wav': 'audio/wav', '.flac': 'audio/flac',
}

function lanUrls(port) {
  const addresses = Object.values(networkInterfaces()).flat()
    .filter(n => n.family === 'IPv4' && !n.internal).map(n => n.address)
  return [...new Set(addresses)].map(ip => `http://${ip}:${port}`)
}

// 공개 게임 경로만 허용한다. 심볼릭 링크의 실제 대상에도 같은 규칙을 적용한다.
function publicFile(path) {
  return /^(?:index\.html$|(?:assets|src)\/)/.test(path) &&
    !path.includes('\\') && !path.includes('\0') && !path.split('/').some(p => p.startsWith('.'))
}

async function serve(req, res, root, info) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return res.writeHead(405, {Allow: 'GET, HEAD'}).end()
  let path
  try { path = decodeURIComponent(req.url.split('?')[0]) }
  catch { return res.writeHead(400).end() }
  res.setHeader('X-Content-Type-Options', 'nosniff')
  if (path === '/api/info') {
    return res.writeHead(200, {'Content-Type': 'application/json', 'Cache-Control': 'no-store'}).end(JSON.stringify(info))
  }
  const name = path === '/' ? 'index.html' : path.slice(1)
  if (!publicFile(name)) return res.writeHead(404).end()
  try {
    const file = await realpath(join(root, name))
    if (!publicFile(relative(root, file))) return res.writeHead(404).end()
    const meta = await stat(file)
    if (!meta.isFile()) return res.writeHead(404).end()
    res.writeHead(200, {'Content-Type': MIME[extname(file)] ?? 'application/octet-stream',
      'Content-Length': meta.size, 'Cache-Control': 'no-cache'})
    if (req.method === 'HEAD') return res.end()
    const stream = createReadStream(file)
    res.on('close', () => stream.destroy())
    stream.on('error', () => res.destroy()).pipe(res)
  } catch { res.writeHead(404).end() }
}

export async function createServer({port = 8765, host = '0.0.0.0', rootDir = ROOT} = {}) {
  const root = await realpath(rootDir)
  const info = {}
  const server = httpServer((req, res) => serve(req, res, root, info))
  const rooms = new RoomManager()
  const peers = new Set()
  server.on('upgrade', (req, socket, head) => {
    if (req.url.split('?')[0] !== '/ws') return socket.end('HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n')
    upgrade(req, socket, head, peer => {
      peers.add(peer)
      rooms.connect(peer)
      peer.on('close', () => peers.delete(peer))
    })
  })
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, host, () => {
      server.off('error', reject)
      resolve()
    })
  })
  info.port = server.address().port
  info.lanUrls = lanUrls(info.port)
  function close() {
    for (const peer of peers) peer.close()
    return new Promise(resolve => server.close(resolve))
  }
  return {server, ...info, close}
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const {port, lanUrls} = await createServer({port: Number(process.env.PORT ?? 8765), host: process.env.HOST})
  console.log(`Hermes Party · http://localhost:${port}`)
  for (const url of lanUrls) console.log(`LAN: ${url}`)
}

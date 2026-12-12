// RFC 6455: 확장/압축 없는 UTF-8 텍스트 연결. 메시지와 느린 수신자의 송신 대기열을 제한한다.
import {isUtf8} from 'node:buffer'
import {createHash} from 'node:crypto'
import {EventEmitter} from 'node:events'

const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11'
const LIMIT = 1024 * 1024

export function upgrade(req, socket, head, connect) {
  const h = req.headers, key = h['sec-websocket-key']
  if (req.method !== 'GET' || h.upgrade?.toLowerCase() !== 'websocket' ||
      !h.connection?.split(',').some(s => s.trim().toLowerCase() === 'upgrade') ||
      !/^[A-Za-z0-9+/]{22}==$/.test(key)) {
    return socket.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n')
  }
  if (h['sec-websocket-version'] !== '13') {
    return socket.end('HTTP/1.1 426 Upgrade Required\r\nSec-WebSocket-Version: 13\r\nConnection: close\r\n\r\n')
  }
  const accept = createHash('sha1').update(key + GUID).digest('base64')
  socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n' +
    `Sec-WebSocket-Accept: ${accept}\r\n\r\n`)
  const peer = new Peer(socket)
  connect(peer)
  // 첫 프레임이 HTTP 헤더와 같은 패킷에 왔을 수도 있다.
  if (head.length) peer.receive(head)
}

function frame(op, data) {
  const n = data.length
  const header = Buffer.alloc(n < 126 ? 2 : n <= 65535 ? 4 : 10)
  header[0] = 0x80 | op
  if (n < 126) header[1] = n
  else if (n <= 65535) { header[1] = 126; header.writeUInt16BE(n, 2) }
  else { header[1] = 127; header.writeBigUInt64BE(BigInt(n), 2) }
  return Buffer.concat([header, data])
}

class Peer extends EventEmitter {
  constructor(socket) {
    super()
    this.socket = socket
    this.pending = Buffer.alloc(0)
    this.parts = []
    this.size = 0
    this.alive = true
    const timer = setInterval(() => {
      if (!this.alive) return socket.destroy()
      this.alive = false
      this.write(9, Buffer.alloc(0))
    }, 15000).unref()
    socket.setNoDelay(true)
    socket.on('data', chunk => this.receive(chunk))
    socket.on('error', () => socket.destroy())
    socket.on('end', () => socket.end())
    socket.on('close', () => {
      clearInterval(timer)
      clearTimeout(this.forceClose)
      this.emit('close')
    })
  }

  send(text) { this.write(1, Buffer.from(text)) }

  write(op, data) {
    if (this.closing || !this.socket.writable) return
    if (this.socket.writableLength > 2 * LIMIT) return this.socket.destroy()
    this.socket.write(frame(op, data))
  }

  close(code = 1001, reply) {
    if (this.closing || this.socket.destroyed) return
    this.closing = true
    const data = reply ?? Buffer.alloc(2)
    if (!reply) data.writeUInt16BE(code)
    this.socket.end(frame(8, data))
    this.forceClose = setTimeout(() => this.socket.destroy(), 1000).unref()
  }

  receive(chunk) {
    // 헤더가 덜 왔을 때만 소량을 보관한다. 큰 본문은 할당한 버퍼에 바로 이어 쓴다.
    if (this.pending.length) {
      chunk = Buffer.concat([this.pending, chunk])
      this.pending = Buffer.alloc(0)
    }
    while (chunk.length && !this.closing) {
      if (!this.body) {
        if (chunk.length < 2) { this.pending = chunk; return }
        const [first, second] = chunk
        const op = first & 15, fin = !!(first & 0x80), len = second & 127
        if ((first & 0x70) || !(second & 128) || ![0, 1, 2, 8, 9, 10].includes(op)) return this.close(1002)
        if (op >= 8 && (!fin || len > 125)) return this.close(1002)
        if (op < 8 && (op === 0) !== (this.parts.length > 0)) return this.close(1002)
        if (op === 2) return this.close(1003)
        const offset = len < 126 ? 2 : len === 126 ? 4 : 10
        if (chunk.length < offset + 4) { this.pending = chunk; return }
        const n = len < 126 ? len : len === 126 ? chunk.readUInt16BE(2) : Number(chunk.readBigUInt64BE(2))
        if ((len === 126 && n < 126) || (len === 127 && (n <= 65535 || chunk[2] & 128))) return this.close(1002)
        if (op < 8 && (this.size + n > LIMIT || this.parts.length >= 4096)) return this.close(1009)
        this.body = {op, fin, mask: chunk.subarray(offset, offset + 4), bytes: Buffer.allocUnsafe(n), used: 0}
        chunk = chunk.subarray(offset + 4)
      }
      const body = this.body
      const count = chunk.copy(body.bytes, body.used)
      body.used += count
      if (body.used < body.bytes.length) return
      for (let i = 0; i < body.used; i++) body.bytes[i] ^= body.mask[i % 4]
      this.body = null
      this.handle(body.op, body.fin, body.bytes)
      chunk = chunk.subarray(count)
    }
  }

  handle(op, fin, data) {
    if (op === 9) return this.write(10, data)
    if (op === 10) { this.alive = true; return }
    if (op === 8) {
      if (data.length === 1) return this.close(1002)
      if (data.length >= 2) {
        const code = data.readUInt16BE()
        if (code < 1000 || [1004, 1005, 1006].includes(code) || (code > 1014 && code < 3000) || code >= 5000) {
          return this.close(1002)
        }
        if (!isUtf8(data.subarray(2))) return this.close(1007)
      }
      return this.close(1000, data)
    }
    if (!fin) {
      this.parts.push(data)
      this.size += data.length
      return
    }
    if (this.parts.length) {
      data = Buffer.concat([...this.parts, data])
      this.parts = []
      this.size = 0
    }
    if (!isUtf8(data)) return this.close(1007)
    this.emit('text', data.toString())
  }
}

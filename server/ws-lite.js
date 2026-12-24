const { createHash } = require('node:crypto');

const maxMessage = 512 * 1024;
const maxSendQueue = 256 * 1024;
const magic = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const utf8 = new TextDecoder('utf-8', { fatal: true });

function frame(opcode, payload) {
  const length = payload.length;
  const header = Buffer.alloc(length < 126 ? 2 : length < 65536 ? 4 : 10);
  header[0] = 0x80 | opcode;
  header[1] = length < 126 ? length : length < 65536 ? 126 : 127;
  if (header.length === 4) header.writeUInt16BE(length, 2);
  if (header.length === 10) header.writeUInt32BE(length, 6);
  return Buffer.concat([header, payload]);
}

function acceptWebSocket(request, socket, head, connect) {
  const key = request.headers['sec-websocket-key'];
  if (request.method !== 'GET' || request.headers.upgrade?.toLowerCase() !== 'websocket' ||
      request.headers['sec-websocket-version'] !== '13' || typeof key !== 'string' ||
      !/^[A-Za-z0-9+/]{22}==$/.test(key) || Buffer.from(key, 'base64').length !== 16) {
    socket.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n');
    return;
  }

  const accept = createHash('sha1').update(key + magic).digest('base64');
  socket.setNoDelay(true);
  socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n' +
    'Sec-WebSocket-Accept: ' + accept + '\r\n\r\n');

  let buffer = Buffer.alloc(0);
  let fragments = null;
  let bytes = 0;
  let closing = false;
  function end(payload) {
    if (closing) return;
    closing = true;
    socket.end(frame(8, payload));
    socket.setTimeout(1000, () => socket.destroy());
  }

  function close(code = 1000) {
    const payload = Buffer.alloc(2);
    payload.writeUInt16BE(code);
    end(payload);
  }

  function sendFrame(opcode, payload) {
    if (closing || socket.destroyed) return;
    if (socket.writableLength > maxSendQueue) {
      closing = true;
      socket.destroy();
      return;
    }
    socket.write(frame(opcode, payload));
  }

  const handlers = connect({
    send: payload => sendFrame(1, Buffer.from(payload)),
    close,
    terminate: () => socket.destroy(),
    ping: () => sendFrame(9, Buffer.alloc(0)),
  });
  socket.on('error', () => socket.destroy());
  socket.on('close', handlers.close);
  socket.on('data', read);
  if (head.length) read(head);

  function read(chunk) {
    if (closing) return;
    buffer = buffer.length ? Buffer.concat([buffer, chunk]) : chunk;
    while (buffer.length >= 2 && !closing) {
      const [flags, second] = buffer;
      const opcode = flags & 15;
      const fin = Boolean(flags & 128);
      const control = opcode >= 8;
      let length = second & 127;
      let offset = 2;
      if ((flags & 112) || !(second & 128) || ![0, 1, 2, 8, 9, 10].includes(opcode) ||
          (control && (!fin || length > 125))) return close(1002);
      if (length === 126) {
        if (buffer.length < 4) return;
        length = buffer.readUInt16BE(2);
        if (length < 126) return close(1002);
        offset = 4;
      } else if (length === 127) {
        if (buffer.length < 10) return;
        if (buffer.readUInt32BE(2) !== 0) return close(1009);
        length = buffer.readUInt32BE(6);
        if (length < 65536) return close(1002);
        offset = 10;
      }
      if (length > maxMessage || (!control && bytes + length > maxMessage)) return close(1009);
      if (buffer.length < offset + 4 + length) return;
      const mask = buffer.subarray(offset, offset + 4);
      const payload = buffer.subarray(offset + 4, offset + 4 + length);
      buffer = buffer.subarray(offset + 4 + length);
      for (let i = 0; i < length; i++) payload[i] ^= mask[i & 3];

      if (opcode === 8) {
        if (length === 1) return close(1002);
        if (length > 1) {
          const code = payload.readUInt16BE();
          if (code < 1000 || code >= 5000 || (code < 3000 && ![1000, 1001, 1002, 1003, 1007, 1008, 1009, 1010, 1011, 1012, 1013, 1014].includes(code))) return close(1002);
          try { utf8.decode(payload.subarray(2)); } catch { return close(1007); }
        }
        return end(payload);
      }
      if (opcode === 9) { sendFrame(10, payload); continue; }
      if (opcode === 10) { handlers.pong(); continue; }
      if (opcode === 2) return close(1003);
      if ((opcode === 0) !== Boolean(fragments)) return close(1002);
      if (!fin) {
        if (!fragments) fragments = [];
        if (fragments.length >= 1024) return close(1009);
        fragments.push(payload);
        bytes += length;
        continue;
      }
      const message = fragments ? Buffer.concat([...fragments, payload], bytes + length) : payload;
      fragments = null;
      bytes = 0;
      let data;
      try { data = utf8.decode(message); } catch { return close(1007); }
      handlers.message(data);
    }
  }
}

module.exports = { acceptWebSocket };

import crypto from "node:crypto";
import type { IncomingMessage } from "node:http";
import type { Duplex } from "node:stream";

const WS_MAGIC = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";

export interface WsClient {
  id: string;
  sendJson: (payload: unknown) => void;
  close: () => void;
  isOpen: () => boolean;
}

function encodeFrame(opcode: number, payload: Buffer): Buffer {
  const len = payload.length;
  if (len < 126) {
    const header = Buffer.alloc(2);
    header[0] = 0x80 | opcode;
    header[1] = len;
    return Buffer.concat([header, payload]);
  }
  if (len < 65536) {
    const header = Buffer.alloc(4);
    header[0] = 0x80 | opcode;
    header[1] = 126;
    header.writeUInt16BE(len, 2);
    return Buffer.concat([header, payload]);
  }
  const header = Buffer.alloc(10);
  header[0] = 0x80 | opcode;
  header[1] = 127;
  header.writeBigUInt64BE(BigInt(len), 2);
  return Buffer.concat([header, payload]);
}

export function acceptWebSocket(
  req: IncomingMessage,
  socket: Duplex,
  head: Buffer,
  handlers: {
    onMessage: (client: WsClient, text: string) => void;
    onClose: (client: WsClient) => void;
  }
): WsClient | null {
  const key = req.headers["sec-websocket-key"];
  if (typeof key !== "string" || !key) {
    socket.destroy();
    return null;
  }

  const accept = crypto.createHash("sha1").update(key + WS_MAGIC).digest("base64");
  socket.write(
    [
      "HTTP/1.1 101 Switching Protocols",
      "Upgrade: websocket",
      "Connection: Upgrade",
      `Sec-WebSocket-Accept: ${accept}`,
      "\r\n"
    ].join("\r\n")
  );

  let open = true;
  let buffer = head.length > 0 ? Buffer.from(head) : Buffer.alloc(0);
  let fragmentedChunks: Buffer[] = [];

  const client: WsClient = {
    id: crypto.randomUUID(),
    sendJson(payload: unknown) {
      if (!open || socket.destroyed) return;
      const body = Buffer.from(JSON.stringify(payload), "utf8");
      socket.write(encodeFrame(0x1, body));
    },
    close() {
      if (!open) return;
      open = false;
      try {
        socket.write(encodeFrame(0x8, Buffer.alloc(0)));
        socket.end();
      } catch {
        socket.destroy();
      }
    },
    isOpen() {
      return open && !socket.destroyed;
    }
  };

  const cleanup = () => {
    if (!open) return;
    open = false;
    handlers.onClose(client);
  };

  const parseFrames = () => {
    while (buffer.length >= 2) {
      const b0 = buffer[0];
      const b1 = buffer[1];
      const fin = (b0 & 0x80) !== 0;
      const opcode = b0 & 0x0f;
      const masked = (b1 & 0x80) !== 0;
      let payloadLen = b1 & 0x7f;
      let offset = 2;

      if (payloadLen === 126) {
        if (buffer.length < 4) return;
        payloadLen = buffer.readUInt16BE(2);
        offset = 4;
      } else if (payloadLen === 127) {
        if (buffer.length < 10) return;
        const bigLen = buffer.readBigUInt64BE(2);
        if (bigLen > BigInt(64 * 1024 * 1024)) {
          client.close();
          return;
        }
        payloadLen = Number(bigLen);
        offset = 10;
      }

      const maskBytes = masked ? 4 : 0;
      if (buffer.length < offset + maskBytes + payloadLen) return;

      const mask = masked ? buffer.subarray(offset, offset + 4) : null;
      const dataStart = offset + maskBytes;
      const payload = Buffer.from(buffer.subarray(dataStart, dataStart + payloadLen));
      buffer = buffer.subarray(dataStart + payloadLen);

      if (mask) {
        for (let i = 0; i < payload.length; i++) {
          payload[i] ^= mask[i & 3];
        }
      }

      if (opcode === 0x8) {
        cleanup();
        socket.end();
        return;
      }
      if (opcode === 0x9) {
        if (open && !socket.destroyed) socket.write(encodeFrame(0xa, payload));
        continue;
      }
      if (opcode === 0xa) continue;

      if (opcode === 0x1 || opcode === 0x2) {
        fragmentedChunks = [payload];
        if (fin) {
          const text = Buffer.concat(fragmentedChunks).toString("utf8");
          fragmentedChunks = [];
          handlers.onMessage(client, text);
        }
      } else if (opcode === 0x0) {
        fragmentedChunks.push(payload);
        if (fin) {
          const text = Buffer.concat(fragmentedChunks).toString("utf8");
          fragmentedChunks = [];
          handlers.onMessage(client, text);
        }
      }
    }
  };

  socket.on("data", (chunk: Buffer) => {
    buffer = Buffer.concat([buffer, chunk]);
    parseFrames();
  });
  socket.on("close", cleanup);
  socket.on("end", cleanup);
  socket.on("error", cleanup);

  if (buffer.length > 0) parseFrames();
  return client;
}

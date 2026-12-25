import { createServer, type Server, type Socket } from 'node:net';

export interface FakeClamd {
  address: string;
  /** Every file received whole, as the scanner would reassemble it. */
  received: Buffer[];
  /** What to do once a file has arrived; `null` stays silent. */
  reply: string | null | ((file: Buffer) => string | null);
  close(): Promise<void>;
}

/** A stand-in for clamd that speaks `zINSTREAM`: length-prefixed chunks, ended by a zero length. */
export async function startFakeClamd(onConnection?: (socket: Socket) => void): Promise<FakeClamd> {
  const sockets = new Set<Socket>();
  const fake = { received: [] as Buffer[], reply: 'stream: OK' } as FakeClamd;
  const server: Server = createServer((socket) => {
    sockets.add(socket);
    socket.on('error', () => undefined);
    socket.on('close', () => sockets.delete(socket));
    if (onConnection) return onConnection(socket);
    let pending = Buffer.alloc(0);
    let started = false;
    const chunks: Buffer[] = [];
    socket.on('data', (data) => {
      pending = Buffer.concat([pending, data]);
      if (!started) {
        if (pending.length < 10) return;
        if (pending.subarray(0, 10).toString() !== 'zINSTREAM\0') return void socket.end('UNKNOWN COMMAND\0');
        started = true;
        pending = pending.subarray(10);
      }
      while (pending.length >= 4) {
        const length = pending.readUInt32BE(0);
        if (length === 0) {
          const file = Buffer.concat(chunks);
          fake.received.push(file);
          const reply = typeof fake.reply === 'function' ? fake.reply(file) : fake.reply;
          if (reply !== null) socket.end(`${reply}\0`);
          return;
        }
        if (pending.length < 4 + length) return;
        chunks.push(pending.subarray(4, 4 + length));
        pending = pending.subarray(4 + length);
      }
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address() as { port: number };
  fake.address = `127.0.0.1:${address.port}`;
  fake.close = () =>
    new Promise<void>((resolve) => {
      for (const socket of sockets) socket.destroy();
      server.close(() => resolve());
    });
  return fake;
}

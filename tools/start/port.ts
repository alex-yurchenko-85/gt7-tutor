import { createServer } from 'node:net';

// True when nothing listens on the port. A server of GT7 Tutor listens on 0.0.0.0, so the check binds there.
export function portFree(port: number): Promise<boolean> {
  return new Promise(done => {
    const server = createServer();
    server.once('error', () => done(false));
    server.listen({ port, host: '0.0.0.0', exclusive: true }, () => server.close(() => done(true)));
  });
}

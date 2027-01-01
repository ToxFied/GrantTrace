import { fork } from "node:child_process";
import { once } from "node:events";
import { createServer, request } from "node:http";
import type { AddressInfo } from "node:net";
import { fileURLToPath } from "node:url";

// Test runners kill their workers, even if a request is still open.
const [port] = process.argv.slice(2);
if (port === undefined) {
  const server = createServer();
  let open = 0;
  const bothOpen = new Promise<void>((resolve) => {
    server.on("request", () => {
      open += 1;
      if (open === 2) {
        resolve();
      }
    });
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const worker = fork(fileURLToPath(import.meta.url), [
    String((server.address() as AddressInfo).port),
  ]);
  await bothOpen;
  worker.kill("SIGKILL");
  await once(worker, "exit");
  server.close();
  server.closeAllConnections();
} else {
  void fetch(`http://127.0.0.1:${port}/repos/acme/api/pulls`);
  request(`http://127.0.0.1:${port}/repos/acme/api/issues`, {
    method: "POST",
  }).end();
}

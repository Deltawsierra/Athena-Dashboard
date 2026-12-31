import net from "node:net";

/**
 * A port on 127.0.0.1 for a server that is started in a process of its own and takes its port by name, so that
 * `listen(0)` is no way to give it one.
 *
 * Below 32768: from there on Linux hands ports out by itself, to every `listen(0)` and every connection of the tests
 * that run beside this one (macOS and Windows from 49152 on). A number drawn there can be taken between the draw and
 * the server's start, and the server then ends before it answers. And tried: one that is taken is not given out.
 */
const FROM = 20_000, UP_TO = 32_000;

const isFree = (port: number): Promise<boolean> =>
  new Promise((resolve) => {
    const probe = net.createServer();
    probe.once("error", () => resolve(false));
    probe.listen(port, "127.0.0.1", () => probe.close(() => resolve(true)));
  });

export async function aFreePort(): Promise<number> {
  for (let tried = 0; tried < 50; tried += 1) {
    const port = FROM + Math.floor(Math.random() * (UP_TO - FROM));
    if (await isFree(port)) return port;
  }
  throw new Error(`no free port between ${FROM} and ${UP_TO} in 50 draws`);
}

import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";

// Replică exactă a clasificării din pages/api/*.js
const isTimeout = (err) => err?.name === "TimeoutError";

// Server local care primește conexiuni dar nu răspunde niciodată
async function startHangingServer() {
  const server = http.createServer(() => {
    // intenționat: niciun răspuns, ține socketul deschis
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  return server;
}

test("fetch către server care nu răspunde => TimeoutError la expirare", async () => {
  const server = await startHangingServer();
  const { port } = server.address();
  try {
    let caught = null;
    try {
      await fetch(`http://127.0.0.1:${port}/`, {
        signal: AbortSignal.timeout(500),
      });
    } catch (err) {
      caught = err;
    }
    assert.notEqual(caught, null, "fetch trebuia să respingă");
    assert.equal(isTimeout(caught), true, `name=${caught?.name}, message=${caught?.message}`);
    assert.equal(caught.name, "TimeoutError");
  } finally {
    server.close();
  }
});

test("conexiune refuzată (ECONNREFUSED) NU este clasificată TimeoutError", async () => {
  // găsim un port garantat liber și îl eliberăm înainte de apel
  const temp = http.createServer();
  await new Promise((resolve) => temp.listen(0, "127.0.0.1", resolve));
  const { port } = temp.address();
  await new Promise((resolve) => temp.close(resolve));

  let caught = null;
  try {
    await fetch(`http://127.0.0.1:${port}/`, {
      signal: AbortSignal.timeout(5000),
    });
  } catch (err) {
    caught = err;
  }

  assert.notEqual(caught, null, "fetch trebuia să respingă");
  assert.equal(
    isTimeout(caught),
    false,
    `o conexiune refuzată nu trebuie să fie TimeoutError (primit: ${caught?.name})`
  );
  const details = JSON.stringify({
    name: caught?.name ?? null,
    message: caught?.message ?? null,
    causeCode: caught?.cause?.code ?? null,
  });
  assert.match(details, /ECONNREFUSED|ETIMEDOUT/i);
});

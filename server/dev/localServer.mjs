/**
 * 本機測試用的服務端：與 Worker 相同的驗票與 API，資料只存在記憶體，每個帳號的請求依序處理。
 * 用法：node server/dev/localServer.mjs <port> <大廳網址> <允許的前端來源，逗號分隔>
 */
import http from 'node:http';
import { createApp, handleAccountRequest } from '../src/api.js';
import { createLobbyVerifier } from '../src/lobbyTicket.js';

const [port = '8797', lobbyOrigin = 'http://localhost:8800', origins = 'http://localhost:3176'] = process.argv.slice(2);

const stores = new Map();
const queues = new Map();

function storeFor(id) {
  if (!stores.has(id)) {
    const data = new Map();
    stores.set(id, { get: async (key) => structuredClone(data.get(key)), put: async (key, value) => void data.set(key, structuredClone(value)) });
  }
  return stores.get(id);
}

function serialized(id, task) {
  const run = (queues.get(id) ?? Promise.resolve()).then(task, task);
  queues.set(id, run.catch(() => {}));
  return run;
}

const app = createApp({
  verify: createLobbyVerifier({ origin: lobbyOrigin }),
  allowedOrigins: origins.split(',').map((value) => value.trim()).filter(Boolean),
  dispatch: (account, request) => serialized(account.id, () => handleAccountRequest(account, request, storeFor(account.id))),
});

const server = http.createServer(async (req, res) => {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const body = chunks.length > 0 ? Buffer.concat(chunks) : undefined;
  const request = new Request(`http://localhost:${port}${req.url}`, {
    method: req.method,
    headers: Object.entries(req.headers).flatMap(([key, value]) => (Array.isArray(value) ? value.map((v) => [key, v]) : [[key, value]])),
    body: req.method === 'GET' || req.method === 'HEAD' ? undefined : body,
  });
  const response = await app(request);
  res.writeHead(response.status, Object.fromEntries(response.headers));
  res.end(Buffer.from(await response.arrayBuffer()));
});

server.listen(Number(port), 'localhost', () => {
  console.log(`cycling local server on http://localhost:${port}，大廳 ${lobbyOrigin}`);
});
import { createTiMatServer } from '../desktop/server.mjs';
const s = createTiMatServer({ dataRoot: process.cwd() + '/.timat-do', staticRoot: process.cwd() + '/dist' });
const { port } = await s.listen(8453);
console.log('http://127.0.0.1:' + port);

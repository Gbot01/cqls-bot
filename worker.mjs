// La recherche tourne à part pour que le site reste disponible
import { parentPort, workerData } from 'node:worker_threads';
import { solve } from './solver.mjs';
try { parentPort.postMessage({ results: await solve(workerData.items, workerData.sets, workerData.req) }); }
catch (e) { parentPort.postMessage({ error: e.message }); }

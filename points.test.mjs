import test from 'node:test'; import assert from 'node:assert';
import { classic } from './points.mjs';
test('300 dans la stat, 395 en vitalité', () => assert.deepEqual(classic(200,['Agilité']), {'Vitalité':395,'Agilité':300}));

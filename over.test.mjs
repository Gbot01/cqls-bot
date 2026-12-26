import test from 'node:test'; import assert from 'node:assert';
import { withOver } from './over.mjs';
const v = n => withOver({slot:'Cape',stats:{'Vitalité':n}}).stats['Vitalité'];
test('over vita', () => { assert.equal(v(350),450); assert.equal(v(450),450); });

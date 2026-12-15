import type { Adapter } from '../types.js';
import { ashby } from './ashby.js';
import { greenhouse } from './greenhouse.js';
import { lever } from './lever.js';

export const adapters: Partial<Record<string, Adapter>> = { greenhouse, lever, ashby };
export { ashby, greenhouse, lever };

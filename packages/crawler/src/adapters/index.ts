import type { Adapter } from '../types.js';
import { ashby } from './ashby.js';
import { greenhouse } from './greenhouse.js';
import { lever } from './lever.js';
import { workday } from './workday.js';

export const adapters: Partial<Record<string, Adapter>> = { greenhouse, lever, ashby, workday };
export { ashby, greenhouse, lever, workday };

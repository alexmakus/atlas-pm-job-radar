import type { Adapter } from '../types.js';
import { ashby } from './ashby.js';
import { bamboohr } from './bamboohr.js';
import { greenhouse } from './greenhouse.js';
import { icims } from './icims.js';
import { lever } from './lever.js';
import { oracle } from './oracle.js';
import { rippling } from './rippling.js';
import { smartrecruiters } from './smartrecruiters.js';
import { parseWorkdayToken, workday } from './workday.js';

export const adapters: Partial<Record<string, Adapter>> = {
  greenhouse,
  lever,
  ashby,
  workday,
  oracle,
  smartrecruiters,
  icims,
  rippling,
  bamboohr,
};
export { ashby, bamboohr, greenhouse, icims, lever, oracle, rippling, smartrecruiters, workday };
export { parseWorkdayToken };

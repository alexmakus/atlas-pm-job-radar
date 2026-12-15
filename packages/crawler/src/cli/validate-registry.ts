import { loadRegistry, validateRegistry } from '../registry.js';

const path = process.argv[2] ?? 'data/companies.yaml';
const errors = validateRegistry(loadRegistry(path), 'data/schema/companies.schema.json');
if (errors.length) {
  console.error(`${path}: ${errors.length} problem(s)\n` + errors.join('\n'));
  process.exit(1);
}
console.log(`${path}: valid`);

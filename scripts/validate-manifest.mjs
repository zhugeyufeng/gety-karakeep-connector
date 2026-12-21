import fs from 'node:fs';
import Ajv from 'ajv/dist/2020.js';
const ajv = new Ajv({ strict: false, formats: { uint64: true, uint32: true } });
const read = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
const manifest = read('manifest.json');
if (!ajv.validate(read('vendor/gety-deno/manifest.schema.json'), manifest)) {
	throw new Error(JSON.stringify(ajv.errors));
}
if (!fs.existsSync(manifest.entry)) throw new Error('Entry missing');
console.log('Manifest schema and entry: valid');

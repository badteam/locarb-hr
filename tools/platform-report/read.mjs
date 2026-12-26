// Prints the JSON that dp_load takes from a report file: node tools/platform-report/read.mjs report.xlsx [url of the file] > report.json
// Then in Supabase: select private.dp_load_core('<json>'::jsonb);  (only with Badr's yes; the JSON never goes into this public repository)
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import '../../vps/my/platforms/reader.js';
const R = globalThis.PlatformReader;
const [file, url] = process.argv.slice(2);
const P = [['keeta', 'كيتا', 'Keeta'], ['talabat', 'طلبات', 'Talabat'], ['snoonu', 'سنونو', 'Snoonu'], ['deliveroo', 'ديليفرو', 'Deliveroo']].map(([key, ar, en]) => ({ key, ar, en }));
const x = await R.read(readFileSync(file), P);
if (x.skipped.length || x.oddBranches.length) console.error('check:', x.skipped, x.oddBranches);
console.log(JSON.stringify({ platform: x.platform, day: x.day, covers: x.covers, file_name: basename(file), url, orders: x.orders, cases: x.cases }));

// One-off quality check for AI outfit pictures. See docs/ai-pictures.md.
// node run.mjs <output folder> <plan.json>
// Every job is sent once. A job that is already in the ledger is never sent again, whatever its outcome.
import { readFile, writeFile, appendFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { photoPrompt, editPrompt, inspirationPrompt } from './prompts.mjs';

const [outDir, planFile] = process.argv.slice(2);
if (!outDir || !planFile) throw new Error('Usage: node run.mjs <output folder> <plan.json>');
const key = process.env.OPENAI_API_KEY;
if (!key) throw new Error('OPENAI_API_KEY is not set');

const CONCURRENCY = 8;
const RATE = { text: 5, image: 8, output: 30 }; // US dollars per million tokens, 2026-12-26
const cases = JSON.parse(await readFile(new URL('./cases.json', import.meta.url), 'utf8'));
const jobs = JSON.parse(await readFile(planFile, 'utf8'));
const ledger = path.join(outDir, 'ledger.jsonl');
await mkdir(outDir, { recursive: true });
const seen = new Set(existsSync(ledger)
  ? (await readFile(ledger, 'utf8')).trim().split('\n').filter(Boolean).map(line => JSON.parse(line).id) : []);
const log = entry => appendFile(ledger, JSON.stringify(entry) + '\n');

async function request(job) {
  const body = { model: job.model, quality: job.quality, size: '1152x1536', n: 1, output_format: 'png' };
  if (job.complexity) body.complexity = job.complexity;
  if (job.type === 'photo') return ['generations', { ...body, prompt: photoPrompt(cases, job.case) }];
  if (job.type === 'inspiration') return ['generations', { ...body, prompt: inspirationPrompt(cases.inspiration[job.case]) }];
  const edit = cases.edits[job.case];
  const photo = await readFile(path.join(outDir, 'photos', `${edit.photo}.jpg`));
  return ['edits', {
    ...body, store: false, prompt: editPrompt(edit.ask),
    images: [{ image_url: `data:image/jpeg;base64,${photo.toString('base64')}` }]
  }];
}

async function run(job) {
  const [endpoint, body] = await request(job);
  const base = { ...job, at: new Date().toISOString() };
  await log({ ...base, state: 'sent' });
  const start = performance.now();
  try {
    const response = await fetch(`https://api.openai.com/v1/images/${endpoint}`, {
      method: 'POST', body: JSON.stringify(body), signal: AbortSignal.timeout(300_000),
      headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' }
    });
    const result = await response.json();
    const seconds = +((performance.now() - start) / 1000).toFixed(1);
    if (!response.ok) {
      const { code, type, moderation_details } = result.error ?? {};
      await log({ ...base, state: 'failed', status: response.status, code, type, moderation_details, seconds });
      return console.log(job.id, 'FAILED', response.status, code);
    }
    await writeFile(path.join(outDir, `${job.id}.png`), Buffer.from(result.data[0].b64_json, 'base64'));
    const u = result.usage;
    const text = u.input_tokens_details?.text_tokens ?? 0, image = u.input_tokens_details?.image_tokens ?? 0;
    const usd = +((text * RATE.text + image * RATE.image + u.output_tokens * RATE.output) / 1e6).toFixed(4);
    await log({ ...base, state: 'done', seconds, usd, text, image, output: u.output_tokens });
    console.log(job.id, `${seconds}s`, `$${usd}`);
  } catch (error) {
    await log({ ...base, state: 'unknown', error: error.name, seconds: +((performance.now() - start) / 1000).toFixed(1) });
    console.log(job.id, 'UNKNOWN OUTCOME', error.name);
  }
}

const queue = jobs.filter(job => !seen.has(job.id));
console.log(`${queue.length} to send, ${jobs.length - queue.length} already in the ledger`);
await Promise.all(Array.from({ length: CONCURRENCY }, async () => { while (queue.length) await run(queue.shift()); }));

// One JSON line per finished test, for the HTML report that run.mjs writes
export default async function* lines(source) {
  for await (const { type, data } of source) {
    if ((type !== 'test:pass' && type !== 'test:fail') || data.nesting) continue
    yield JSON.stringify({ name: data.name, ok: type === 'test:pass', skip: data.skip !== undefined, ms: Math.round(data.details?.duration_ms ?? 0), error: String(data.details?.error?.cause?.stack ?? data.details?.error?.message ?? '').slice(0, 4000) }) + '\n'
  }
}

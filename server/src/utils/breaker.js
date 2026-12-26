// Circuit breaker for outside services (mail server, Google, S3, …). After `fails` connection problems in a row the
// service is left alone for `coolMs`: callers get an error at once instead of each waiting for a timeout.
// Then one call is let through; if it works, everything is normal again.
export class CircuitOpenError extends Error {
  constructor(name) { super(`${name} is not reachable right now. It is tried again shortly.`); this.name = 'CircuitOpenError' }
}
const NETWORK = /^(ECONN|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|EPIPE|EHOSTUNREACH|ENETUNREACH|ESOCKET|EDNS|UND_ERR)/
/** the service could not be reached (a "no" from it, e.g. a wrong address, is an answer and does not count) */
export const isOutage = e => NETWORK.test(e?.code ?? '') || NETWORK.test(e?.cause?.code ?? '') || ['TimeoutError', 'AbortError'].includes(e?.name) || e?.message === 'fetch failed' || e?.status >= 500 || e?.$metadata?.httpStatusCode >= 500

export function breaker(name, { fails = 5, coolMs = 30_000, counts = isOutage } = {}) {
  let bad = 0, openUntil = 0, probing = false
  const run = async fn => {
    if (openUntil && (Date.now() < openUntil || probing)) throw new CircuitOpenError(name)
    const probe = openUntil > 0
    probing = probe
    try {
      const out = await fn()
      bad = 0; openUntil = 0
      return out
    } catch (e) {
      if (!counts(e)) { bad = 0; openUntil = 0 }
      else if (++bad >= fails || probe) { openUntil = Date.now() + coolMs; console.warn(`⚡ ${name}: not reachable, left alone for ${coolMs / 1000} s`) }
      throw e
    } finally { if (probe) probing = false }
  }
  run.isOpen = () => openUntil > Date.now()
  return run
}

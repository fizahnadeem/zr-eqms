// Stack checks only: newer Node versions on Windows do not resolve *.localhost names (browsers do, by RFC 6761),
// so Playwright's Node-side requests to https://eqms.localhost:8443 fail with ENOTFOUND. Answer them with loopback.
import dns from 'node:dns'

const original = dns.lookup
dns.lookup = function lookup(hostname, options, callback) {
  if (typeof options === 'function') [options, callback] = [{}, options]
  if (typeof hostname === 'string' && hostname.endsWith('.localhost')) {
    const all = typeof options === 'object' && options?.all
    return process.nextTick(() => (all ? callback(null, [{ address: '127.0.0.1', family: 4 }]) : callback(null, '127.0.0.1', 4)))
  }
  return original.call(this, hostname, options, callback)
}

// Playwright asks through the promise API ({ all: true, family }).
const originalPromise = dns.promises.lookup
dns.promises.lookup = async function lookup(hostname, options) {
  if (typeof hostname === 'string' && hostname.endsWith('.localhost')) {
    const family = typeof options === 'object' ? options?.family : options
    if (family === 6) return options?.all ? [] : Promise.reject(Object.assign(new Error('ENOTFOUND'), { code: 'ENOTFOUND' }))
    return options?.all ? [{ address: '127.0.0.1', family: 4 }] : { address: '127.0.0.1', family: 4 }
  }
  return originalPromise.call(this, hostname, options)
}

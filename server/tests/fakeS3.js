// A stand-in for AWS S3 for the tests: keeps files in memory and speaks the few requests the API uses.
import http from 'node:http'
import crypto from 'node:crypto'

const xml = s => s.replace(/[<>&"]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' })[c])
const unxml = s => s.replace(/&(lt|gt|amp|quot|apos|#39);/g, (_, n) => ({ lt: '<', gt: '>', amp: '&', quot: '"', apos: "'", '#39': "'" })[n])

export async function fakeS3() {
  const files = new Map() // "bucket/key" → { body, type, etag, date }
  const buckets = new Set()
  const calls = []
  const put = (bucket, key, body, { type = 'application/octet-stream', etag, date = new Date() } = {}) => {
    buckets.add(bucket)
    files.set(`${bucket}/${key}`, { body: Buffer.from(body), type, date, etag: etag ?? crypto.createHash('md5').update(body).digest('hex') })
  }
  const server = http.createServer((req, res) => {
    const parts = []
    req.on('data', p => parts.push(p)).on('end', () => {
      const u = new URL(req.url, 'http://x'), [, bucket, ...rest] = u.pathname.split('/').map(decodeURIComponent), key = rest.join('/')
      let body = Buffer.concat(parts)
      if (/aws-chunked/.test(req.headers['content-encoding'] ?? '')) { // "<size hex>\r\n<data>\r\n…0\r\n"
        const out = []
        for (let at = 0; ;) { const end = body.indexOf('\r\n', at), size = parseInt(body.subarray(at, end).toString(), 16); if (!size) break; out.push(body.subarray(end + 2, end + 2 + size)); at = end + 4 + size }
        body = Buffer.concat(out)
      }
      calls.push(`${req.method} ${key || u.search}`)
      const send = (status, text = '') => res.writeHead(status, { 'Content-Type': 'application/xml' }).end(text)
      const miss = code => send(404, `<Error><Code>${code}</Code><Message>${code}</Message></Error>`)
      if (!bucket) return send(200, `<ListAllMyBucketsResult><Buckets>${[...buckets].map(b => `<Bucket><Name>${b}</Name></Bucket>`).join('')}</Buckets></ListAllMyBucketsResult>`)
      if (!key && req.method === 'PUT') { buckets.add(bucket); return send(200) }
      if (!buckets.has(bucket)) return miss('NoSuchBucket')
      if (!key && req.method === 'HEAD') return send(200)
      if (!key && req.method === 'DELETE') { buckets.delete(bucket); return send(204) }
      if (!key && req.method === 'POST') { for (const m of body.toString().matchAll(/<Key>([^<]*)<\/Key>/g)) files.delete(`${bucket}/${unxml(m[1])}`); return send(200, '<DeleteResult></DeleteResult>') }
      if (!key) {
        const prefix = u.searchParams.get('prefix') ?? '', by = u.searchParams.get('delimiter'), from = Number(u.searchParams.get('continuation-token') ?? 0)
        const all = [...files.keys()].filter(k => k.startsWith(`${bucket}/${prefix}`)).map(k => k.slice(bucket.length + 1)).sort()
        const groups = by ? [...new Set(all.filter(k => k.slice(prefix.length).includes(by)).map(k => prefix + k.slice(prefix.length).split(by)[0] + by))] : []
        const keys = by ? all.filter(k => !k.slice(prefix.length).includes(by)) : all, page = keys.slice(from, from + 5) // small pages: the paging is tested too
        return send(200, `<ListBucketResult><KeyCount>${page.length}</KeyCount><IsTruncated>${from + 5 < keys.length}</IsTruncated>${from + 5 < keys.length ? `<NextContinuationToken>${from + 5}</NextContinuationToken>` : ''}
          ${page.map(k => { const f = files.get(`${bucket}/${k}`); return `<Contents><Key>${xml(k)}</Key><Size>${f.body.length}</Size><ETag>&quot;${f.etag}&quot;</ETag><LastModified>${f.date.toISOString()}</LastModified></Contents>` }).join('')}
          ${groups.map(g => `<CommonPrefixes><Prefix>${xml(g)}</Prefix></CommonPrefixes>`).join('')}</ListBucketResult>`)
      }
      if (req.method === 'PUT' && req.headers['x-amz-copy-source']) {
        const from = files.get(decodeURIComponent(req.headers['x-amz-copy-source']).replace(/^\//, ''))
        if (!from) return miss('NoSuchKey')
        files.set(`${bucket}/${key}`, { ...from, date: new Date() })
        return send(200, `<CopyObjectResult><ETag>&quot;${from.etag}&quot;</ETag></CopyObjectResult>`)
      }
      if (req.method === 'PUT') { put(bucket, key, body, { type: req.headers['content-type'] }); return res.writeHead(200, { ETag: `"${files.get(`${bucket}/${key}`).etag}"` }).end() }
      if (req.method === 'DELETE') { files.delete(`${bucket}/${key}`); return send(204) }
      const f = files.get(`${bucket}/${key}`)
      if (!f) return req.method === 'HEAD' ? res.writeHead(404).end() : miss('NoSuchKey')
      res.writeHead(200, { 'Content-Type': f.type, 'Content-Length': f.body.length, ETag: `"${f.etag}"`, 'Last-Modified': f.date.toUTCString() }).end(req.method === 'HEAD' ? undefined : f.body)
    })
  })
  await new Promise(r => server.listen(0, '127.0.0.1', r))
  return { url: `http://127.0.0.1:${server.address().port}`, put, files, buckets, calls, keys: bucket => [...files.keys()].filter(k => k.startsWith(`${bucket}/`) && !k.endsWith('/')).map(k => k.slice(bucket.length + 1)).sort(), close: () => new Promise(r => { server.closeAllConnections(); server.close(r) }) }
}

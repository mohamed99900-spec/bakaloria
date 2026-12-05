import json, subprocess, time, sys, urllib.request

TOK = open('/home/sandbox/.vault/cloudflare-wrangler-deploy-8ab334/password').read().strip()
A = '04412dd3238c05f57f7e758118e600d3'
NS = '3876593448ac4208bfb599a26477b2d6'

# 1) upload client to KV vendor:app.js
src = sys.argv[1] if len(sys.argv) > 1 else '/downloads/bk/app.cert4.js'
data = open(src, 'rb').read()
req = urllib.request.Request(
    'https://api.cloudflare.com/client/v4/accounts/%s/storage/kv/namespaces/%s/values/vendor%%3Aapp.js' % (A, NS),
    data=data, method='PUT',
    headers={'Authorization': 'Bearer ' + TOK, 'content-type': 'application/javascript'})
r = json.loads(urllib.request.urlopen(req, timeout=90).read())
print('kv vendor:app.js', r.get('success'), r.get('errors'))

# 2) bump cache marker
p = '/downloads/bk/index.js'
s = open(p, encoding='utf-8').read()
old = 'vendor/app.js?v=c7'
new = 'vendor/app.js?v=c8'
if old in s:
    s = s.replace(old, new)
    open(p, 'w', encoding='utf-8').write(s)
    print('bumped marker ->', new)
else:
    print('marker already', new if new in s else 'unknown')

# 3) deploy worker
rr = subprocess.run(['curl', '-s', '-o', '/tmp/dep9.json', '-w', '%{http_code}', '-X', 'PUT',
                     'https://api.cloudflare.com/client/v4/accounts/%s/workers/scripts/bakaloria' % A,
                     '-H', 'Authorization: Bearer ' + TOK,
                     '-F', 'metadata=@/downloads/bk/meta6.json;type=application/json',
                     '-F', 'index.js=@/downloads/bk/index.js;type=application/javascript+module'],
                    capture_output=True, text=True)
print('deploy http', rr.stdout)
d = json.load(open('/tmp/dep9.json'))
print('success', d.get('success'), json.dumps(d.get('errors'))[:400])
time.sleep(4)

# 4) verify served client has new cert
UA = 'Mozilla/5.0 Chrome/120'
for path in ['/vendor/app.js?v=c8', '/vendor/app.js']:
    r2 = subprocess.run(['curl', '-s', '-A', UA, 'https://bakaloria.mofarag.workers.dev' + path],
                        capture_output=True)
    body = r2.stdout
    print(path, len(body), 'cert_marker=%d' % body.count(b'CERTIFICATE OF APPRECIATION'),
          'shukr=%d' % body.count(b'\\u0634\\u0643\\u0631 \\u0648\\u062a\\u0642\\u062f\\u064a\\u0631'),
          'raw_shukr=%d' % body.count('شكر وتقدير'.encode()))

import json, os, urllib.request, sys

CF = open('/home/sandbox/.vault/cloudflare-wrangler-deploy-8ab334/password').read().strip()
A = '04412dd3238c05f57f7e758118e600d3'
NS = '3876593448ac4208bfb599a26477b2d6'
ROOT = '/downloads/bk'

state = json.load(open(ROOT + '/uploaded_local.json')) if os.path.exists(ROOT + '/uploaded_local.json') else {}
items = []
for fn in os.listdir(ROOT + '/ocrlocal'):
    bid = fn.replace('.json', '')
    d = json.load(open(ROOT + '/ocrlocal/' + fn))
    for lid, txt in d.items():
        if not txt or len(txt) < 400:
            continue
        if state.get(lid) == len(txt):
            continue
        items.append((lid, txt))
if not items:
    print('nothing new')
    sys.exit(0)
body = json.dumps([{'key': 'ocr:' + lid, 'value': t} for lid, t in items]).encode()
req = urllib.request.Request(
    f'https://api.cloudflare.com/client/v4/accounts/{A}/storage/kv/namespaces/{NS}/bulk',
    data=body, method='PUT',
    headers={'Authorization': 'Bearer ' + CF, 'content-type': 'application/json'})
r = json.loads(urllib.request.urlopen(req, timeout=90).read())
print('bulk', r.get('success'), len(items))
if r.get('success'):
    for lid, t in items:
        state[lid] = len(t)
    json.dump(state, open(ROOT + '/uploaded_local.json', 'w'))
print('local lessons uploaded', len(state))

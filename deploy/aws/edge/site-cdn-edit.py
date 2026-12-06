"""JSON edits for site-cdn.sh (run as `python3 -I site-cdn-edit.py <op> ...`). No network. A secret goes in and out
through files the caller made 0600; this never prints one."""
import copy, glob, json, os, secrets, sys

DIR = os.path.dirname(os.path.abspath(__file__))
HEADER = 'X-Jeffi-Edge'
KEY = 'EDGE_ORIGIN_SECRET'
SHIELD = 'ap-south-1'
ALL_VIEWER = '216adef6-5c7f-47e4-b989-5492eafa07d3'
ALL_VIEWER_CF = '33f36d7e-f396-46d9-90e0-52428a34d9dc'  # Managed-AllViewerAndCloudFrontHeaders-2022-06
CACHING_DISABLED = '4135ea2d-6df8-44a3-9df3-4b5a84be39ad'
CACHING_OPTIMIZED = '658327ea-f89d-4fab-a63d-7e88639e58f6'
S3_ORIGIN = 'jeffi-edge-pages'
ERR_PATH, ERR_PAGE, IMG_PATH = '/edge-errors/*', '/edge-errors/503.html', '/_next/image*'
# Cache-key headers (quota 10). The storefront lays out phones differently and caches only when this header agrees with
# its own User-Agent reading. A header in the cache key is also sent to the origin, and the origin request policy
# (AllViewerAndCloudFrontHeaders) forwards every CloudFront-* header besides.
HEADERS = ['Host', 'CloudFront-Is-Mobile-Viewer']
# Cache-key cookies (quota 10): every session cookie the apex hosts can carry, plus the locale. Left out: admin_sid_t
# (tenant admin hosts only, never on this distribution) and the session-binding cookies (only ever set next to a *_sid).
COOKIES = ['user_sid', 'business_sid', 'owner_sid', 'admin_sid', 'staff_sid', 'vault_sid', 'controller_sid', 'jeffi_locale']
# Quota 10 too. utm_id and the rarer utm_* names are left out: they fragment the cache, never change content.
TRACKING = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'fbclid', 'gclid', 'gbraid', 'wbraid', 'msclkid']
BODIES = {'rate-html': ('TEXT_HTML', '429.html'), 'rate-json': ('APPLICATION_JSON', '429.json')}
assert len(HEADERS) <= 10 and len(COOKIES) <= 10 and len(TRACKING) <= 10


def opts(argv):
    return {argv[i][2:].replace('-', '_'): argv[i + 1] for i in range(0, len(argv), 2)}


def policy(kind):
    keyed = lambda **kw: {'EnableAcceptEncodingGzip': False, 'EnableAcceptEncodingBrotli': False, **kw}
    none = {'CookieBehavior': 'none'}
    if kind == 'site':
        return {
            'Name': 'jeffi-site-pages', 'Comment': 'Jeffi pages: TTL from the origin Cache-Control (s-maxage), keyed on Host, phone or not, session and locale cookies, query strings except tracking',
            'MinTTL': 0, 'DefaultTTL': 0, 'MaxTTL': 86400,
            'ParametersInCacheKeyAndForwardedToOrigin': keyed(
                EnableAcceptEncodingGzip=True, EnableAcceptEncodingBrotli=True,
                HeadersConfig={'HeaderBehavior': 'whitelist', 'Headers': {'Quantity': len(HEADERS), 'Items': HEADERS}},
                CookiesConfig={'CookieBehavior': 'whitelist', 'Cookies': {'Quantity': len(COOKIES), 'Items': COOKIES}},
                QueryStringsConfig={'QueryStringBehavior': 'allExcept', 'QueryStrings': {'Quantity': len(TRACKING), 'Items': TRACKING}}),
        }
    return {
        'Name': 'jeffi-site-images', 'Comment': 'next/image output: the format follows Accept, so Accept is in the key',
        'MinTTL': 0, 'DefaultTTL': 86400, 'MaxTTL': 31536000,
        'ParametersInCacheKeyAndForwardedToOrigin': keyed(
            HeadersConfig={'HeaderBehavior': 'whitelist', 'Headers': {'Quantity': 1, 'Items': ['Accept']}},
            CookiesConfig=none, QueryStringsConfig={'QueryStringBehavior': 'all'}),
    }


def behaviours(c):
    b = c.get('CacheBehaviors') or {'Quantity': 0}
    return b.get('Items') or []


def set_behaviours(c, items):
    c['CacheBehaviors'] = {'Quantity': len(items), **({'Items': items} if items else {})}


def new_behaviour(path, origin, **kw):
    return {'PathPattern': path, 'TargetOriginId': origin, 'ViewerProtocolPolicy': 'redirect-to-https',
            'AllowedMethods': {'Quantity': 2, 'Items': ['GET', 'HEAD'], 'CachedMethods': {'Quantity': 2, 'Items': ['GET', 'HEAD']}},
            'SmoothStreaming': False, 'Compress': True, 'FieldLevelEncryptionId': '',
            'LambdaFunctionAssociations': {'Quantity': 0}, 'FunctionAssociations': {'Quantity': 0},
            'TrustedSigners': {'Enabled': False, 'Quantity': 0}, 'TrustedKeyGroups': {'Enabled': False, 'Quantity': 0}, **kw}


def viewer_request(b):
    return next((i for i in (b.get('FunctionAssociations') or {}).get('Items') or [] if i['EventType'] == 'viewer-request'), None)


def attach_viewer_function(name, b, arn, notes):
    cur = viewer_request(b)
    if cur and cur['FunctionARN'] != arn:
        notes.append(f'behaviour {name}: keeps its own viewer-request function {cur["FunctionARN"].rsplit("/", 1)[-1]}, so X-Forwarded-Host is not stripped there')
    elif not cur:
        items = ((b.get('FunctionAssociations') or {}).get('Items') or []) + [{'FunctionARN': arn, 'EventType': 'viewer-request'}]
        b['FunctionAssociations'] = {'Quantity': len(items), 'Items': items}
        notes.append(f'behaviour {name}: viewer-request function {arn.rsplit("/", 1)[-1]} (www redirect, strips X-Forwarded-Host)')


def stage(c, a, notes):
    d = c['DefaultCacheBehavior']
    if d.get('ForwardedValues'):
        sys.exit('the default behaviour still uses legacy forwarded values; move it to a cache policy first')
    secret = open(a['secret_file']).read().strip() if a.get('secret_file') else None
    for o in c['Origins']['Items']:
        if 'CustomOriginConfig' not in o:
            continue
        hs = (o.get('CustomHeaders') or {}).get('Items') or []
        have = next((h for h in hs if h['HeaderName'].lower() == HEADER.lower()), None)
        if secret is None:
            notes.append(f'origin {o["Id"]}: header {HEADER} {"kept" if have else "added"} (value: the stored {KEY})')
        elif have and have['HeaderValue'] == secret:
            notes.append(f'origin {o["Id"]}: header {HEADER} already set')
        else:
            hs = [h for h in hs if h['HeaderName'].lower() != HEADER.lower()] + [{'HeaderName': HEADER, 'HeaderValue': secret}]
            o['CustomHeaders'] = {'Quantity': len(hs), 'Items': hs}
            notes.append(f'origin {o["Id"]}: header {HEADER} {"replaced" if have else "added"}')
        want = {'Enabled': True, 'OriginShieldRegion': SHIELD}
        if o.get('OriginShield') != want:
            o['OriginShield'] = want
            notes.append(f'origin {o["Id"]}: Origin Shield {SHIELD}')
    s3 = {'Id': S3_ORIGIN, 'DomainName': a['bucket_domain'], 'OriginPath': '', 'CustomHeaders': {'Quantity': 0},
          'S3OriginConfig': {'OriginAccessIdentity': ''}, 'OriginAccessControlId': a['oac_id'],
          'ConnectionAttempts': 3, 'ConnectionTimeout': 10, 'OriginShield': {'Enabled': False}}
    items = [o for o in c['Origins']['Items'] if o['Id'] != S3_ORIGIN]
    if next((o for o in c['Origins']['Items'] if o['Id'] == S3_ORIGIN), None) != s3:
        notes.append(f'origin {S3_ORIGIN}: private S3 through OAC')
    c['Origins'] = {'Quantity': len(items) + 1, 'Items': items + [s3]}
    err = new_behaviour(ERR_PATH, S3_ORIGIN, CachePolicyId=CACHING_OPTIMIZED)
    rest = [b for b in behaviours(c) if b['PathPattern'] != ERR_PATH]
    if next((b for b in behaviours(c) if b['PathPattern'] == ERR_PATH), None) != err:
        notes.append(f'behaviour {ERR_PATH}: {S3_ORIGIN}, CachingOptimized')
    set_behaviours(c, [err] + rest)
    for name, b in [('default', d)] + [(b['PathPattern'], b) for b in behaviours(c)]:
        if name == 'default' or b.get('OriginRequestPolicyId') == ALL_VIEWER:
            if b.get('OriginRequestPolicyId') != ALL_VIEWER_CF:
                notes.append(f'behaviour {name}: origin request policy {b.get("OriginRequestPolicyId") or "none"} -> AllViewerAndCloudFrontHeaders-2022-06')
                b['OriginRequestPolicyId'] = ALL_VIEWER_CF
    for name, b in [('default', d)] + [(b['PathPattern'], b) for b in behaviours(c) if b['TargetOriginId'] != S3_ORIGIN]:
        attach_viewer_function(name, b, a['function_arn'], notes)
    if c.get('WebACLId') != a['acl_arn']:
        notes.append(f'web ACL {a["acl_arn"].rsplit("/", 2)[-2]} associated')
        c['WebACLId'] = a['acl_arn']
    notes.append('caching is not touched: the default behaviour keeps ' + ('CachingDisabled' if d.get('CachePolicyId') == CACHING_DISABLED else f'cache policy {d.get("CachePolicyId")}'))


def cache_on(c, a, notes):
    d = c['DefaultCacheBehavior']
    if not any(o['Id'] == S3_ORIGIN for o in c['Origins']['Items']) or not any(b['PathPattern'] == ERR_PATH for b in behaviours(c)) or d.get('OriginRequestPolicyId') != ALL_VIEWER_CF:
        sys.exit('run stage first (S3 error-page origin, /edge-errors/* behaviour and the origin request policy are not all in place)')
    if d.get('CachePolicyId') != a['site_policy']:
        notes.append(f'default behaviour: cache policy {d.get("CachePolicyId")} -> jeffi-site-pages')
        d['CachePolicyId'] = a['site_policy']
    vr = viewer_request(d)
    img = new_behaviour(IMG_PATH, d['TargetOriginId'], ViewerProtocolPolicy=d.get('ViewerProtocolPolicy', 'redirect-to-https'),
                        Compress=False, CachePolicyId=a['image_policy'], OriginRequestPolicyId=ALL_VIEWER_CF,
                        **({'FunctionAssociations': {'Quantity': 1, 'Items': [vr]}} if vr else {}))
    rest = [b for b in behaviours(c) if b['PathPattern'] != IMG_PATH]
    if next((b for b in behaviours(c) if b['PathPattern'] == IMG_PATH), None) != img:
        notes.append(f'behaviour {IMG_PATH}: jeffi-site-images (Accept and all query strings in the key)')
    set_behaviours(c, [img] + rest)
    ce = c.get('CustomErrorResponses') or {'Quantity': 0}
    ours = [{'ErrorCode': n, 'ResponsePagePath': ERR_PAGE, 'ResponseCode': '503', 'ErrorCachingMinTTL': 10} for n in (502, 503, 504)]
    kept = [i for i in ce.get('Items') or [] if i['ErrorCode'] not in (502, 503, 504)]
    if [i for i in ce.get('Items') or [] if i['ErrorCode'] in (502, 503, 504)] != ours:
        notes.append(f'custom error responses: 502, 503, 504 -> {ERR_PAGE} as 503, cached 10 s')
    c['CustomErrorResponses'] = {'Quantity': len(kept) + 3, 'Items': kept + ours}


def rollback(c, a, notes):
    d = c['DefaultCacheBehavior']
    if d.get('CachePolicyId') != CACHING_DISABLED:
        notes.append(f'default behaviour: cache policy {d.get("CachePolicyId")} -> CachingDisabled')
        d['CachePolicyId'] = CACHING_DISABLED
    if any(b['PathPattern'] == IMG_PATH for b in behaviours(c)):
        notes.append(f'behaviour {IMG_PATH} removed')
        set_behaviours(c, [b for b in behaviours(c) if b['PathPattern'] != IMG_PATH])


def dist(op, a):
    full = json.load(open(a['in']))
    c, notes = copy.deepcopy(full['DistributionConfig']), []
    {'stage': stage, 'cache-on': cache_on, 'rollback': rollback}[op](c, a, notes)
    json.dump({'ETag': full['ETag'], 'DistributionConfig': c} if a.get('wrap') else c, open(a['out'], 'w'))
    open(a['etag'], 'w').write(full['ETag'])
    print('\n'.join('  ' + n for n in notes) or '  (nothing to change)')


def describe(a):
    c = json.load(open(a['in']))['DistributionConfig']
    names = {CACHING_DISABLED: 'CachingDisabled', CACHING_OPTIMIZED: 'CachingOptimized', ALL_VIEWER: 'AllViewer', ALL_VIEWER_CF: 'AllViewerAndCloudFrontHeaders-2022-06'}
    nm = lambda i: names.get(i, i or 'none')
    fn = lambda b: ', '.join(f'{i["EventType"]} {i["FunctionARN"].rsplit("/", 1)[-1]}' for i in (b.get('FunctionAssociations') or {}).get('Items') or []) or 'none'
    d = c['DefaultCacheBehavior']
    print(f'  default: cache {nm(d.get("CachePolicyId"))}, origin request {nm(d.get("OriginRequestPolicyId"))}, methods {" ".join(d["AllowedMethods"]["Items"])}, functions {fn(d)}')
    for b in behaviours(c):
        print(f'  {b["PathPattern"]}: cache {nm(b.get("CachePolicyId"))} -> {b["TargetOriginId"]}, functions {fn(b)}')
    for o in c['Origins']['Items']:
        hs = [h['HeaderName'] for h in (o.get('CustomHeaders') or {}).get('Items') or []]
        print(f'  origin {o["Id"]} {o["DomainName"]}: shield {(o.get("OriginShield") or {}).get("OriginShieldRegion", "off") if (o.get("OriginShield") or {}).get("Enabled") else "off"}, headers {hs or "none"}')
    print(f'  web ACL: {c.get("WebACLId") or "none"}')
    print(f'  custom errors: {[i["ErrorCode"] for i in (c.get("CustomErrorResponses") or {}).get("Items") or []] or "none"}')


def mode_of(r):
    if 'Action' in r:
        return 'block' if 'Block' in r['Action'] else 'count'
    return 'count' if 'Count' in r['OverrideAction'] else 'block'


def acl(a):
    base = json.load(open(f'{DIR}/waf/acl.json'))
    cur = {}
    existing = None if a['existing'] == 'none' else json.load(open(a['existing']))
    if existing:
        cur = {r['Name']: mode_of(r) for r in existing['WebACL']['Rules']}
    rules, notes = [], []
    for f in sorted(glob.glob(f'{DIR}/waf/rules/*.json')):
        r = json.load(open(f))
        phase = r.pop('_phase')
        mode = cur.get(r['Name']) or ('block' if phase == 'baseline' else 'count')
        if (a['mode'] in ('enforce-rates', 'enforce-common') and phase == 'rates') or (a['mode'] == 'enforce-common' and phase == 'common'):
            mode = 'block'
        if a['mode'] == 'rollback' and phase in ('rates', 'common'):
            mode = 'count'
        if mode == 'count' and 'Action' in r:
            r['Action'] = {'Count': {}}
        if 'OverrideAction' in r:
            r['OverrideAction'] = {'Count': {}} if mode == 'count' else {'None': {}}
        rules.append(r)
        notes.append(f'  {r["Priority"]:>3} {r["Name"]:<22} {mode}' + (f' (was {cur[r["Name"]]})' if r['Name'] in cur and cur[r['Name']] != mode else ''))
    bodies = {}
    for key, (ctype, fname) in BODIES.items():
        text = open(f'{DIR}/pages/{fname}', encoding='utf-8').read()
        if len(text.encode()) > 4096:
            sys.exit(f'pages/{fname} is over the 4 KB WAF limit')
        bodies[key] = {'ContentType': ctype, 'Content': text}
    out = {**base, 'Scope': 'CLOUDFRONT', 'Rules': rules, 'CustomResponseBodies': bodies}
    if existing:
        out.update(Id=existing['WebACL']['Id'], LockToken=existing['LockToken'])
    json.dump(out, open(a['out'], 'w'))
    print('\n'.join(notes))


def secret(a):
    load = lambda p: json.load(open(p)) if p != 'none' and os.path.getsize(p) else None
    prod, az = load(a['aws']), load(a['az'])
    if prod is None or az is None:
        sys.exit('both jeffi/production (Secrets Manager) and jeffi-production (Key Vault) must exist and hold JSON')
    # mobile-service passes its own value on to the storefront, so a first run takes it over.
    mob = [load(a.get(k, 'none')) or {} for k in ('mobile_aws', 'mobile_az')]
    val = prod.get(KEY) or az.get(KEY) or next((m[KEY] for m in mob if m.get(KEY)), None) or secrets.token_hex(32)
    state = lambda d: 'kept' if d.get(KEY) == val else ('replaced' if d.get(KEY) else 'added')
    match = lambda d: 'same' if d.get(KEY) == val else ('differs' if d.get(KEY) else 'absent')
    res = f'aws={state(prod)} azure={state(az)} mobile-aws={match(mob[0])} mobile-azure={match(mob[1])}'
    for d, p in ((prod, a['out_aws']), (az, a['out_az'])):
        d[KEY] = val
        json.dump(d, open(p, 'w'))
    fd = os.open(a['value_out'], os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    os.write(fd, val.encode())
    os.close(fd)
    print(res)


def find(kind, name):
    d = json.load(sys.stdin)
    if kind == 'cache-policy':
        for i in (d.get('CachePolicyList') or {}).get('Items') or []:
            if i['CachePolicy']['CachePolicyConfig']['Name'] == name:
                print(i['CachePolicy']['Id'])
    elif kind == 'oac':
        for i in (d.get('OriginAccessControlList') or {}).get('Items') or []:
            if i['Name'] == name:
                print(i['Id'])
    else:
        for i in d.get('WebACLs') or []:
            if i['Name'] == name:
                print(i['Id'], i['ARN'])


def main():
    op = sys.argv[1]
    if op == 'policy':
        print(json.dumps(policy(sys.argv[2])))
    elif op == 'find':
        find(sys.argv[2], sys.argv[3])
    elif op == 's3policy':
        acct, bucket, dist_id = sys.argv[2:5]
        print(json.dumps({'Version': '2012-10-17', 'Statement': [{
            'Sid': 'ReadFromTheSiteDistributionOnly', 'Effect': 'Allow', 'Principal': {'Service': 'cloudfront.amazonaws.com'},
            'Action': 's3:GetObject', 'Resource': f'arn:aws:s3:::{bucket}/*',
            'Condition': {'StringEquals': {'AWS:SourceArn': f'arn:aws:cloudfront::{acct}:distribution/{dist_id}'}}}]}))
    elif op in ('stage', 'cache-on', 'rollback'):
        dist(op, opts(sys.argv[2:]))
    elif op == 'function':  # the default behaviour's viewer-request function ARN, if any
        cur = viewer_request(json.load(open(opts(sys.argv[2:])['in']))['DistributionConfig']['DefaultCacheBehavior'])
        print(cur['FunctionARN'] if cur else '')
    elif op == 'describe':
        describe(opts(sys.argv[2:]))
    elif op == 'acl':
        acl(opts(sys.argv[2:]))
    elif op == 'secret':
        secret(opts(sys.argv[2:]))
    else:
        sys.exit(f'unknown op {op}')


main()

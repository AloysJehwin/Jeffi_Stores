#!/bin/bash
# CloudFront's origin-facing addresses (AWS ip-ranges.json, service CLOUDFRONT_ORIGIN_FACING) against the manifests:
# the `cf-only` allow list in 30-edge.yaml (defined, not on any chain yet) and the forwarded-header trustedIPs in
# 10-traefik.yaml and the Azure overlay's copy of it. The trustedIPs are in force: a prefix missing there means that
# edge's X-Forwarded-For is not believed and its viewers share one rate-limit budget.
#
#   check  fails if an AWS origin-facing prefix is not inside one of the lists: that edge would get 403 from cf-only and
#          its X-Forwarded-For would not be believed. A list wider than AWS's only reports a count; the manifests hold
#          the whole CLOUDFRONT set, which contains the origin-facing one.
#   print  AWS's current origin-facing prefixes, merged, as a flow list to paste into a manifest if you want it tight
#
# IPv4 only: origin.jeffistores.in has no AAAA record. Run `check` after AWS announces a range change (the
# ip-ranges.json syncToken moves) and before a release that touches the edge.
# Usage: bash infra/deploy/aws/edge/cloudfront-ranges.sh check|print
set -euo pipefail
CMD=${1:-}
ROOT=$(cd "$(dirname "$0")/../../../.." && pwd)
case "$CMD" in check|print) ;; *) echo "usage: $0 check|print"; exit 2 ;; esac
TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT
curl -fsS --max-time 30 https://ip-ranges.amazonaws.com/ip-ranges.json -o "$TMP/ip-ranges.json"

python3 -I - "$TMP/ip-ranges.json" "$ROOT" "$CMD" <<'PY'
import ipaddress, json, re, sys
path, root, cmd = sys.argv[1:]
data = json.load(open(path))
aws = [ipaddress.ip_network(p['ip_prefix']) for p in data['prefixes'] if p['service'] == 'CLOUDFRONT_ORIGIN_FACING']
if not aws:
    sys.exit('ip-ranges.json has no CLOUDFRONT_ORIGIN_FACING prefixes: did AWS rename the service?')
if cmd == 'print':
    items = [str(n) for n in ipaddress.collapse_addresses(aws)]
    lines, cur = [], '['
    for i, it in enumerate(items):
        piece = it + (', ' if i < len(items) - 1 else ']')
        if len(cur) + len(piece) > 118:
            lines.append(cur.rstrip())
            cur = '  '
        cur += piece
    print('\n'.join(lines + [cur]))
    sys.exit(0)

CIDR = re.compile(r'\d+\.\d+\.\d+\.\d+/\d+')
read = lambda rel: open(f'{root}/{rel}').read()


def cf_only():
    docs = read('infra/deploy/k8s/platform/30-edge.yaml').split('\n---\n')
    return next(d for d in docs if 'name: cf-only,' in d)


def section(text, start, end):
    i = text.index(start)
    j = text.find(end, i)
    return text[i:j if j > 0 else len(text)]


lists = {'30-edge.yaml cf-only': cf_only()}
for rel in ('infra/deploy/k8s/platform/10-traefik.yaml', 'infra/deploy/k8s/overlays/azure/patches/traefik-core.yaml'):
    t = read(rel)
    name = rel.split('/')[-1]
    lists[f'{name} web trustedIPs'] = section(t, '\n      web:', '\n      websecure:')
    lists[f'{name} websecure trustedIPs'] = section(t, '\n      websecure:', '\n    logs:')
bad = False
print(f'AWS CLOUDFRONT_ORIGIN_FACING: {len(aws)} IPv4 prefixes (syncToken {data["syncToken"]}, {data["createDate"]})')
for name, text in lists.items():
    nets = [ipaddress.ip_network(c) for c in CIDR.findall(text) if not ipaddress.ip_network(c).is_private]
    missing = [str(p) for p in aws if not any(p.subnet_of(n) for n in nets)]
    wider = sum(1 for n in nets if not any(p.subnet_of(n) or n.subnet_of(p) for p in aws))
    print(f'  {name}: {len(nets)} ranges, {len(missing)} AWS prefixes missing, {wider} ranges outside the origin-facing set')
    for m in missing:
        print(f'    missing {m}')
    bad |= bool(missing)
if bad:
    print('\nAdd the missing prefixes (or take `print`) to every list above, then release.')
    sys.exit(1)
print('ok: every origin-facing prefix is in every list')
PY

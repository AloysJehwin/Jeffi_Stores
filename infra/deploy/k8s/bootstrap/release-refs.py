#!/usr/bin/env python3
"""Every secret and config map the release's programs read is in the cluster or comes with the release. release-db.sh
asks before anything changes: a pod that misses one can't start, and by then the databases have moved.
Usage: kubectl create --dry-run=client -f - -o json | release-refs.py <file: "<kind> <name> [key ...]" per line, what is in the cluster>
"""
import json
import sys

NAMESPACE = 'jeffi'
KINDS = {'configMap': 'ConfigMap', 'configMapRef': 'ConfigMap', 'configMapKeyRef': 'ConfigMap',
         'secret': 'Secret', 'secretRef': 'Secret', 'secretKeyRef': 'Secret'}


def objects(text):
    out, i, dec = [], 0, json.JSONDecoder()
    while i < len(text):
        if text[i].isspace():
            i += 1
            continue
        d, i = dec.raw_decode(text, i)
        out += d['items'] if isinstance(d.get('items'), list) else [d]
    return out


def reads(node):
    """Every non-optional reference in a pod spec: (kind, name, key or None)."""
    if isinstance(node, list):
        for n in node:
            yield from reads(n)
    elif isinstance(node, dict):
        for k, v in node.items():
            name = isinstance(v, dict) and k in KINDS and (v.get('name') or v.get('secretName'))
            if name and not v.get('optional'):
                yield KINDS[k], name, v.get('key')
            yield from reads(v)


there = {}
for line in open(sys.argv[1], encoding='utf-8'):
    kind, name, *keys = line.split() or ['', '']
    there[kind, name] = set(keys)
items = [o for o in objects(sys.stdin.read()) if o['metadata'].get('namespace') == NAMESPACE]
made = set()  # cert-manager fills these once the release's Certificate is there
for o in items:
    if o['kind'] == 'Certificate':
        made.add(o['spec']['secretName'])
    if o['kind'] in ('ConfigMap', 'Secret'):
        at = o['kind'], o['metadata']['name']
        there[at] = there.get(at, set()) | {*(o.get('data') or {}), *(o.get('stringData') or {})}
missing, programs = {}, 0
for o in items:
    spec = o.get('spec') or {}
    pod = ((spec.get('jobTemplate') or {}).get('spec') or spec).get('template')
    if not isinstance(pod, dict):
        continue
    programs += 1
    for kind, name, key in reads(pod.get('spec')):
        if kind == 'Secret' and name in made:
            continue
        have = there.get((kind, name))
        if have is None or (key and key not in have):
            missing.setdefault(f'{kind} {name}' + (f', key {key}' if have is not None else ''), o['metadata']['name'])
for what, who in sorted(missing.items()):
    print(f'Not in the cluster and not in this release: {what} (read by {who})')
print(f'{programs} programs checked, {len(missing)} missing')
sys.exit(1 if missing else 0)

#!/usr/bin/env python3
# Judges a copy pod/run.sh made, from the files copy.sh fetched into one folder: every row count and sequence value
# equal, every schema object equal, no restore error, the logins and the backup's dumps working. Exit 1 on a failure;
# warnings pass. Usage: compare.py <dir> [--managed] [--allow <kind>]... (--allow turns that kind's failures into
# warnings: data, restore, login, globals, dump, or a catalog kind such as rel, function, role)
import re
import sys

LIMIT = 15
# The console's login watch (controller-service/src/lib/infrastructure/db-logins.ts): who may log in on the managed server.
LOGIN_ROLES = {'jeffi_app', 'app_user', 'jeffiadmin', 'azuresu', 'replication'}
SUPERUSERS = {'azuresu'}
WARN_KINDS = {'extension'}


def lines(path):
    try:
        with open(path, encoding='utf-8', errors='replace') as f:
            return [l.rstrip('\n') for l in f if l.strip()]
    except FileNotFoundError:
        return None


def keyed(rows):
    d = {}
    for l in rows:
        p = (l.split('|', 2) + ['', ''])[:3]
        d.setdefault((p[0], p[1]), []).append(p[2])
    return {k: '\n'.join(sorted(v)) for k, v in d.items()}


def settings(rows):
    out = {}
    for l in rows or []:
        k, _, v = l.partition('=')
        out[k] = v
    return out


class Report:
    def __init__(self, allow):
        self.allow, self.failed, self.warned = allow, [], []

    def show(self, title, items):
        print(title)
        for i in items[:LIMIT]:
            print('     ' + i)
        if len(items) > LIMIT:
            print('     ... and %d more' % (len(items) - LIMIT))

    def fail(self, kind, title, items=()):
        items = list(items)
        if kind in self.allow or kind in WARN_KINDS:
            self.warn(title + ' (allowed)', items)
            return
        self.failed.append(kind)
        self.show('   FAIL ' + title, items)

    def warn(self, title, items=()):
        self.warned.append(title)
        self.show('   warn ' + title, list(items))


def differences(a, b, fmt):
    out = []
    for k in sorted(set(a) | set(b)):
        if k not in b:
            out.append(fmt(k) + ': only in the source (' + a[k][:160] + ')')
        elif k not in a:
            out.append(fmt(k) + ': only in the target (' + b[k][:160] + ')')
        elif a[k] != b[k]:
            out.append(fmt(k) + ': ' + a[k][:160] + ' -> ' + b[k][:160])
    return out


ATTRS = re.compile(r' ?\b(superuser|replication|bypassrls)=\S+')
GRANTED = re.compile(r'\b(superuser|replication|bypassrls)=(?:t|true)\b')
# A restore re-parses ARRAY['a'::character varying]::text[] into a cast on each element, so an expression written before
# the first restore comes back worded otherwise: compared without those casts and the parentheses they leave.
REWORDED = {'column', 'constraint', 'index', 'policy', 'trigger', 'type', 'view'}
QUOTED = re.compile(r"'(?:[^']|'')*'|\"(?:[^\"]|\"\")*\"")
CASTS = re.compile(r'::(?:character varying(?:\(\d+\))?|text)(?:\[\])?(?![\w\[])')
BARE = re.compile(r'(?<![\w\x00])\((\x00\d+\x00|ARRAY\[[^\[\]]*\])\)')


def canonical(expr):
    held = []

    def hold(m):
        held.append(m.group(0))
        return '\x00%d\x00' % (len(held) - 1)
    s, prev = CASTS.sub('', QUOTED.sub(hold, expr)), None
    while s != prev:
        s, prev = BARE.sub(r'\1', s), s
    return re.sub('\x00(\\d+)\x00', lambda m: held[int(m.group(1))], s)


def canonical_line(l):
    kind, _, rest = l.partition('|')
    if kind not in REWORDED or '|' not in rest:
        return l
    name, _, detail = rest.partition('|')
    return kind + '|' + name + '|' + canonical(detail)


def check_data(d, r):
    src, dst = lines(d + '/dump-counts.txt'), lines(d + '/target-counts.txt')
    if src is None or dst is None:
        r.fail('data', 'no counts to compare (dump-counts.txt, target-counts.txt)')
        return
    a, b = keyed(src), keyed(dst)
    diff = differences(a, b, lambda k: k[0] + ' ' + k[1])
    tables = sum(1 for k in a if k[0] == 'rows')
    rows = sum(int(v) for k, v in a.items() if k[0] == 'rows' and v.isdigit())
    if diff:
        r.fail('data', '%d of %d tables and sequences differ from the dump' % (len(diff), len(a)), diff)
    else:
        print('   ok   data: %d tables (%d rows) and %d sequences equal to the dump' % (tables, rows, len(a) - tables))


def check_catalog(d, r):
    src, dst = lines(d + '/source-catalog.txt'), lines(d + '/target-catalog.txt')
    if src is None or dst is None:
        r.fail('catalog', 'no schema fingerprints to compare (source-catalog.txt, target-catalog.txt)')
        return
    a, b = keyed(map(canonical_line, src)), keyed(map(canonical_line, dst))
    lost = [k[1] + ' loses ' + ', '.join(GRANTED.findall(v)) for k, v in a.items() if k[0] == 'role' and GRANTED.search(v)]
    if lost:
        r.warn('attributes only a superuser may grant, left out on the target', lost)
    for x in (a, b):
        for k in [k for k in x if k[0] == 'role']:
            x[k] = ATTRS.sub('', x[k])
    kinds = sorted({k[0] for k in a} | {k[0] for k in b})
    bad = 0
    for kind in kinds:
        diff = differences({k: v for k, v in a.items() if k[0] == kind}, {k: v for k, v in b.items() if k[0] == kind},
                           lambda k: k[1])
        if diff:
            bad += 1
            r.fail(kind, '%s: %d difference(s)' % (kind, len(diff)), diff)
    if not bad:
        print('   ok   schema: %d objects in %d kinds equal' % (len(a), len(kinds)))


def check_run(d, r, managed):
    res = settings(lines(d + '/result.txt'))
    errors = int(res.get('restore_errors') or 0)
    if errors or res.get('restore_exit', '0') != '0':
        log = [l for l in lines(d + '/restore.log') or [] if l.startswith('pg_restore: error')]
        r.fail('restore', 'pg_restore: exit %s, %d error(s)' % (res.get('restore_exit', '?'), errors), log)
    else:
        print('   ok   restore: no error')
    for who, state in (l.split('|', 1) for l in lines(d + '/logins.txt') or []):
        if state == 'ok':
            print('   ok   login as %s on the target (TLS verify-full)' % who)
        else:
            r.fail('login', 'login as %s on the target: %s' % (who, state))
    for key, kind, what in (('dst_globals', 'globals', "the 4-hourly backup's pg_dumpall --globals-only"),
                            ('dst_dump', 'dump', 'a full pg_dump of the copy')):
        if key not in res:
            continue
        if res[key] == 'ok':
            print('   ok   %s as the target admin' % what)
        else:
            err = lines(d + '/target-%s.err' % ('globals' if kind == 'globals' else 'dump')) or []
            r.fail(kind, '%s fails as the target admin' % what, err)
    weak = lines(d + '/non-scram.txt') or []
    if weak:
        r.warn('login roles whose password is not SCRAM: copied as they are; rotate them on the pod first if the '
               'target accepts only SCRAM (infra/deploy/azure/pg-rotate.sh)', weak)
    for f, what in (('roles-optional.log', 'role settings or predefined-role grants'),
                    ('db-settings.log', 'database settings')):
        failed = [l for l in lines(d + '/' + f) or [] if l.startswith('FAILED')]
        if failed:
            r.warn('%s refused by the target (compare their role or dbsetting lines)' % what, failed)
    left = lines(d + '/roles-left-out.txt') or []
    if left:
        r.warn('left out of the roles copy', left)
    if managed:
        check_managed_roles(d, r)
    if res.get('src_version') and res.get('dst_version'):
        print('   info versions: source %s, target %s' % (res['src_version'], res['dst_version']))


def check_managed_roles(d, r):
    roles = [l.split('|') for l in lines(d + '/target-roles.txt') or []]
    extra = sorted(n for n, su, login in roles if login == 't' and n not in LOGIN_ROLES)
    if extra:
        r.warn('login roles the console reports hourly (db-logins.ts LOGIN_ROLES)', extra)
    supers = sorted(n for n, su, login in roles if su == 't' and n not in SUPERUSERS)
    if supers:
        r.warn('superusers besides azuresu', supers)
    vis = dict(l.split('|', 1) for l in lines(d + '/visibility.txt') or [])
    if vis.pop('pg_read_all_stats', 'f') != 't':
        hidden = sorted(n for n, v in vis.items() if v != 't')
        if hidden:
            r.warn('the admin has no pg_read_all_stats and no membership in these: the login watch sees their '
                   'sessions without client or start time', hidden)


def print_times(d):
    rows = [l.split('|') for l in lines(d + '/times.txt') or []]
    if not rows:
        return
    print('\n== Times (in the pod)')
    total = 0
    for name, sec, rc in rows:
        total += int(sec)
        print('   %-10s %6ss  %s' % (name, sec, 'ok' if rc == '0' else 'FAILED (%s)' % rc))
    print('   %-10s %6ss' % ('total', total))


def main(argv):
    if not argv or argv[0].startswith('-'):
        print(__doc__ or 'usage: compare.py <dir> [--managed] [--allow <kind>]...', file=sys.stderr)
        return 2
    d, allow, managed, i = argv[0], set(), False, 1
    while i < len(argv):
        if argv[i] == '--managed':
            managed = True
        elif argv[i] == '--allow' and i + 1 < len(argv):
            allow.update(x for x in argv[i + 1].split(',') if x)
            i += 1
        else:
            print('unknown argument ' + argv[i], file=sys.stderr)
            return 2
        i += 1
    r = Report(allow)
    print('== Compare (%s)' % d)
    check_data(d, r)
    check_catalog(d, r)
    check_run(d, r, managed)
    print_times(d)
    if r.failed:
        print('\nFAILED: %s. Nothing is wrong with the source; fix the cause and copy again (or --allow a kind you '
              'judged harmless).' % ', '.join(sorted(set(r.failed))))
        return 1
    print('\nPASSED%s.' % (' with %d warning(s)' % len(r.warned) if r.warned else ''))
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))

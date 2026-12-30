#!/usr/bin/env python3
"""The schema plan as one statement that applies it on a live database: each statement of the plan in a transaction of
its own, all inside the server. A lock is then held for milliseconds and never beside another table's: sent one by
one in a single transaction from CI, the first tables stayed locked for minutes, and a page that reads `products`
with `categories` deadlocked with the plan on every try. A statement that finds its table busy lets go after 3 s,
waits and tries again. What is applied stays when a later statement fails: the plan only adds, and the next run's
diff holds just the rest.
Usage: apply-plan.py < plan.sql | psql -v ON_ERROR_STOP=1 -q
"""
import re
import sys

TRIES = 40
# What a semicolon can hide in: strings, quoted names, comments, dollar-quoted bodies.
TOKEN = re.compile(r"""'(?:[^']|'')*'|"(?:[^"]|"")*"|--[^\n]*|/\*.*?\*/|(\$[A-Za-z_]*\$).*?\1|;""", re.S)


def statements(sql):
    out, start = [], 0
    for m in TOKEN.finditer(sql):
        if m.group() == ';':
            out.append(sql[start:m.start()].strip())
            start = m.end()
    out.append(sql[start:].strip())
    return [s for s in out if s]


def quoted(text):
    n = 0
    while f'$p{n}$' in text:
        n += 1
    return f'$p{n}${text}$p{n}$'


def main():
    plan = statements(sys.stdin.read())
    if not plan:
        return
    body = ',\n'.join(quoted(s) for s in plan)
    print(f"""SET lock_timeout = '3s';
SET statement_timeout = 0;
DO $apply$
DECLARE
  s text;
  tries int;
BEGIN
  FOREACH s IN ARRAY ARRAY[
{body}
  ]::text[] LOOP
    tries := 0;
    LOOP
      BEGIN
        EXECUTE s;
        EXIT;
      EXCEPTION WHEN lock_not_available OR deadlock_detected THEN
        tries := tries + 1;
        IF tries >= {TRIES} THEN RAISE; END IF;
        RAISE NOTICE 'busy, try % follows: %', tries + 1, left(s, 90);
      END;
      PERFORM pg_sleep(least(tries, 5));
    END LOOP;
    COMMIT;
  END LOOP;
  RAISE NOTICE '{len(plan)} statement(s) applied';
END
$apply$;""")


if __name__ == '__main__':
    main()

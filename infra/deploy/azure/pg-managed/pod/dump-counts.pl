#!/usr/bin/perl
# Row counts and sequence values in a dump's data, read from `pg_restore --data-only -f -` on stdin, in the format
# counts.sql prints for a restored database: rows|<table>|<n> per COPY block, seq|<sequence>|<value> <is_called> per
# setval. COPY's text format escapes newlines, so one line is one row. Fails on a block that never ends.
use strict;
use warnings;
my ($in, $t, $n) = (0, '', 0);
my $id = qr/(?:"(?:[^"]|"")+"|[^\s."]+)/;
while (my $l = <STDIN>) {
  if ($in) {
    if ($l eq "\\.\n") { print "rows|$t|$n\n"; $in = 0 } else { $n++ }
    next;
  }
  if ($l =~ /^COPY ($id(?:\.$id)?) .*FROM stdin;$/) { ($t, $n, $in) = ($1, 0, 1); next }
  if ($l =~ /^SELECT pg_catalog\.setval\('(.+)', (-?\d+), (true|false)\);$/) { print "seq|$1|$2 $3\n" }
}
die "the data of $t ends without its \\. line\n" if $in;

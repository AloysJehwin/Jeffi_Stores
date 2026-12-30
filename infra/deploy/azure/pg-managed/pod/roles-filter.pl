#!/usr/bin/perl
# The pod's roles (pg_dumpall --roles-only --no-role-passwords on stdin) made fit for the managed server's admin, who
# is no superuser (infra/deploy/azure/postgres/README.md, Roles without superuser). Usage: roles-filter.pl <admin> <file>
#   stdout  what must work there: CREATE ROLE (skipped when the role exists), ALTER ROLE without the attributes only a
#           superuser may name (SUPERUSER, REPLICATION, BYPASSRLS), memberships without GRANTED BY (the admin's own
#           come from creating the roles and run.sh's grants instead: it may not grant itself ADMIN)
#   <file>  what may fail there, one statement per line: grants of predefined pg_* roles, role settings, comments
#   stderr  what was left out and why: the admin itself (the pod's superuser has its name), Azure's own roles,
#           GRANT ... ON PARAMETER, attributes a role loses
use strict;
use warnings;
my ($admin, $optional) = @ARGV;
die "usage: roles-filter.pl <admin> <optional-file>\n" unless defined $optional;
open(my $opt, '>', $optional) or die "$optional: $!\n";
my %azure = map { $_ => 1 } qw(azure_pg_admin azuresu azure_superuser replication localadmin pgqs_secure_reader);
my $id = qr/("(?:[^"]|"")+"|[^\s;]+)/;
sub name { my $n = shift; $n =~ s/^"(.*)"$/$1/s and $n =~ s/""/"/g; return $n }
sub ours { my $n = name(shift); return !($n eq $admin || $azure{$n}) }

while (my $l = <STDIN>) {
  chomp $l;
  next if $l eq '' || $l =~ /^--/ || $l =~ /^\\(?:un)?restrict /;
  if ($l =~ /^SET \w+ = .*;$/) { print "$l\n"; next }
  if ($l =~ /^CREATE ROLE $id;$/) {
    if (!ours($1)) { print STDERR "left out: $l\n"; next }
    print "DO \$do\$ BEGIN CREATE ROLE $1; EXCEPTION WHEN duplicate_object THEN NULL; END \$do\$;\n";
    next;
  }
  if ($l =~ /^ALTER ROLE $id WITH (.*);$/) {
    my ($r, $attrs) = ($1, $2);
    if (!ours($r)) { print STDERR "left out: $l\n"; next }
    for my $a ($attrs =~ /\b(SUPERUSER|REPLICATION|BYPASSRLS)\b/g) {
      print STDERR "role $r loses $a: only a superuser may grant it\n" unless $attrs =~ /\bNO$a\b/;
    }
    $attrs =~ s/\b(?:NO)?(?:SUPERUSER|REPLICATION|BYPASSRLS)\b//g;
    $attrs =~ s/\s+/ /g;
    $attrs =~ s/^ | $//g;
    print "ALTER ROLE $r WITH $attrs;\n" if $attrs ne '';
    next;
  }
  if ($l =~ /^ALTER ROLE $id /) {
    if (!ours($1)) { print STDERR "left out: $l\n"; next }
    print $opt "$l\n";
    next;
  }
  if ($l =~ /^GRANT .* ON PARAMETER /) { print STDERR "left out (superuser only there): $l\n"; next }
  if ($l =~ /^GRANT $id TO $id(.*);$/) {
    my ($group, $member, $rest) = ($1, $2, $3);
    if (!ours($group) || !ours($member)) { print STDERR "left out: $l\n"; next }
    $rest =~ s/ GRANTED BY $id//;
    my $stmt = "GRANT $group TO $member$rest;";
    if (name($group) =~ /^pg_/) { print $opt "$stmt\n" } else { print "$stmt\n" }
    next;
  }
  if ($l =~ /^COMMENT ON ROLE $id /) {
    if (ours($1)) { print $opt "$l\n" } else { print STDERR "left out: $l\n" }
    next;
  }
  print STDERR "not understood, tried as optional: $l\n";
  print $opt "$l\n";
}
close($opt) or die "$optional: $!\n";

# Sourced by lib.sh and infra/deploy/run-migrations.sh.
# retry_locks COMMAND...: runs a repeatable psql step, and again (5 tries) when live traffic held a lock it needed.
# Any other error ends it at once.
retry_locks() {
  local log try rc=1
  log=$(mktemp)
  for try in 1 2 3 4 5; do
    if "$@" 2>&1 | tee "$log"; then rc=0; break; fi
    [ $try -lt 5 ] && grep -qE 'deadlock detected|due to lock timeout' "$log" || break
    echo "a table was busy: try $((try + 1)) in $((try * ${RETRY_LOCKS_WAIT:-5}))s"
    sleep $((try * ${RETRY_LOCKS_WAIT:-5}))
  done
  rm -f "$log"
  return $rc
}

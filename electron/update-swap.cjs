// 所有路径由 argv 传入；替换失败立即回滚，绝不强杀或先删除旧应用。
function createMacUpdateScript({ relaunch = true } = {}) {
  return `#!/bin/bash
set -eu
APP="$1"
STAGED="$2"
BACKUP="$3"
PID="$4"
for ((i=0; i<120; i++)); do
  if ! kill -0 "$PID" 2>/dev/null; then break; fi
  sleep 1
done
if kill -0 "$PID" 2>/dev/null; then exit 1; fi
[ -d "$STAGED/Contents/MacOS" ] || exit 1
[ -d "$APP" ] || exit 1
[ ! -e "$BACKUP" ] || exit 1
/bin/mv "$APP" "$BACKUP"
if ! /bin/mv "$STAGED" "$APP"; then
  /bin/mv "$BACKUP" "$APP"
  exit 1
fi
${relaunch ? '/usr/bin/open "$APP"' : ':'}
`
}
module.exports = { createMacUpdateScript }

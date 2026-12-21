#!/bin/bash
set -euo pipefail
src=$(realpath "$(dirname "$0")/..")
cd /home/ubuntu/xingcheng-maintenance/server
test -s data/work-orders.sqlite && test -s shared.cjs || { echo '请先检查共享工单服务'; exit 1; }
test -s data/wecom.json || { echo "请先配置企业微信"; exit 1; }
node --check "$src/server/wecom.cjs"
node --check "$src/server/shared.cjs"
bk=$(mktemp -d /root/xc-push-XXXXXX)
cp -a shared.cjs wecom.cjs "$bk/"
echo "后端备份 $bk"
python3 - "$bk" <<'END'
import sqlite3,sys
with sqlite3.connect('file:data/work-orders.sqlite?mode=ro',uri=True) as source,sqlite3.connect(sys.argv[1]+'/before.sqlite') as target:
 source.backup(target)
 if target.execute('pragma integrity_check').fetchone()[0]!='ok':sys.exit('备份检查失败')
END
rollback(){
 trap - ERR
 cp -a "$bk/shared.cjs" "$bk/wecom.cjs" .
 systemctl restart xingcheng-api
 echo '更新中止，已恢复原后端'
 exit 1
}
trap rollback ERR
install -m600 -o ubuntu -g ubuntu "$src/server/shared.cjs" "$src/server/wecom.cjs" .
systemctl restart xingcheng-api
for i in {1..15}; do
 sleep 1
 if test "$(curl -s --max-time 3 -o /dev/null -w '%{http_code}' http://127.0.0.1:3001/api/wecom/staff)" = 401; then
  bash "$src/scripts/install-ui.sh"
  trap - ERR
  echo '工单撤销与重新编辑更新成功，请用 admin 登录后强制刷新'
  exit 0
 fi
done
false

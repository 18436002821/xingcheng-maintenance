#!/bin/bash
set -euo pipefail
src=$(realpath "$(dirname "$0")/..")
cd /home/ubuntu/xingcheng-maintenance/server
test -s data/wecom.json && test -s wecom.cjs || { echo '请先安装企微登录'; exit 1; }
node --check "$src/server/wecom.cjs"
bk=$(mktemp -d /root/xc-staff-XXXXXX)
cp -a wecom.cjs "$bk/"
echo "后端备份 $bk"
rollback(){
 trap - ERR
 cp -a "$bk/wecom.cjs" .
 systemctl restart xingcheng-api
 echo '更新中止，已恢复原后端'
 exit 1
}
trap rollback ERR
install -m600 -o ubuntu -g ubuntu "$src/server/wecom.cjs" wecom.cjs
systemctl restart xingcheng-api
for i in {1..15}; do
 sleep 1
 if test "$(curl -s --max-time 3 -o /dev/null -w '%{http_code}' http://127.0.0.1:3001/api/wecom/staff)" = 401; then
  bash "$src/scripts/install-ui.sh"
  trap - ERR
  echo '员工管理更新成功，请用 admin 登录后强制刷新'
  exit 0
 fi
done
false

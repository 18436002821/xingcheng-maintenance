#!/usr/bin/env bash
set -Eeuo pipefail
[[ $EUID -eq 0 ]] || { echo '请使用sudo执行'; exit 1; }
release_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
project_dir=/home/ubuntu/xingcheng-maintenance
server_dir="$project_dir/server"
site_dir=/var/www/xingcheng
[[ -f "$server_dir/data/work-orders.sqlite" && -f "$server_dir/index.js" && -f "$site_dir/index.html" ]] || { echo '现有项目路径不正确'; exit 1; }
/usr/bin/node -e "require('node:sqlite')"
[[ -d "$server_dir/node_modules/express" && -d "$server_dir/node_modules/helmet" ]] || { echo '缺少后端依赖'; exit 1; }
nginx -t
/usr/bin/node --check "$release_dir/server/shared.cjs"
backup_dir="/home/ubuntu/xingcheng-backups/shared-$(date +%Y%m%d-%H%M%S)-$$"
install -d -m 700 "$backup_dir"
cp "$server_dir/index.js" "$backup_dir/index.js"
nginx_site=/etc/nginx/sites-available/xingcheng
[[ -f "$nginx_site" ]] || { echo '未找到站点配置'; exit 1; }
cp "$nginx_site" "$backup_dir/nginx-site"
tar -czf "$backup_dir/website.tar.gz" -C "$site_dir" .
systemctl stop xingcheng-api
rollback(){ trap - ERR; echo '安装失败，恢复原后端和网页'; cp "$backup_dir/index.js" "$server_dir/index.js"; tar -xzf "$backup_dir/website.tar.gz" -C "$site_dir"; cp "$backup_dir/nginx-site" "$nginx_site"; nginx -t && systemctl reload nginx; systemctl start xingcheng-api; echo "备份目录：$backup_dir"; }
trap rollback ERR
python3 - "$server_dir/data/work-orders.sqlite" "$backup_dir/database.sqlite" <<'PY'
import sqlite3,sys,os
with sqlite3.connect(sys.argv[1]) as src:
    with sqlite3.connect(sys.argv[2]) as dst: src.backup(dst)
os.chmod(sys.argv[2],0o600)
PY
install -o ubuntu -g ubuntu -m 600 "$release_dir/server/shared.cjs" "$server_dir/shared.cjs"
install -o ubuntu -g ubuntu -m 600 "$release_dir/server/manage-user.cjs" "$server_dir/manage-user.cjs"
# Preserve the current systemd entry point and database location.
printf "require('./shared.cjs').app.listen(3001,'127.0.0.1',()=>console.log('共享工单服务已启动'));\n" > "$server_dir/index.js"
chown ubuntu:ubuntu "$server_dir/index.js"
count=$(python3 - "$server_dir/data/work-orders.sqlite" <<'PY'
import sqlite3,sys
with sqlite3.connect(sys.argv[1]) as db: print(db.execute('SELECT COUNT(*) FROM users').fetchone()[0])
PY
)
if [[ "$count" == 0 ]]; then
  read -r -p '管理员显示姓名（回车使用 管理员）：' admin_name </dev/tty
  admin_name=${admin_name:-管理员}
  read -r -s -p '设置管理员密码（至少12位，输入不显示）：' admin_password </dev/tty
  printf '\n' >/dev/tty
  read -r -s -p '再次输入密码：' password_check </dev/tty
  printf '\n' >/dev/tty
  [[ "$admin_password" == "$password_check" && ${#admin_password} -ge 12 ]] || { echo '两次密码不一致或不足12位'; false; }
  printf '%s\n' "$admin_password" | sudo -u ubuntu /usr/bin/node "$server_dir/manage-user.cjs" admin "$admin_name" admin
  unset admin_password password_check
fi
chown -R ubuntu:ubuntu "$server_dir/data"
python3 - "$nginx_site" <<'PYCONFIG'
from pathlib import Path
import re,sys
p=Path(sys.argv[1]);s=p.read_text()
pattern=r'(location\s+/api/\s*\{)([^{}]*)(\})'
m=re.search(pattern,s)
assert m,'未找到API代理配置，停止更新'
body=re.sub(r'client_max_body_size\s+[^;]+;', '', m.group(2))
s=s[:m.start()]+m.group(1)+'\n        client_max_body_size 16m;'+body+m.group(3)+s[m.end():]
p.write_text(s)
PYCONFIG
nginx -t
systemctl reload nginx
systemctl start xingcheng-api
for attempt in {1..10}; do
 if curl -fsS http://127.0.0.1:3001/api/health > "$backup_dir/health.json"; then break; fi
 sleep 1
done
python3 - "$backup_dir/health.json" <<'PY'
import json,sys
assert json.load(open(sys.argv[1])).get('mode')=='shared','后端未正常启动'
PY
# Preserve domain verification files and old hashed assets.
mkdir -p "$site_dir/assets"
cp -a "$release_dir/docs/assets/." "$site_dir/assets/"
cp "$release_dir/docs/brand-logo.png" "$site_dir/brand-logo.png"
chmod -R a+rX "$site_dir/assets"
install -m 644 "$release_dir/docs/index.html" "$site_dir/.index-shared-next.html"
mv "$site_dir/.index-shared-next.html" "$site_dir/index.html"
trap - ERR
chmod -R go-rwx "$backup_dir"
echo "共享版本部署完成。管理员登录账号：admin。备份目录：$backup_dir"
echo '请强制刷新网站；原浏览器示例不会自动导入共享库。'

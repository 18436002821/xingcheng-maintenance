#!/usr/bin/env bash
# Run: sudo bash scripts/install-ui.sh
# Frontend-only update; never writes server/, SQLite, certificates or Nginx configuration.
set -Eeuo pipefail
[[ "$EUID" -eq 0 ]] || { echo '请使用 sudo bash scripts/install-ui.sh'; exit 1; }
release_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
site_dir=/var/www/xingcheng
[[ -d "$site_dir" && ! -L "$site_dir" && -f "$site_dir/index.html" ]] || { echo '未找到现有网站，请先确认 /var/www/xingcheng'; exit 1; }
[[ -s "$release_dir/docs/index.html" && -d "$release_dir/docs/assets" ]] || { echo '发布包不完整'; exit 1; }
nginx -t
backup_dir=/home/ubuntu/xingcheng-ui-backups
install -d -m 700 "$backup_dir"
backup_file="$backup_dir/ui-$(date +%Y%m%d-%H%M%S)-$$.tar.gz"
tar -czf "$backup_file" -C "$site_dir" .
chmod 600 "$backup_file"
restore_on_error() {
  echo '更新失败，正在还原原网站。'
  tar -xzf "$backup_file" -C "$site_dir"
  echo "备份位置：$backup_file"
}
trap restore_on_error ERR
# Keep previous hashed assets so already-open pages can finish loading.
cp -a "$release_dir/docs/assets/." "$site_dir/assets/"
find "$release_dir/docs" -maxdepth 1 -type f ! -name index.html -exec cp -- {} "$site_dir/" \;
chmod -R a+rX "$site_dir/assets"
find "$site_dir" -maxdepth 1 -type f -exec chmod a+r -- {} \;
install -m 644 "$release_dir/docs/index.html" "$site_dir/.index-ui-next.html"
mv -f "$site_dir/.index-ui-next.html" "$site_dir/index.html"
trap - ERR
printf '\n网页更新完成。数据库、证书、后端未修改。\n备份：%s\n' "$backup_file"
printf '回退命令：sudo tar -xzf %q -C /var/www/xingcheng\n' "$backup_file"
printf '请在浏览器强制刷新，检查新建工单、材料费用与完工照片。\n'

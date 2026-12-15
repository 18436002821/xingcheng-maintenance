#!/bin/bash
set -euo pipefail
umask 077
src=$(realpath "$(dirname "$0")/../server")
cd /home/ubuntu/xingcheng-maintenance/server
test -s data/work-orders.sqlite
grep -q shared.cjs index.js
node --check "$src/shared.cjs"
node --check "$src/wecom.cjs"
bk=$(mktemp -d /root/xc-wecom-XXXXXX)
echo "备份目录 $bk"
cp -a index.js shared.cjs "$bk/"
for file in wecom.cjs data/wecom.json; do if test -f "$file"; then cp -a "$file" "$bk/"; fi; done
python3 - "$bk" <<'PY'
import sys,sqlite3,getpass,json,urllib.request,urllib.parse,pathlib
dir=pathlib.Path(sys.argv[1])
with sqlite3.connect('file:data/work-orders.sqlite?mode=ro',uri=True) as db,sqlite3.connect(dir/'backup.sqlite') as target:
 db.backup(target)
 if target.execute('pragma integrity_check').fetchone()[0]!='ok':sys.exit('数据库备份检查失败')
with open('/dev/tty','r') as tty:
 print('请粘贴企业ID并回车：',flush=True)
 corp=tty.readline().strip()
secret=getpass.getpass('请粘贴应用Secret并回车（不显示）：').strip()
def api(route,**kw):
 try:
  with urllib.request.urlopen('https://qyapi.weixin.qq.com/cgi-bin/'+route+'?'+urllib.parse.urlencode(kw),timeout=12) as f:r=json.load(f)
 except Exception:sys.exit('企微连接失败，未更新')
 if r.get('errcode'):sys.exit('企微校验失败，错误码 '+str(r['errcode']))
 return r
token=api('gettoken',corpid=corp,corpsecret=secret).get('access_token')
if not token or str(api('agent/get',access_token=token,agentid=1000010).get('agentid'))!='1000010':sys.exit('应用校验失败')
(dir/'next.json').write_text(json.dumps(dict(corp=corp,agent='1000010',secret=secret)))
PY
rollback(){
 trap - ERR
 cp -a "$bk/index.js" "$bk/shared.cjs" .
 if test -f "$bk/wecom.cjs"; then cp -a "$bk/wecom.cjs" .; fi
 if test -f "$bk/wecom.json"; then cp -a "$bk/wecom.json" data/; else rm -f data/wecom.json; fi
 systemctl restart xingcheng-api
 echo '安装失败，已恢复原程序'
 exit 1
}
trap rollback ERR
install -o ubuntu -g ubuntu -m600 "$bk/next.json" data/wecom.json
rm "$bk/next.json"
install -o ubuntu -g ubuntu -m600 "$src/shared.cjs" "$src/wecom.cjs" .
sed -i '/^process.env.XC_WECOM_FILE=/d' index.js
sed -i "1i process.env.XC_WECOM_FILE=__dirname+'/data/wecom.json';" index.js
node --check index.js
systemctl restart xingcheng-api
for i in {1..15}; do
 sleep 1
 if curl -fsS --max-time 3 http://127.0.0.1:3001/api/health >/dev/null && test "$(curl -s --max-time 3 -o /dev/null -w '%{http_code}' http://127.0.0.1:3001/api/wecom/start)" = 302; then
  trap - ERR
  echo '企微登录入口已启动，请测试工作台登录'
  exit 0
 fi
done
false

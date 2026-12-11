const {db,password}=require('./shared.cjs');
const [id,name,role='worker']=process.argv.slice(2);
if(!/^[a-zA-Z0-9_-]{2,40}$/.test(id||'')||!name?.trim()||name.length>40||!['admin','worker'].includes(role)){console.error('用法：node manage-user.cjs 登录账号 中文姓名 admin或worker');process.exit(1)}
if(db.prepare('SELECT id FROM users WHERE name=? AND id<>?').get(name,id)){console.error('姓名已被其他账号使用，请使用可区分的姓名');process.exit(1)}
const existing=db.prepare('SELECT name FROM users WHERE id=?').get(id);if(existing&&existing.name!==name){console.error('已有账号不能直接改名，请保持原姓名');process.exit(1)}
let input='';process.stdin.setEncoding('utf8');process.stdin.on('data',c=>input+=c);process.stdin.on('end',()=>{const p=input.replace(/\r?\n$/,'');if(p.length<12||p.length>128){console.error('密码需12～128位');process.exitCode=1;return}db.prepare('INSERT INTO users(id,name,password_hash,role,active) VALUES(?,?,?,?,1) ON CONFLICT(id) DO UPDATE SET name=excluded.name,password_hash=excluded.password_hash,role=excluded.role,active=1').run(id,name,password(p),role);db.prepare('DELETE FROM xc_sessions WHERE user_id=?').run(id);console.log('账号已创建或更新：'+id+' / '+name+' / '+role)});

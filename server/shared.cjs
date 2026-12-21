const express=require('express');
const helmet=require('helmet');
const {DatabaseSync}=require('node:sqlite');
const {randomBytes,scryptSync,timingSafeEqual,createHash}=require('node:crypto');
const path=require('node:path');
const fs=require('node:fs');
const dataDir=process.env.XC_DATA_DIR||path.join(__dirname,'data');fs.mkdirSync(dataDir,{recursive:true,mode:0o700});
const db=new DatabaseSync(path.join(dataDir,'work-orders.sqlite'));
db.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;
CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY,name TEXT NOT NULL,password_hash TEXT NOT NULL,role TEXT NOT NULL,active INTEGER NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS orders(id TEXT PRIMARY KEY,creator_id TEXT NOT NULL REFERENCES users(id),executor_id TEXT NOT NULL REFERENCES users(id),data TEXT NOT NULL,version INTEGER NOT NULL DEFAULT 1,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS xc_sessions(hash TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id),expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS xc_meta(id INTEGER PRIMARY KEY CHECK(id=1),revision INTEGER NOT NULL);
INSERT OR IGNORE INTO xc_meta VALUES(1,0);`);
const hash=t=>createHash('sha256').update(t).digest('hex');
function password(p){const salt=randomBytes(16).toString('hex');return 'scrypt:'+salt+':'+scryptSync(p,salt,64).toString('hex')}
function verify(p,h){try{const [kind,salt,key]=h.split(':');if(kind!=='scrypt'||!/^[a-f0-9]{128}$/.test(key))return false;return timingSafeEqual(Buffer.from(key,'hex'),scryptSync(p,salt,64))}catch{return false}}
const day=()=>new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Shanghai'});
const publicUser=u=>({id:u.id,name:u.name,role:u.role});
const stable=v=>JSON.stringify(v,(_,x)=>x&&typeof x==='object'&&!Array.isArray(x)?Object.fromEntries(Object.entries(x).sort(([a],[b])=>a.localeCompare(b))):x);
const rows=()=>db.prepare('SELECT data FROM orders ORDER BY created_at DESC,id').all().map(r=>JSON.parse(r.data));
const revision=()=>db.prepare('SELECT revision FROM xc_meta WHERE id=1').get().revision;
const app=express();app.disable('x-powered-by');app.use(helmet());app.use((req,res,next)=>{res.set('Cache-Control','no-store');next()});
const origin=process.env.XC_ORIGIN||'https://xingchengliwork.com';
app.use((req,res,next)=>{if(!['GET','HEAD'].includes(req.method)&&req.headers.origin!==origin)return res.status(403).json({error:'请求来源不正确，请从正式网站操作'});next()});
app.use(express.json({limit:'16mb'}));
function auth(req,res,next){const value=(req.headers.cookie||'').split(';').map(s=>s.trim()).find(s=>s.startsWith('xc_session='))?.slice(11);if(!value)return res.status(401).json({error:'请先登录'});const user=db.prepare('SELECT u.* FROM xc_sessions s JOIN users u ON u.id=s.user_id WHERE s.hash=? AND s.expires>? AND u.active=1').get(hash(value),Date.now());if(!user)return res.status(401).json({error:'登录已过期，请重新登录'});req.user=user;req.token=value;next()}
const sendAssignment=process.env.XC_WECOM_FILE&&require('./wecom.cjs')({app,db,auth},JSON.parse(fs.readFileSync(process.env.XC_WECOM_FILE,'utf8')))
const attempts=new Map();let attemptSweep=0;
app.get('/api/health',(req,res)=>res.json({success:true,message:'工单后端和数据库运行正常',mode:'shared'}));
app.post('/api/login',(req,res)=>{const ip=req.socket.remoteAddress;const now=Date.now();if(now-attemptSweep>60000){for(const [k,v] of attempts)if(v.until<now)attempts.delete(k);attemptSweep=now}const a=attempts.get(ip);if(a&&a.until>now&&a.count>=15)return res.status(429).json({error:'尝试过多，请15分钟后重试'});const {id,password:p}=req.body||{};if(typeof id!=='string'||typeof p!=='string'||p.length>200)return res.status(400).json({error:'请填写账号和密码'});const u=db.prepare('SELECT * FROM users WHERE id=? AND active=1').get(id);if(!u||!verify(p,u.password_hash)){attempts.set(ip,{count:a&&a.until>now?a.count+1:1,until:a&&a.until>now?a.until:now+900000});return res.status(401).json({error:'账号或密码不正确'})}attempts.delete(ip);db.prepare('DELETE FROM xc_sessions WHERE expires<?').run(now);const token=randomBytes(32).toString('hex');db.prepare('INSERT INTO xc_sessions VALUES(?,?,?)').run(hash(token),u.id,now+43200000);res.cookie('xc_session',token,{httpOnly:true,secure:process.env.XC_TEST!=='1',sameSite:'strict',path:'/api',maxAge:43200000});res.json({user:publicUser(u)})});
app.get('/api/session',auth,(req,res)=>res.json({user:publicUser(req.user)}));
app.post('/api/logout',auth,(req,res)=>{db.prepare('DELETE FROM xc_sessions WHERE hash=?').run(hash(req.token));res.clearCookie('xc_session',{httpOnly:true,secure:process.env.XC_TEST!=='1',sameSite:'strict',path:'/api'});res.json({success:true})});
app.get('/api/users',auth,(req,res)=>res.json({users:db.prepare('SELECT id,name,role FROM users WHERE active=1 ORDER BY name').all()}));
app.get('/api/orders',auth,(req,res)=>res.json({orders:rows(),revision:revision()}));
function bad(message,status=400){const e=new Error(message);e.status=status;throw e}
const statusList=['未开始','进行中','已完成','已结算','已报备'];
function validate(o){if(!o||typeof o!=='object'||Array.isArray(o))bad('工单格式错误');for(const k of ['id','title','project','location','date','dueDate','module','creator','person','status','type','priority','description','solution','remark','source'])if(typeof o[k]!=='string'||o[k].length>2000)bad('工单字段无效：'+k);if(!o.id||o.id.length>100||!o.title.trim()||!o.location.trim()||!/^\d{4}-\d{2}-\d{2}$/.test(o.dueDate)||!statusList.includes(o.status)||!['维修','保洁'].includes(o.module))bad('请检查任务、位置、日期和状态');if(!Number.isFinite(o.labor)||o.labor<0||o.labor>99999)bad('人工费无效');if(!Array.isArray(o.materials)||o.materials.length>100||o.materials.some(m=>typeof m.name!=='string'||!m.name.trim()||m.name.length>100||!Number.isFinite(m.qty)||m.qty<=0||m.qty>999||!Number.isFinite(m.price)||m.price<0||m.price>99999))bad('材料费用无效');if(!Array.isArray(o.photos)||o.photos.length>12||o.photos.some(p=>!['维修前','维修后'].includes(p.kind)||typeof p.src!=='string'||p.src.length>1000000||!/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+=*$/.test(p.src))||['维修前','维修后'].some(k=>o.photos.filter(p=>p.kind===k).length>6))bad('照片格式、数量或体积不符合要求');}
db.exec(`CREATE TABLE IF NOT EXISTS xc_trash(
 id TEXT PRIMARY KEY,creator_id TEXT,executor_id TEXT,data TEXT,version INTEGER,
 created_at TEXT,updated_at TEXT,removed_by TEXT,removed_at TEXT DEFAULT CURRENT_TIMESTAMP)`)
function onlyAdmin(req,res,next){
 if(req.user.role!=='admin')return res.status(403).json({error:'仅管理员可操作回收站'})
 next()
}
app.get('/api/trash',auth,onlyAdmin,(req,res)=>{
 const items=db.prepare(`SELECT id,json_extract(data,'$.title') title,json_extract(data,'$.project') project,
 json_extract(data,'$.location') location,json_extract(data,'$.status') status FROM xc_trash ORDER BY removed_at DESC`).all()
 res.json({items,revision:revision()})
})
app.post('/api/trash',auth,(req,res)=>{
 const {ids,action,revision:rev}=req.body||{}
 if(!['remove','restore'].includes(action)||!Array.isArray(ids)||!ids.length||ids.length>2000||ids.some(i=>typeof i!=='string')||new Set(ids).size!==ids.length)bad('请选择有效工单')
 const remove=action==='remove'
 if(req.user.role!=='admin'&&(!remove||ids.length!==1||db.prepare('SELECT creator_id FROM orders WHERE id=?').get(ids[0])?.creator_id!==req.user.id))bad('只有创建者和管理员可以删除工单，仅管理员可恢复',403)
 db.exec('BEGIN IMMEDIATE')
 try{
  if(rev!==revision())bad('工单已更新，请关闭弹窗并刷新工单后重试',409)
  const move=db.prepare(remove?
   'INSERT INTO xc_trash(id,creator_id,executor_id,data,version,created_at,updated_at,removed_by) SELECT id,creator_id,executor_id,data,version,created_at,updated_at,? FROM orders WHERE id=?':
   'INSERT INTO orders(id,creator_id,executor_id,data,version,created_at,updated_at) SELECT id,creator_id,executor_id,data,version,created_at,updated_at FROM xc_trash WHERE id=?')
  const clear=db.prepare(remove?'DELETE FROM orders WHERE id=?':'DELETE FROM xc_trash WHERE id=?')
  for(const id of ids){
   if((remove?move.run(req.user.id,id):move.run(id)).changes!==1)bad('工单不存在，请刷新后重试',409)
   clear.run(id)
  }
  db.exec('UPDATE xc_meta SET revision=revision+1 WHERE id=1')
  db.exec('COMMIT')
 }catch(e){db.exec('ROLLBACK');throw e}
 res.json({orders:rows(),revision:revision()})
})
db.exec('CREATE TABLE IF NOT EXISTS xc_helpers(order_id TEXT,user_id TEXT REFERENCES users(id),PRIMARY KEY(order_id,user_id))')
app.put('/api/orders',auth,async(req,res,next)=>{try{const assignments=[];const body=req.body;if(!body||!Number.isSafeInteger(body.revision)||!Array.isArray(body.orders)||body.orders.length>2000)bad('提交格式不正确');db.exec('BEGIN IMMEDIATE');try{if(body.revision!==revision())bad('其他同事已更新工单，请刷新列表后重试。未保存内容仍保留在当前表单。',409);if(body.correct!==undefined){
 if(typeof body.correct!=='string'||body.orders.length!==1||body.orders[0]?.id!==body.correct)bad('请一次修改一张工单')
 const row=db.prepare('SELECT creator_id FROM orders WHERE id=?').get(body.correct)
 if(!row||row.creator_id!==req.user.id)bad('只有创建者可以撤销并重新编辑',403)
}
const current=db.prepare('SELECT * FROM orders').all();const byId=new Map(current.map(r=>[r.id,r]));const ids=new Set(body.orders.map(o=>o.id));if(ids.size!==body.orders.length)bad('工单编号重复');const people=db.prepare('SELECT id,name FROM users WHERE active=1').all();const personByName=new Map(people.map(u=>[u.name,u.id]));let changed=false;for(const raw of body.orders){const previous=byId.get(raw.id);const old=previous?JSON.parse(previous.data):null;if(body.correct!==raw.id&&old&&stable(old)===stable(raw))continue;validate(raw);const o={...raw};const names=o.persons===undefined?[o.person]:o.persons
if(!Array.isArray(names)||!names.length||names.some(n=>typeof n!=='string'||!n)||new Set(names).size!==names.length||names.join('、')!==o.person)bad('请选择有效的执行人')
const changedTeam=!previous||stable(names)!==stable(old.persons||[old.person])
const before=previous?[previous.executor_id,...db.prepare('SELECT user_id FROM xc_helpers WHERE order_id=?').all(o.id).map(r=>r.user_id)]:[]
if(changedTeam&&names.some(n=>!personByName.has(n)))bad('执行人必须是已启用的人员')
const team=changedTeam?names.map(n=>personByName.get(n)):before
if(body.correct===o.id){
 if(!o.description.trim()||!o.type.trim()||o.dueDate<day()||names.some(n=>!personByName.has(n)))bad('请核对任务描述、日期和执行人')
 const edited={...old,status:'未开始',completedAt:'',title:o.description.trim().split('\n')[0].slice(0,60),persons:o.persons}
 for(const k of ['module','project','location','type','description','person','priority','dueDate','remark'])edited[k]=o[k]
 edited.events=[...(old.events||[]),'撤销并重新派单 · '+req.user.name+' · '+old.status+' → 未开始 · '+old.person+' → '+o.person+' · '+new Date().toISOString()]
 db.prepare('UPDATE orders SET executor_id=?,data=?,version=version+1,updated_at=CURRENT_TIMESTAMP WHERE id=?').run(team[0],JSON.stringify(edited),o.id)
 for(const uid of team)assignments.push([o.id,uid])
}else if(!previous){if(db.prepare('SELECT 1 FROM xc_trash WHERE id=?').get(o.id))bad('工单已删除',409);if(o.creator!==req.user.name||o.status!=='未开始'||o.photos.length||o.materials.length||o.labor!==0)bad('新建工单内容无效');o.date=day();o.completedAt='';o.events=['创建并派单 · '+req.user.name+' · '+new Date().toISOString()];db.prepare('INSERT INTO orders(id,creator_id,executor_id,data) VALUES(?,?,?,?)').run(o.id,req.user.id,team[0],JSON.stringify(o));}
else{const admin=req.user.role==='admin';if(o.creator!==old.creator||o.date!==old.date||o.id!==old.id)bad('不能修改创建信息');const reassign=admin&&o.status==='未开始'&&!['已完成','已结算'].includes(old.status)&&(changedTeam||o.dueDate!==old.dueDate||old.status==='已报备');if(reassign&&['title','project','location','module','type','priority','description','source','solution','remark','labor','materials','photos'].some(k=>stable(o[k])!==stable(old[k])))bad('重新安排时不能同时修改处理记录');if(!reassign){if(changedTeam||o.dueDate!==old.dueDate)bad('只有管理员可以重新安排');if(!before.includes(req.user.id)&&!(admin&&old.status==='已完成'&&o.status==='已结算'))bad('只有执行人可以处理此任务',403);for(const k of ['title','project','location','module','type','priority','description','source'])if(o[k]!==old[k])bad('处理任务时不能修改基本信息');const allowed={'未开始':['进行中'],'进行中':['进行中','已完成','已报备'],'已完成':admin?['已结算']:[],'已结算':[],'已报备':[]};if(!allowed[old.status]?.includes(o.status))bad('不允许的状态变更');if(old.status!=='进行中'&&['solution','remark','labor','materials','photos'].some(k=>JSON.stringify(o[k])!==JSON.stringify(old[k])))bad('只有进行中的任务可以编辑记录');}if(o.status==='已完成'&&!o.photos.some(p=>p.kind==='维修后'))bad('请先上传完工照片，再确认完成任务');o.completedAt=o.status==='已完成'&&old.status!=='已完成'?day():old.completedAt||'';o.events=[...(old.events||[]),old.status!==o.status?old.status+' → '+o.status+' · '+req.user.name+' · '+new Date().toISOString():'保存处理记录 · '+req.user.name+' · '+new Date().toISOString()];db.prepare('UPDATE orders SET executor_id=?,data=?,version=version+1,updated_at=CURRENT_TIMESTAMP WHERE id=?').run(team[0],JSON.stringify(o),o.id);}
if(changedTeam){
 db.prepare('DELETE FROM xc_helpers WHERE order_id=?').run(o.id)
 for(const uid of team.slice(1))db.prepare('INSERT INTO xc_helpers VALUES(?,?)').run(o.id,uid)
 for(const uid of team)if(body.correct!==o.id&&!before.includes(uid))assignments.push([o.id,uid])
}
changed=true;}
if(changed)db.exec('UPDATE xc_meta SET revision=revision+1 WHERE id=1');db.exec('COMMIT')}catch(e){db.exec('ROLLBACK');throw e}
const result={orders:rows(),revision:revision()}
if(assignments.length){
 const send=args=>sendAssignment?sendAssignment(...args).catch(()=>'企微提醒未确认，请联系执行人'):'企微未配置，未发送提醒'
 if(assignments.length===1)result.notice=await send(assignments[0])
 else{
  if(assignments.length<=12){
   const results=await Promise.all(assignments.map(send))
   const sent=results.filter(x=>x==='企微提醒已提交').length
   result.notice='企微提醒已提交 '+sent+'/'+results.length+(sent<results.length?'，请核对企微绑定及可见范围':'')
  }else{
  result.notice='正在分批提交企微提醒'
  void (async()=>{for(const args of assignments)await send(args)})()
  }
 }
}
res.json(result)}catch(e){next(e)}});
app.use((err,req,res,next)=>{res.status(err.status||500).json({error:err.status?err.message:'服务器处理失败，请联系管理员；本次操作未保存'})});
if(require.main===module){const port=Number(process.env.PORT||3001);app.listen(port,'127.0.0.1',()=>console.log('共享工单服务监听 127.0.0.1:'+port))}
module.exports={app,db,password};


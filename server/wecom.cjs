const {randomBytes,createHash}=require('node:crypto')
const express=require('express')
const rand=()=>randomBytes(32).toString('hex')
const hash=s=>createHash('sha256').update(s).digest('hex')
const esc=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const origin='https://xingchengliwork.com'
const root='/api/wecom'
const page=(title,body)=>`<!doctype html><html lang="zh"><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><title>星橙里工单</title><style>body{background:#f6f6f5;color:#262829;font:16px/1.6 system-ui;margin:6vh auto;padding:16px;max-width:520px}main{background:white;border-radius:18px;padding:24px}b,a{color:#995100}h1{font-size:23px}form{border-top:1px solid #eee;padding:16px 0;overflow-wrap:anywhere}button,input{font:inherit;border:1px solid #ddd;background:white;padding:10px;border-radius:9px;max-width:95%;margin:6px 4px 6px 0}button:first-of-type{background:#ffab30;border:0}</style><main><b>星橙里 · 工单管理</b><h1>${title}</h1>${body}<p><a href="/">返回工单首页</a></p></main></html>`
module.exports=function mount({app,db,auth},config,request=fetch){
 const {corp,agent,secret}=config
 db.exec("CREATE TABLE IF NOT EXISTS xc_wecom(id TEXT PRIMARY KEY,corp TEXT,uid TEXT,status TEXT DEFAULT 'pending',UNIQUE(corp,uid))")
 const states=new Map()
 let cached,until=0
 async function call(route,params,body){
  const url=new URL('https://qyapi.weixin.qq.com/cgi-bin/'+route)
  url.search=new URLSearchParams(params)
  const res=await request(url,{...(body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(4500),redirect:'error'})
  const data=await res.json()
  if(!res.ok||data.errcode){if([40014,42001].includes(data.errcode))until=0;throw new Error(String(Number(data.errcode)||0))}
  return data
 }
 async function token(){
  if(Date.now()<until)return cached
  const data=await call('gettoken',{corpid:corp,corpsecret:secret})
  if(!data.access_token)throw Error()
  cached=data.access_token
  until=Date.now()+Math.max(0,data.expires_in-300)*1000
  return cached
 }
 const cookie={httpOnly:true,secure:true,sameSite:'lax',path:root}
 app.get(root+'/start',(req,res)=>{
  for(const [k,v] of states)if(v.end<Date.now())states.delete(k)
  if(states.size>=5000)return res.sendStatus(429)
  const state=rand(),key=rand()
  states.set(state,{key,order:typeof req.query.order==='string'&&req.query.order.length<=100?req.query.order:'',end:Date.now()+300000})
  res.cookie('xc_nonce',key,{...cookie,maxAge:300000})
  const query=new URLSearchParams({appid:corp,redirect_uri:origin+root+'/callback',response_type:'code',scope:'snsapi_base',agentid:agent,state})
  res.redirect('https://open.weixin.qq.com/connect/oauth2/authorize?'+query+'#wechat_redirect')
 })
 app.get(root+'/callback',async(req,res)=>{
  const {state,code}=req.query,entry=states.get(state)
  if(!entry||entry.end<Date.now()||!(req.headers.cookie||'').split(';').some(x=>x.trim()==='xc_nonce='+entry.key)||typeof code!=='string'||!code||code.length>512)return res.status(400).send(page('授权已失效','请从企业微信工作台重新进入。'))
  states.delete(state)
  res.clearCookie('xc_nonce',cookie)
  res.clearCookie('xc_session',{path:'/api',secure:true,httpOnly:true,sameSite:'strict'})
  let uid
  try{
   const data=await call('auth/getuserinfo',{access_token:await token(),code})
   uid=data.userid||data.UserId
  }catch(e){return res.status(502).send(page('企微授权失败','请重新进入或联系管理员。错误码 '+(Number(e.message)||'连接异常')))}
  if(typeof uid!=='string'||!uid||uid.length>128)return res.status(403).send(page('无法识别内部成员','请使用本企业账号登录。'))
  db.prepare('INSERT OR IGNORE INTO xc_wecom(id,corp,uid) VALUES(?,?,?)').run('wx_'+rand(),corp,uid)
  const w=db.prepare('SELECT * FROM xc_wecom WHERE corp=? AND uid=?').get(corp,uid)
  if(w.status==='pending')return res.send(page('等待管理员审核','申请已提交。审核通过后请重新打开工作台里的星橙里工单。'))
  if(w.status!=='approved'||!db.prepare("SELECT 1 FROM users WHERE id=? AND active=1 AND role IN ('worker','admin')").get(w.id))return res.status(403).send(page('未获访问权限','请联系管理员。'))
  const key=rand()
  db.prepare('DELETE FROM xc_sessions WHERE expires<?').run(Date.now())
  db.prepare('INSERT INTO xc_sessions VALUES(?,?,?)').run(hash(key),w.id,Date.now()+43200000)
  res.cookie('xc_session',key,{secure:true,httpOnly:true,sameSite:'strict',path:'/api',maxAge:43200000})
  res.redirect(entry.order?'/#order='+encodeURIComponent(entry.order):'/')
 })
 app.get(root+'/review',(req,res)=>res.redirect('/#staff'))
 const admin=(req,res,next)=>req.user.role==='admin'?next():res.status(403).json({error:'仅管理员可管理人员'})
 function list(req,res){
  const members=db.prepare("SELECT w.id,w.uid,w.status,u.name,u.role FROM xc_wecom w LEFT JOIN users u ON u.id=w.id WHERE w.corp=? ORDER BY w.rowid DESC").all(corp)
  res.json({members,root:req.user.id==='admin'})
 }
 app.get(root+'/staff',auth,admin,list)
 app.post(root+'/staff',auth,admin,(req,res)=>{
  const {id,action,name,status,role}=req.body||{}
  const fail=(error,n=400)=>res.status(n).json({error})
  if(typeof id!=='string'||!['approve','block','admin','worker','rename'].includes(action))return fail('无效操作')
  const w=db.prepare('SELECT w.status,u.role,u.name FROM xc_wecom w LEFT JOIN users u ON w.id=u.id WHERE w.corp=? AND w.id=?').get(corp,id)
  if(!w||w.status!==status||role!==w.role)return fail('名单有变动，请刷新后重试',409)
  const change=action==='admin'||action==='worker'
  if(id===req.user.id||id==='admin'||((change||w.role==='admin')&&req.user.id!=='admin'))return fail('仅原管理员可调整管理员权限',403)
  if((change&&status!=='approved')||(action==='approve'&&status==='approved')||(action==='block'&&status==='blocked'))return fail('不支持此操作')
  if(action==='rename'){
   if(!w.name||!role)return fail('请先审核员工')
   if(req.body.previous!==w.name)return fail('姓名已变更，请刷新名单后重试',409)
   if(typeof name!=='string'||!name.trim()||name.length>40||/[、\x00-\x1f]/.test(name))return fail('请输入有效姓名，不能包含顿号')
   const next=name.trim()
   if(next===w.name)return list(req,res)
   if(db.prepare('SELECT 1 FROM users WHERE name=?').get(next))return fail('姓名已占用，请补充部门或工号')
   db.exec('BEGIN IMMEDIATE')
   try{
    db.prepare('UPDATE users SET name=? WHERE id=?').run(next,id)
    for(const table of ['orders','xc_trash']){
     const rows=db.prepare('SELECT id,creator_id,executor_id,data FROM '+table+' WHERE creator_id=? OR executor_id=? OR id IN (SELECT order_id FROM xc_helpers WHERE user_id=?)').all(id,id,id)
     const update=db.prepare('UPDATE '+table+' SET data=?,version=version+1 WHERE id=?')
     for(const row of rows){
      const order=JSON.parse(row.data)
      if(row.creator_id===id)order.creator=next
      if(order.persons){
       order.persons=order.persons.map(n=>n===w.name?next:n)
       order.person=order.persons.join('、')
      }else if(row.executor_id===id)order.person=next
      update.run(JSON.stringify(order),row.id)
     }
    }
    db.exec('UPDATE xc_meta SET revision=revision+1 WHERE id=1')
    db.exec('COMMIT')
   }catch(e){db.exec('ROLLBACK');throw e}
   return list(req,res)
  }
  if(action==='approve'&&!role&&(typeof name!=='string'||!name.trim()||name.length>40||db.prepare('SELECT 1 FROM users WHERE name=?').get(name.trim())))return fail('姓名为空或已占用，请补充部门或工号')
  db.exec('BEGIN IMMEDIATE')
  try{
   if(change)db.prepare('UPDATE users SET role=? WHERE id=?').run(action,id)
   else{
    if(action==='approve'&&!role)db.prepare("INSERT INTO users(id,name,password_hash,role,active) VALUES(?,?,'!','worker',1)").run(id,name.trim())
    else db.prepare("UPDATE users SET active=?,role='worker' WHERE id=?").run(action==='approve'?1:0,id)
    db.prepare('UPDATE xc_wecom SET status=? WHERE id=?').run(action==='approve'?'approved':'blocked',id)
   }
   if(action==='block'||change)db.prepare('DELETE FROM xc_sessions WHERE user_id=?').run(id)
   db.exec('COMMIT')
  }catch(e){db.exec('ROLLBACK');throw e}
  list(req,res)
 })
 return async function sendAssignment(id,executor){
  const member=db.prepare("SELECT uid FROM xc_wecom WHERE id=? AND corp=? AND status='approved'").get(executor,corp)
  if(!member||!member.uid||/[|@\s]/.test(member.uid))return '未发送提醒，请核对执行人的企微绑定'
  try{
   for(let i=0;i<2;i++){
    const access_token=await token()
    const current=db.prepare("SELECT data FROM orders WHERE id=? AND (executor_id=? OR EXISTS(SELECT 1 FROM xc_helpers WHERE order_id=orders.id AND user_id=?))").get(id,executor,executor)
    if(!current||JSON.parse(current.data).status!=='未开始')return '工单已变化，未发送提醒'
    const o=JSON.parse(current.data)
    const short=s=>esc(Array.from(s.replace(/[\r\n]+/g,' ')).slice(0,36).join(''))
    const body={touser:member.uid,agentid:Number(agent),msgtype:'textcard',textcard:{
     title:'星橙里 · 新工单待处理',
     description:[short(o.title),short(o.project)+' · '+short(o.location),short(o.priority)+' · 截止 '+o.dueDate].join('\n'),
     url:origin+root+'/start?order='+encodeURIComponent(id),btntxt:'查看工单'}}
    const result=await call('message/send',{access_token},body).catch(e=>{
     if(i===0&&['40014','42001'].includes(e.message))return null
     throw e
    })
    if(!result)continue
    if(result.invaliduser||result.unlicenseduser||result.errcode!==0)return '企微未接受提醒，请检查应用可见范围'
    return '企微提醒已提交'
   }
  }catch(e){return '企微提醒未确认'+(Number(e.message)?'（错误码 '+Number(e.message)+'）':'')+'，请联系执行人，无需重复派单'}
 }
}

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
 async function call(route,params){
  const url=new URL('https://qyapi.weixin.qq.com/cgi-bin/'+route)
  url.search=new URLSearchParams(params)
  const res=await request(url,{signal:AbortSignal.timeout(8000),redirect:'error'})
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
  states.set(state,{key,end:Date.now()+300000})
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
  if(w.status!=='approved'||!db.prepare("SELECT 1 FROM users WHERE id=? AND active=1 AND role='worker'").get(w.id))return res.status(403).send(page('未获访问权限','请联系管理员。'))
  const key=rand()
  db.prepare('DELETE FROM xc_sessions WHERE expires<?').run(Date.now())
  db.prepare('INSERT INTO xc_sessions VALUES(?,?,?)').run(hash(key),w.id,Date.now()+43200000)
  res.cookie('xc_session',key,{secure:true,httpOnly:true,sameSite:'strict',path:'/api',maxAge:43200000})
  res.redirect('/')
 })
 const admin=(req,res,next)=>req.user.role==='admin'?next():res.sendStatus(403)
 app.get(root+'/review',auth,admin,(req,res)=>{
  const rows=db.prepare("SELECT w.*,u.name FROM xc_wecom w LEFT JOIN users u ON u.id=w.id WHERE w.corp=? ORDER BY w.status='pending' DESC").all(corp)
  res.send(page('员工登录审核','请对照企微通讯录核实成员账号。通过后可查看全部工单和照片。<p>'+(rows.length?'':'暂无申请')+'</p>'+rows.map(w=>{
   const status={pending:'待审核',approved:'已通过',blocked:'已停用'}[w.status]
   return `<form method=post><input type=hidden name=id value="${w.id}">${status} · 企微账号 <strong>${esc(w.uid)}</strong><br>${w.name?esc(w.name):'<input name=name placeholder="填写员工姓名" maxlength=40 required>'}<br>${w.status==='approved'?'':'<button name=action value=approve>通过</button>'}${w.status==='blocked'?'':'<button formnovalidate name=action value=block>拒绝或停用</button>'}</form>`
  }).join('')))
 })
 app.post(root+'/review',auth,admin,express.urlencoded({extended:false,limit:'4kb'}),(req,res)=>{
  const {id,action,name}=req.body||{}
  const w=typeof id==='string'&&db.prepare('SELECT * FROM xc_wecom WHERE id=? AND corp=?').get(id,corp)
  if(!w||!['approve','block'].includes(action))return res.sendStatus(400)
  db.exec('BEGIN IMMEDIATE')
  try{
   if(action==='approve'){
    if(!db.prepare('SELECT 1 FROM users WHERE id=?').get(id)){
     if(typeof name!=='string'||!name.trim()||name.length>40||db.prepare('SELECT 1 FROM users WHERE name=?').get(name.trim())){
      db.exec('ROLLBACK');return res.status(400).send(page('姓名为空或已占用','<a href="review">返回填写唯一姓名</a>'))
     }
     db.prepare("INSERT INTO users VALUES(?,?,'!','worker',1)").run(id,name.trim())
    }else db.prepare('UPDATE users SET active=1 WHERE id=?').run(id)
   }else{
    db.prepare('UPDATE users SET active=0 WHERE id=?').run(id)
    db.prepare('DELETE FROM xc_sessions WHERE user_id=?').run(id)
   }
   db.prepare('UPDATE xc_wecom SET status=? WHERE id=?').run(action==='approve'?'approved':'blocked',id)
   db.exec('COMMIT')
  }catch(e){db.exec('ROLLBACK');throw e}
  res.redirect(303,root+'/review')
 })
 return token
}

const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs')
process.env.XC_DATA_DIR=fs.mkdtempSync('/tmp/xcwx-')
const nativeFetch=fetch
global.fetch=(url,options)=>url.hostname==='qyapi.weixin.qq.com'?Promise.resolve(Response.json({access_token:'token',expires_in:7200,userid:'worker'})):nativeFetch(url,options)
process.env.XC_WECOM_FILE=process.env.XC_DATA_DIR+'/test.json'
fs.writeFileSync(process.env.XC_WECOM_FILE,JSON.stringify({corp:'demo',agent:'1',secret:'test'}))
const {app,db,password}=require('../server/shared.cjs')
test('WeCom approval',async t=>{
 db.prepare("insert into users values('admin','管理员',?,'admin',1)").run(password('demo'))
 const s=app.listen(0);t.after(()=>s.close())
 const call=(p,cookie='',body,actor='admin')=>fetch('http://localhost:'+s.address().port+'/api/'+p,{headers:{cookie,actor,origin:'https://xingchengliwork.com'},method:body?'POST':'GET',body,redirect:'manual'})
 async function login(){
 const r=await call('wecom/start'),c=r.headers.get('set-cookie').split(';')[0],p='wecom/callback?code=x&state='+new URL(r.headers.get('location')).searchParams.get('state')
 assert.equal((await call(p)).status,400)
 const a=await call(p,c)
 assert.equal((await call(p,c)).status,400)
 return a}
 assert.match(await (await login()).text(),/等待管理员审核/)
 const {id}=db.prepare('select id from xc_wecom').get()
 
 const loginRes=await fetch('http://localhost:'+s.address().port+'/api/login',{method:'POST',headers:{origin:'https://xingchengliwork.com','Content-Type':'application/json'},body:JSON.stringify({id:'admin',password:'demo'})})
 const ac=loginRes.headers.get('set-cookie').split(';')[0]

 assert.equal((await call('wecom/review')).headers.get('location'),'/#staff')
 assert.equal((await call('wecom/staff')).status,401)
 assert.match(await (await call('wecom/staff',ac)).text(),/worker/)
 const review=(action,status,role,c=ac)=>fetch('http://localhost:'+s.address().port+'/api/wecom/staff',{method:'POST',headers:{cookie:c,origin:'https://xingchengliwork.com','Content-Type':'application/json'},body:JSON.stringify({id,action,status,role,name:'员工'})})
 assert.equal((await review('approve','pending',null)).status,200)
 assert.equal((await review('approve','pending',null)).status,409)
 const sign=async()=>(await login()).headers.getSetCookie().at(-1).split(';')[0]
 let cookie=await sign()
 assert.equal((await call('wecom/staff',cookie)).status,403)
 assert.equal((await review('admin','approved','worker',cookie)).status,403)
 assert.equal((await review('admin','approved','worker')).status,200)
 assert.equal((await call('session',cookie)).status,401)
 cookie=await sign()
 assert.equal((await call('wecom/staff',cookie)).status,200)
 assert.equal((await review('worker','approved','admin',cookie)).status,403)
 assert.equal((await review('worker','approved','admin')).status,200)
 cookie=await sign()
 assert.equal((await review('block','approved','worker')).status,200)
 assert.equal((await call('session',cookie)).status,401)
 assert.equal((await login()).status,403)
 assert.equal((await review('approve','blocked','worker')).status,200)
 assert.equal((await call('session',await sign()).then(r=>r.json())).user.role,'worker')
})

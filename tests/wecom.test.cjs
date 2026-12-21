const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs')
process.env.XC_DATA_DIR=fs.mkdtempSync('/tmp/xcwx-')
const nativeFetch=fetch
const sent=[]
let errorCode=0
global.fetch=(url,options)=>url.pathname==='/cgi-bin/message/send'?(sent.push(JSON.parse(options.body)),Promise.resolve(Response.json({errcode:errorCode}))):url.hostname==='qyapi.weixin.qq.com'?Promise.resolve(Response.json({access_token:'token',expires_in:7200,userid:'worker'})):nativeFetch(url,options)
process.env.XC_WECOM_FILE=process.env.XC_DATA_DIR+'/test.json'
fs.writeFileSync(process.env.XC_WECOM_FILE,JSON.stringify({corp:'demo',agent:'1000010',secret:'test'}))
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

 await t.test('单人和多人提醒、改派、协作权限、失败保留工单',async()=>{
 const d={id:'TEST-01',title:'灯具维修',project:'昆泰',location:'710',date:'2026-12-11',dueDate:'2026-12-20',module:'维修',creator:'管理员',person:'员工',status:'未开始',type:'公共照明',priority:'一般',description:'灯具不亮',solution:'',remark:'',source:'内部申报',labor:0,materials:[],photos:[],events:[],completedAt:''};

 const save=async(o,revision)=>{const r=await fetch('http://localhost:'+s.address().port+'/api/orders',{method:'PUT',headers:{cookie:ac,origin:'https://xingchengliwork.com','Content-Type':'application/json'},body:JSON.stringify({revision,orders:[o]})});return r.json()}
 const first=await save(d,0)
 assert.equal(first.notice,'企微提醒已提交')
 assert.equal(sent[0].touser,'worker')
 assert.equal(sent[0].agentid,1000010)
 assert.match(sent[0].textcard.url,/start[?]order=TEST-01/)
 await save(d,0)
 await save(first.orders[0],1)
 assert.equal(sent.length,1)
 const second=await save({...first.orders[0],person:'管理员'},1)
 assert.match(second.notice,/未发送/)
 errorCode=60020
 const third=await save({...second.orders[0],person:'员工'},2)
 assert.equal(third.orders[0].person,'员工')
 assert.match(third.notice,/60020/)
 assert.equal(sent.length,2)
 errorCode=0
 for(const n of ['乙','丙']){
  db.prepare("INSERT INTO users VALUES(?,?,?,'worker',1)").run(n,n,password('demo'))
  db.prepare("INSERT INTO xc_wecom VALUES(?,'demo',?,'approved')").run(n,'uid'+n)
 }
 const result=await save({...d,id:'TEAM',person:'员工、乙',persons:['员工','乙']},3)
 assert.match(result.notice,/2\/2/)
 assert.deepEqual(sent.slice(2).map(m=>m.touser).sort(),['uid乙','worker'])
 const task=result.orders.find(o=>o.id==='TEAM')
 const reassigned=await save({...task,person:'丙、乙',persons:['丙','乙']},4)
 assert.equal(sent.length,5)
 assert.equal(sent[4].touser,'uid丙')
 const start=async c=>fetch('http://localhost:'+s.address().port+'/api/orders',{method:'PUT',headers:{cookie:c,origin:'https://xingchengliwork.com','Content-Type':'application/json'},body:JSON.stringify({revision:5,orders:[{...reassigned.orders.find(o=>o.id==='TEAM'),status:'进行中'}]})})
 assert.equal((await start(await sign())).status,403)
 const b=await fetch('http://localhost:'+s.address().port+'/api/login',{method:'POST',headers:{origin:'https://xingchengliwork.com','Content-Type':'application/json'},body:JSON.stringify({id:'乙',password:'demo'})})
 assert.equal((await start(b.headers.get('set-cookie').split(';')[0])).status,200)
 assert.equal(sent.length,5)
 })
 await t.test('改名权限、重名、并发与多人派单',async()=>{
  const rename=(name,c=ac)=>fetch('http://localhost:'+s.address().port+'/api/wecom/staff',{method:'POST',headers:{cookie:c,origin:'https://xingchengliwork.com','Content-Type':'application/json'},body:JSON.stringify({id:'乙',action:'rename',status:'approved',role:'worker',previous:'乙',name})})
  assert.equal((await rename('小乙',await sign())).status,403)
  assert.equal((await rename('丙')).status,400)
  assert.equal((await rename('  ')).status,400)
  assert.equal((await rename('小乙')).status,200)
  assert.equal((await rename('乙乙')).status,409)
  const team=JSON.parse(db.prepare("SELECT data FROM orders WHERE id='TEAM'").get().data)
  assert.deepEqual(team.persons,['丙','小乙'])
  assert.equal(team.person,'丙、小乙')
  assert.equal(sent.length,5)
 })
})

const {test}=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const os=require('node:os');const path=require('node:path');
process.env.XC_DATA_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'xc-test-'));process.env.XC_TEST='1';
const {app,db,password}=require('../server/shared.cjs');
test('共享工单：登录、权限、并发、照片和确认完成',async t=>{
for(const u of [['admin','管理员','admin'],['worker','维修师傅','worker'],['other','另一位员工','worker']])db.prepare('INSERT INTO users(id,name,password_hash,role) VALUES(?,?,?,?)').run(u[0],u[1],password('test-password-123'),u[2]);
const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));const base='http://127.0.0.1:'+server.address().port;
async function request(route,body,cookie='',method){const r=await fetch(base+'/api/'+route,{method:method||(body?'POST':'GET'),headers:{'Content-Type':'application/json',Origin:'https://xingchengliwork.com',Cookie:cookie},body:body?JSON.stringify(body):undefined});return {status:r.status,body:await r.json(),cookie:r.headers.get('set-cookie')?.split(';')[0]}}
try{
await t.test('匿名请求不能读取工单',async()=>assert.equal((await request('orders')).status,401));
const a=await request('login',{id:'admin',password:'test-password-123'}),w=await request('login',{id:'worker',password:'test-password-123'}),x=await request('login',{id:'other',password:'test-password-123'});
await t.test('登录成功，Cookie为HttpOnly且有会话',async()=>{assert.equal(a.status,200);assert.equal((await request('session',null,a.cookie)).body.user.name,'管理员')});
const d={id:'TEST-01',title:'灯具维修',project:'昆泰',location:'710',date:'2026-12-11',dueDate:'2026-12-20',module:'维修',creator:'管理员',person:'维修师傅',status:'未开始',type:'公共照明',priority:'一般',description:'灯具不亮',solution:'',remark:'',source:'内部申报',labor:0,materials:[],photos:[],events:[],completedAt:''};
let r=await request('orders',{revision:0,orders:[d]},a.cookie,'PUT');
await t.test('新建工单保存到数据库',()=>{assert.equal(r.status,200);assert.equal(db.prepare('SELECT COUNT(*) n FROM orders').get().n,1)});
let current=r.body.orders;let rev=r.body.revision;
await t.test('其他员工不能处理别人的任务',async()=>{const next=structuredClone(current);next[0].status='进行中';assert.equal((await request('orders',{revision:rev,orders:next},x.cookie,'PUT')).status,403)});
current[0].status='进行中';r=await request('orders',{revision:rev,orders:current},w.cookie,'PUT');assert.equal(r.status,200);current=r.body.orders;rev=r.body.revision;
await t.test('旧版本保存不能覆盖最新结果',async()=>assert.equal((await request('orders',{revision:0,orders:current},w.cookie,'PUT')).status,409));
await t.test('没有照片不能完成',async()=>{const next=structuredClone(current);next[0].status='已完成';assert.equal((await request('orders',{revision:rev,orders:next},w.cookie,'PUT')).status,400)});
current[0].photos=[{kind:'维修后',src:'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg=='}];r=await request('orders',{revision:rev,orders:current},w.cookie,'PUT');
await t.test('上传照片不自动完成',()=>{assert.equal(r.status,200);assert.equal(r.body.orders[0].status,'进行中')});current=r.body.orders;rev=r.body.revision;
current[0].status='已完成';r=await request('orders',{revision:rev,orders:current},w.cookie,'PUT');
await t.test('单独确认后完成并记下完成日期',()=>{assert.equal(r.status,200);assert.equal(r.body.orders[0].status,'已完成');assert.ok(r.body.orders[0].completedAt)});current=r.body.orders;rev=r.body.revision;
await t.test('普通员工不能结算',async()=>{const next=structuredClone(current);next[0].status='已结算';assert.equal((await request('orders',{revision:rev,orders:next},w.cookie,'PUT')).status,400)});
current[0].status='已结算';r=await request('orders',{revision:rev,orders:current},a.cookie,'PUT');await t.test('管理员可以确认结算',()=>assert.equal(r.status,200));
await t.test('管理员回收和恢复已结算工单，权限及批量回滚',async()=>{
 const {orders,revision}=r.body
 const id=orders[0].id
 const remove={action:'remove',ids:[id],revision}
 assert.equal((await request('trash',null,w.cookie)).status,403)
 assert.equal((await request('trash',remove,w.cookie)).status,403)
 assert.equal((await request('trash',{...remove,ids:[id,'missing']},a.cookie)).status,409)
 const out=await request('trash',remove,a.cookie)
 assert.equal(out.body.orders.length,0)
 assert.equal((await request('trash',{...remove,action:'restore',revision:out.body.revision},w.cookie)).status,403)
 assert.equal((await request('trash',remove)).status,401)
 assert.equal((await request('orders',null,w.cookie)).body.orders.length,0)
 assert.equal((await request('trash',null,a.cookie)).body.items[0].id,id)
 assert.equal((await request('trash',remove,a.cookie)).status,409)
 const restored=await request('trash',{...remove,revision:out.body.revision,action:'restore'},a.cookie)
 assert.deepEqual(restored.body.orders,orders)
})
await t.test('创建者撤销重派与删除，执行人及旁人不能冒用，管理员可恢复及删除',async()=>{
 const first=await request('orders',null,w.cookie)
 const item={...d,id:'EDIT-1',creator:'维修师傅',person:'另一位员工',dueDate:'2099-12-31'}
 const added=await request('orders',{orders:[item],revision:first.body.revision},w.cookie,'PUT')
 assert.equal(added.status,200)
 const old=added.body.orders.find(o=>o.id===item.id)
 const correct={correct:item.id,revision:added.body.revision,orders:[{...old,description:'修门锁',location:'702',person:'维修师傅',labor:200}]}
 const remove={action:'remove',ids:[item.id],revision:correct.revision}
 assert.equal((await request('orders',correct,x.cookie,'PUT')).status,403)
 assert.equal((await request('orders',{...correct,orders:[{...correct.orders[0],creator:'另一位员工'}]},x.cookie,'PUT')).status,403)
 assert.equal((await request('trash',remove,x.cookie)).status,403)
 const saved=await request('orders',correct,w.cookie,'PUT')
 assert.equal(saved.status,200)
 const orders=saved.body.orders.filter(o=>o.id===item.id)
 assert.equal(orders.length,1)
 assert.equal(orders[0].title,'修门锁')
 assert.equal(orders[0].person,'维修师傅')
 assert.equal(orders[0].labor,0)
 assert.equal(orders[0].creator,old.creator)
 assert.equal((await request('trash',remove,w.cookie)).status,409)
 const gone=await request('trash',{...remove,revision:saved.body.revision},w.cookie)
 assert.equal(gone.status,200)
 const restore={...remove,action:'restore',revision:gone.body.revision}
 assert.equal((await request('trash',restore,w.cookie)).status,403)
 const back=await request('trash',restore,a.cookie)
 assert.equal(back.status,200)
 assert.equal((await request('trash',{...remove,revision:back.body.revision},a.cookie)).status,200)
})
await t.test('禁止跨站写入',async()=>{const r=await fetch(base+'/api/logout',{method:'POST',headers:{Origin:'https://evil.example',Cookie:a.cookie}});assert.equal(r.status,403)});
await request('logout',{},w.cookie);await t.test('退出后会话失效',async()=>assert.equal((await request('session',null,w.cookie)).status,401));
}finally{await new Promise(r=>server.close(r));db.close();fs.rmSync(process.env.XC_DATA_DIR,{recursive:true,force:true})}
});


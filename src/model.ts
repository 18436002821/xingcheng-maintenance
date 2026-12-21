export type Material = {name: string; qty: number; price: number};
export type Photo = {kind: string; src: string};
export type Order = {id:string; title:string; module:string; creator:string; date:string; dueDate:string; project:string; location:string; type:string; source:string; person:string; persons?:string[]; status:string; priority:string; description:string; solution:string; remark:string; materials:Material[]; labor:number; photos:Photo[]; events:string[]; completedAt?:string};
export const projects = ['昆泰','青云路','中宝'];
export const statuses = ['未开始','进行中','已完成','已结算','已报备'];
export const today = () => new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Shanghai'});
export const timestamp = () => new Date().toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false});
export const money = (n:number) => '¥'+n.toLocaleString('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:2});
export const done = (o:Order) => ['已完成','已结算'].includes(o.status);
export const overdue = (o:Order, day=today()) => ['未开始','进行中'].includes(o.status) && Boolean(o.dueDate) && o.dueDate.slice(0,10)<day;
export const materialTotal = (o:Order) => Math.round(o.materials.reduce((s,m)=>s+m.qty*m.price,0)*100)/100;
export const total = (o:Order) => Math.round((materialTotal(o)+o.labor)*100)/100;
export const categories:Record<string,string[]> = {维修:['水电管道','门窗五金','公共照明','电梯设备','消防安防','土建装饰','家电设备','其他'],保洁:['房间清洁','公共区域','退租保洁','垃圾清运','消杀清洁','其他']};
const number = (n:unknown, fallback=0) => typeof n==='number'&&Number.isFinite(n)&&n>=0?n:fallback;
export function normalize(value:unknown):Order {
 if(!value || typeof value!=='object') throw new Error('工单数据格式不正确');
 const o=value as Record<string,unknown>;
 for(const k of ['id','title','project','location','date']) if(typeof o[k]!=='string') throw new Error('工单缺少必要字段');
 const status=o.status==='待验收'?'已完成':['待派单','待接单'].includes(String(o.status))?'未开始':String(o.status);
 if(!statuses.includes(status)) throw new Error('无法识别工单状态');
 const str=(k:string,f='')=>typeof o[k]==='string'?o[k] as string:f;
 return {id:str('id'),title:str('title'),project:str('project'),location:str('location'),date:str('date'),module:str('module','维修'),creator:str('creator','历史记录'),dueDate:str('dueDate'),type:str('type','其他'),source:str('source','内部申报'),person:str('person'),...(Array.isArray(o.persons)?{persons:o.persons.filter((v):v is string=>typeof v==='string')}:{}),status,priority:str('priority','一般'),description:str('description',str('title')),solution:str('solution'),remark:str('remark'),labor:number(o.labor),materials:Array.isArray(o.materials)?o.materials.map(m=>({name:String(m.name||'材料'),qty:number(m.qty,1),price:number(m.price)})):[],photos:Array.isArray(o.photos)?o.photos.filter(p=>typeof p?.src==='string'&&/^data:image\/(jpeg|png|webp);base64,/.test(p.src)).map(p=>({kind:String(p.kind),src:p.src})):[],events:Array.isArray(o.events)?o.events.filter(e=>typeof e==='string'):[],completedAt:str('completedAt')};
}
export function sortOrders(list:Order[],sort:string):Order[] {
 return [...list].sort((a,b)=>{
 if(sort==='费用最高') return total(b)-total(a);
 if(sort==='最新创建') return b.date.localeCompare(a.date)||b.id.localeCompare(a.id);
 const urgent=(o:Order)=>(overdue(o)?8:0)+(!done(o)&&o.status!=='已报备'&&o.priority==='紧急'?4:0)+(o.status==='进行中'?2:o.status==='未开始'?1:0);
 return urgent(b)-urgent(a)||(a.dueDate||'9999').localeCompare(b.dueDate||'9999')||b.date.localeCompare(a.date);
 });
}
export function csv(list:Order[]) {
 const rows:unknown[][]=[['工单编号','模块','创建人','创建日期','项目','位置','类别','描述','预计完成','执行人','状态','优先级','解决方案','备注','材料费','人工费','总费用'],...list.map(o=>[o.id,o.module,o.creator,o.date,o.project,o.location,o.type,o.description,o.dueDate,o.person,o.status,o.priority,o.solution,o.remark,materialTotal(o),o.labor,total(o)])];
 return '\ufeff'+rows.map(r=>r.map(v=>'"'+String(v??'').replace(/^[\s]*[=+@-]/,"'$&").replace(/"/g,'""')+'"').join(',')).join('\r\n');
}
export function examples():Order[] {
 const day=today();const shift=(d:number)=>{const n=new Date(day+'T12:00:00+08:00');n.setDate(n.getDate()+d);return n.toLocaleDateString('sv-SE',{timeZone:'Asia/Shanghai'})};
 const tasks=[['厨房下水渗漏','昆泰','710 室','水电管道','维修','进行中','紧急',-1],['走廊灯具更换','青云路','3F 公共走廊','公共照明','维修','未开始','一般',0],['退租房间深度清洁','中宝','1208 室','退租保洁','保洁','未开始','一般',0],['卫生间水龙头更换','昆泰','802 室','水电管道','维修','已完成','一般',-2],['大堂日常清洁','青云路','1F 大堂','公共区域','保洁','进行中','一般',0],['门锁电池更换','中宝','903 室','门窗五金','维修','已结算','低',-3],['墙面渗水需等待干燥','昆泰','615 室','土建装饰','维修','已报备','一般',1],['房间空调不制冷','中宝','506 室','家电设备','维修','未开始','紧急',1]];
 return tasks.map((t,i)=>({id:'DEMO-'+String(i+1).padStart(3,'0'),title:String(t[0]),project:String(t[1]),location:String(t[2]),type:String(t[3]),module:String(t[4]),status:String(t[5]),priority:String(t[6]),date:shift(-3),dueDate:shift(Number(t[7])),creator:i%2?'许伟':'张之万',person:i%3===2?'李师傅':'张之万',source:'演示示例',description:String(t[0])+'，请到现场检查并记录处理结果。',solution:i===3?'已更换水龙头，测试无渗漏。':'',remark:i===6?'墙面未干，需再次安排。':'',materials:i===3?[{name:'水龙头',qty:1,price:65}]:[],labor:i===3?30:0,photos:[],events:['创建工单 · '+shift(-3)],completedAt:['已完成','已结算'].includes(String(t[5]))?shift(-1):undefined}));
}


import {useEffect,useState} from 'react'
import {api} from './api'
import {RefreshCw,Users} from 'lucide-react'
const labels={pending:'待审核',approved:'已通过',blocked:'已停用'}
type Status=keyof typeof labels
type Member={id:string;uid:string;name:string|null;role:string|null;status:Status}
export default function Staff({reload}:{reload:()=>Promise<void>}){
 const [list,setList]=useState<Member[]>([]),[tab,setTab]=useState<Status>('pending'),[query,setQuery]=useState(''),[busy,setBusy]=useState(true),[error,setError]=useState(''),[root,setRoot]=useState(false),[names,setNames]=useState<Record<string,string>>({}),[notice,setNotice]=useState('')
 function receive(data:{members:Member[];root:boolean}){setList(data.members);setRoot(data.root)}
 useEffect(()=>{let live=true;api('wecom/staff').then(d=>{if(live)receive(d)}).catch(e=>{if(live)setError(e.message)}).finally(()=>{if(live)setBusy(false)});return()=>{live=false}},[])
 async function run(m?:Member,action?:string,label?:string){
  let name=m?(m.name||names[m.id]?.trim()):''
  if(m&&action==='approve'&&!name){setError('请先核对企微账号并填写姓名');return}
  if(m&&action==='rename'){
   const next=window.prompt('修改「'+m.name+'」的工单显示姓名（企微账号 '+m.uid+'）',m.name||'')
   if(next===null||next.trim()===m.name)return
   name=next.trim()
   if(!name||name.length>40||name.includes('、')){alert('请输入 1 至 40 个字符的姓名，不能包含顿号');return}
  }
  if(m&&!confirm((action==='rename'?'确认将「'+m.name+'」改为': '确认'+label)+'「'+(name||m.uid)+'」（'+m.uid+'）？'+(action==='admin'?'管理员可审核员工、改派和结算工单。':'')))return
  setBusy(true);setError('');setNotice('')
  try{
   receive(await api('wecom/staff',m?{id:m.id,action,name,previous:m.name,status:m.status,role:m.role}:undefined))
   if(action==='rename')setQuery('')
   setNotice(m?label+'成功':'已刷新')
   await reload()
  }catch(e){setError((e as Error).message)}finally{setBusy(false)}
 }
 const items=list.filter(m=>m.status===tab&&[m.name,m.uid].join(' ').toLowerCase().includes(query.trim().toLowerCase()))
 return <section className="staff">
 <div className="page-title"><div><p className="eyebrow">XINGCHENGLI / TEAM</p><h1>员工管理</h1><p className="subtitle">核对企微通讯录后再通过申请。员工可查看全部工单和照片。</p></div><button className="secondary" disabled={busy} onClick={()=>run()}><RefreshCw size={16}/>刷新名单</button></div>
 <div className="staff-panel"><div className="staff-tabs">{(Object.keys(labels) as Status[]).map(s=><button key={s} aria-pressed={s===tab} onClick={()=>{setTab(s);setQuery('');setError('')}}>{labels[s]} {list.filter(m=>m.status===s).length}</button>)}</div>
 <input type="search" aria-label="搜索员工" placeholder="搜索姓名或企微账号" value={query} onChange={e=>setQuery(e.target.value)}/>
 {error&&<p role="alert" className="field-error">{error}</p>}<p role="status">{busy?'正在更新…':notice}</p>
 {!busy&&!error&&!items.length&&<div className="staff-empty"><Users size={32}/><p>{query?'未找到匹配的员工':tab==='pending'?'暂无申请，员工首次从企微工作台进入后会显示在这里。':'暂无'+labels[tab]+'员工'}</p></div>}
 {items.map(m=>{
 const btn=(action:string,label:string)=><button disabled={busy} onClick={()=>run(m,action,label)}>{label}</button>
 return <article key={m.id}><div><strong>{m.name||'待核实姓名'}</strong> {m.role==='admin'?'管理员':m.role?'普通员工':''}<p>企微账号 · {m.uid}</p></div>
 {!m.name&&<input aria-label={'姓名 '+m.uid} placeholder="填写员工姓名" maxLength={40} value={names[m.id]||''} onChange={e=>setNames({...names,[m.id]:e.target.value})}/>}
 <div>{m.name&&(root||m.role==='worker')&&btn('rename','修改姓名')}{tab!=='approved'&&btn('approve',tab==='blocked'?'重新启用':'通过审核')}{root&&tab==='approved'&&(m.role==='admin'?btn('worker','设为普通员工'):btn('admin','设为管理员'))}{tab!=='blocked'&&(root||m.role!=='admin')&&btn('block',tab==='pending'?'拒绝申请':'停用账号')}</div></article>})}
 </div></section>
}

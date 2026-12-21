import {useEffect,useRef,useState,type FormEvent} from 'react';
import App from './App';
import {api,type User} from './api';
import {type Order,normalize} from './model';
export default function SharedApp(){
const [user,setUser]=useState<User|null>(null),[people,setPeople]=useState<string[]>([]),[orders,setOrders]=useState<Order[]>([]),[loading,setLoading]=useState(true),[error,setError]=useState(''),[id,setId]=useState(''),[password,setPassword]=useState(''),[busy,setBusy]=useState(false);const notice=useRef("");const revision=useRef(0);const snapshot=useRef<Order[]>([]);
async function load(){const s=await api('session');const [p,o]=await Promise.all([api('users'),api('orders')]);setPeople(p.users.map((u:User)=>u.name));snapshot.current=o.orders.map(normalize);setOrders(snapshot.current);revision.current=o.revision;setUser(s.user)}
useEffect(()=>{load().catch(()=>{}).finally(()=>setLoading(false))},[]);
async function login(e:FormEvent){e.preventDefault();setBusy(true);setError('');try{await api('login',{id:id.trim(),password});await load();setPassword('')}catch(e){setError((e as Error).message)}finally{setBusy(false)}}
async function commit(next:Order[],correct?:string){notice.current='';const result=await api('orders',{correct,orders:correct?next.filter(o=>o.id===correct):next.filter(o=>JSON.stringify(o)!==JSON.stringify(snapshot.current.find(c=>c.id===o.id))),revision:revision.current},'PUT');notice.current=result.notice||'';revision.current=result.revision;const normalized=result.orders.map(normalize);snapshot.current=normalized;setOrders(normalized);return normalized}
async function refresh(){const o=await api('orders');revision.current=o.revision;const next=o.orders.map(normalize);snapshot.current=next;setOrders(next);return next}
if(loading)return <main className="login-page"><p>正在连接工单服务…</p></main>;
if(!user)return <main className="login-page"><form className="login-card" onSubmit={login}><img src="./brand-logo.png" alt="星橙里公寓"/><h1>登录物业服务工作台</h1><p>使用管理员分配的账号登录。工单和照片保存到公司服务器。</p><label>账号<input autoComplete="username" value={id} onChange={e=>setId(e.target.value)} required/></label><label>密码<input type="password" autoComplete="current-password" value={password} onChange={e=>setPassword(e.target.value)} required/></label>{error&&<p role="alert" className="field-error">{error}</p>}<button className="primary full" disabled={busy}>{busy?'正在登录…':'登录'}</button><small>员工可从企业微信工作台进入，首次登录需管理员审核。</small></form><a href="https://beian.miit.gov.cn/" target="_blank" rel="noopener noreferrer">沪ICP备2023028519号-2</a></main>;
return <App key={user.id} remote={{takeNotice:()=>{const n=notice.current;notice.current='';return n},move:async(ids,action)=>{const result=await api("trash",{ids,action,revision:revision.current});revision.current=result.revision;const next=result.orders.map(normalize);snapshot.current=next;setOrders(next);return next},reloadPeople:async()=>setPeople((await api("users")).users.map((u:User)=>u.name)),orders,account:user.name,people,admin:user.role==='admin',commit,refresh,logout:async()=>{await api('logout',{});setUser(null);setOrders([])}}}/>;
}


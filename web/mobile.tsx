import {useEffect,useRef,useState,useSyncExternalStore} from 'react'
import {ChevronLeft,ChevronRight,RefreshCw,Star,Gauge,ShieldCheck,Signal} from 'lucide-react'
import {getConnectInfo,getMe,completeOAuth} from '@/lib/api'
import {plain} from '@/lib/api/client'
import {oauthAuthorizationURL} from '@/lib/socialOAuth'
import {useI18n} from '@/lib/i18n'
import {useBackButton} from '@/components/BackButtonContext'
import {PayDialog} from '@/components/PayDialog'
import Segmented from '@/components/ui/Segmented'
import Artwork,{ConfirmArtwork} from '@/components/Artwork'
import {useConfirm} from '@/components/ui/confirm'
import {SubCard} from '@/pages/home/SubCard'

export const native=window.Akimov
let snap=native.snapshot(),current=JSON.parse(snap),listeners=new Set<()=>void>()
const subscribe=(fn:()=>void)=>{listeners.add(fn);return ()=>listeners.delete(fn)}
const emit=()=>listeners.forEach(f=>f())
export const useVpn=()=>useSyncExternalStore(subscribe,()=>current)
let details=false,returnProfile=false,oauthCallback=null,waiting='',requested=0
export const useDetails=()=>useSyncExternalStore(subscribe,()=>details)
export function openDetails(profile=false){details=true;returnProfile=profile;emit()}
export function applyPlan(id){
 if(current.active&&id&&current.active.split(':')[1]!==String(id))native.stop()
 if(id&&current.owner)localStorage.setItem('vpn.last.'+current.owner.split(':')[0],String(id))
 details=false;returnProfile=false;emit()
}
export function removed(uid,id){
 if(current.active===uid+':'+id)native.stop()
 if(details)applyPlan(null)
}
export function DetailsBack(){
 const back=()=>{details=false;if(returnProfile)waiting='profile';returnProfile=false;emit()}
 useBackButton(true,1,back)
 return <button className="mobile-back" onClick={back} aria-label="Back"><ChevronLeft/></button>
}
export function useMobile(status,page,setPage,setSub){
 useEffect(()=>{
  if(status==='auth'){details=false;returnProfile=false}
  if(status==='ready'&&page==='home'&&!details&&current.active)setSub(Number(current.active.split(':')[1]))
  function tick(){
   if(document.hidden)return
   const raw=native.snapshot()
   if(raw!==snap){snap=raw;current=JSON.parse(raw);emit()}
   const d=native.takeLink()
   if(d.startsWith('akimovvpn://oauth/'))oauthCallback?.(new URL(d).searchParams)
   else if(d)waiting=d
   if(!waiting||status!=='ready')return
   const target=waiting;waiting=''
   if(target==='profile'||target==='home'){details=false;emit();setPage(target);return}
   getMe().then(me=>{
    const item=me.subscriptions.find(s=>String(s.id)===target)
    if(!item||current.active&&current.active!==me.id+':'+item.id)return
    localStorage.setItem('vpn.last.'+me.id,String(item.id));applyPlan(item.id);setSub(item.id);setPage('home')
   }).catch(()=>{})
  }
  tick()
  const t=setInterval(tick,420)
  document.addEventListener('visibilitychange',tick)
  return ()=>{clearInterval(t);document.removeEventListener('visibilitychange',tick)}
 },[status,page])
}

export function mobileOAuth(provider,login,done){
 let cancelled=false,timer,receiver
 const cancel=()=>{cancelled=true;clearTimeout(timer);if(oauthCallback===receiver)oauthCallback=null}
 const finish=result=>{if(!cancelled){cancel();done(result)}}
 if(!login){native.open(location.origin+'/profile/logins');queueMicrotask(()=>finish({error:null}));return cancel}
 plain.post('/auth/oauth/request',{provider,client:'app'}).then(({data})=>{
   if(cancelled)return
   const url=oauthAuthorizationURL(provider,data,location.origin)
   if(!url)throw Error()
   timer=setTimeout(()=>finish({error:'expired'}),data.expires_in*1000)
   receiver=params=>{
     if(params.get('state')!==data.state||params.get('provider')!==provider)return
     oauthCallback=null
     const code=params.get('code')
     if(!code||params.has('error')){finish({error:'failed'});return}
     completeOAuth(provider,data.token,data.state,code).then(tokens=>finish({tokens}),()=>finish({error:'failed'}))
   }
   oauthCallback=receiver;native.open(url)
 }).catch(()=>finish({error:'failed'}))
 return cancel
}

export const preferences=()=>JSON.parse(localStorage.getItem('vpn.options')||'{"mode":"all","apps":[],"rules":[],"dns":""}')
const flag=/[\u{1F1E6}-\u{1F1FF}]{2}/u
function Location({node}){
 const {lang}=useI18n()
 const mark=node.name.match(flag)?.[0]
 const [name,...rest]=node.name.replace(flag,'').trim().split(/\s*[|·—]\s*/)
 return <><span className="vpn-flag">{mark||<Artwork name="server" size={34}/>}</span>
  <span className="ui-item-body"><b>{name||'VPN'}</b>{rest.length>0&&<small>{rest.join(' · ')}</small>}</span>
  {node.ms!==0&&<small className="vpn-ms"><Signal size={16}/>{node.ms<0?'—':node.ms+(lang==='ru'?' мс':' ms')}</small>}</>
}
export function MobileHome({data,subs,sub,at,pick,onNavigate,problem,removeSub,deleting,metrics,children}){
 const {t,lang}=useI18n(),tr=(ru,en)=>lang==='ru'?ru:en
 const confirm=useConfirm(),v=useVpn(),id=data.id+':'+sub.id
 const [drawer,show]=useState(false),[favorites,filter]=useState(0),[plus,buy]=useState(false)
 const [error,setError]=useState(''),[access,setAccess]=useState(false)
 const [height,move]=useState(null),drag=useRef(null)
 const [dismissed,dismiss]=useState(false)
 const [,redraw]=useState(0)
 const connected=v.state==='on',busy=['starting','stopping'].includes(v.state)
 const active=sub.status==='active'&&sub.has_link
 const nodes=v.owner===id?v.nodes:[]
 const chosen=nodes.find(n=>n.key===(v.active===id?v.selected:localStorage.getItem('node.'+id)))||nodes[0]
 const starred=new Set(JSON.parse(localStorage.getItem('fav.'+id)||'[]'))
 const load=async()=>{
   if(!active)return
   setError('');setAccess(true)
   const number=++requested
   try{
    const info=await getConnectInfo(sub.id)
    if(number!==requested)return
    if(!info.link?.startsWith('https://'))throw Error()
    native.refresh(id,info.link)
   }catch{if(number===requested)setError(tr('Не удалось получить подписку','Could not load subscription'))}
   finally{if(number===requested)setAccess(false)}
 }
 useEffect(()=>{
   setAccess(false);setError('');buy(false)
   if(active&&v.owner!==id&&v.loading!==id)load()
   if(!active&&v.active===id)native.stop()
   return ()=>{requested++}
 },[id,active])
 useEffect(()=>{
   if(v.active&&!subs.some(s=>data.id+':'+s.id===v.active&&s.status==='active'))native.stop()
 },[subs,v.active])
 useBackButton(drawer,4,()=>show(false))
 const select=(node)=>{
   localStorage.setItem('node.'+id,node.key);redraw(n=>n+1);show(false)
   if(connected)native.start(id,node.key,JSON.stringify(preferences()),lang)
 }
 const step=async dir=>{
   if(busy)return
   const index=((plus?subs.length:at)+dir+subs.length+1)%(subs.length+1)
   if(index===subs.length){buy(true);return}
   const item=subs[index]
   if(connected&&v.active!==data.id+':'+item.id){
    if(!await confirm({title:tr('Сменить подписку?','Switch subscription?'),body:tr('Текущее VPN-подключение будет отключено.','Your current VPN will disconnect.'),confirmLabel:tr('Сменить','Switch'),cancelLabel:t('delete_no')}))return
    native.stop()
   }
   localStorage.setItem('vpn.last.'+data.id,String(item.id));buy(false);pick(item.id)
 }
 const power=async()=>{
   if(busy)return
   native.clearError()
   if(connected){native.stop();localStorage.setItem('up','1');return}
   if(plus){onNavigate('buy');return}
   if(!active){openDetails();return}
   if(!chosen){show(true);return}
   if(!localStorage.getItem('down')&&!await confirm({
     title:tr('Запрос на подключение','Connection request'),
     body:tr('Разрешить приложению «акимов vpn» создать VPN-подключение?','Allow акимов vpn to set up a VPN connection?'),
     artwork:<span className="vpn-consent"><ConfirmArtwork name="lock" badge={<ShieldCheck/>}/></span>,
     confirmLabel:tr('Разрешить','Allow'),cancelLabel:t('delete_no')}))return
   localStorage.setItem("vpn.last."+data.id,String(sub.id))
   native.start(id,chosen.key,JSON.stringify(preferences()),lang)
 }
 useEffect(()=>{if(connected)localStorage.setItem('down','1')},[connected])
 const start=e=>{if(e.isPrimary&&!busy&&e.currentTarget.contains(e.target)&&!e.target.closest('.vpn-server,.v-metrics button'))drag.current={x:e.clientX,y:e.clientY}}
 const progress=e=>{
   const p=drag.current;if(!p)return
   const x=e.clientX-p.x,y=e.clientY-p.y
   if(Math.max(Math.abs(x),Math.abs(y))<10)return
   p.axis??=Math.abs(x)>Math.abs(y)?'x':'y'
   e.currentTarget.setPointerCapture(e.pointerId)
   if(p.axis==='y')move(Math.min(1,Math.max(0,+connected+y/(innerHeight*.46))))
 }
 const end=e=>{
   const p=drag.current;drag.current=null;move(null)
   if(!p||e.type==='pointercancel')return
   const x=e.clientX-p.x,y=e.clientY-p.y
   if(p.axis==='x'&&Math.abs(x)>50)step(x<0?1:-1)
   if(p.axis==='y'&&y*(connected?-1:1)>58)power()
 }
 const loading=access||v.loading===id
 const failed=error||problem||(v.failed===id?tr('Ошибка обновления подписки','Subscription update failed'):'')
 const issue=v.error?({apps:tr('Выберите приложения','Select apps'),permission:tr('Нет разрешения VPN','VPN permission required'),save:tr('Ошибка сохранения','Save failed')})[v.error]||tr('Xray не запустился. Проверьте конфигурацию.','Could not start Xray. Check your configuration.'):''
 const hint=busy?tr('Подключение…','Connecting…'):connected?(!localStorage.getItem('up')&&tr('Смахните вверх, чтобы отключиться','Swipe up to disconnect')):(!localStorage.getItem('down')&&tr('Смахните вниз, чтобы подключиться','Swipe down to connect'))
 const fill=height??(busy?.75:+connected)
 const open=e=>{if(!e.target.closest('button'))openDetails()}
 return <div className={'vpn-home '+(connected?'online ':'')+(height!=null?'moving':'')} style={{'--progress':fill}}
   onPointerDown={start} onPointerMove={progress} onPointerUp={end} onPointerCancel={end}>
   <div className="vpn-fill"><div className="vpn-wave">{Array.from({length:96},(_,i)=><i key={i} style={{height:6+Math.sin(i*.15)**2*6+18*Math.exp(-((i-46)**2)/5)+7*Math.exp(-((i-80)**2)/10)}}/>)}</div></div>
   <div className="vpn-top">
    {plus?<button className="vpn-purchase" onClick={()=>onNavigate('buy')}><Artwork name="pass" size={90}/>{t('buy_sub')}</button>:
     <div className="vpn-summary" onClick={open}><SubCard sub={sub} deleting={deleting===sub.id} onDelete={()=>removeSub(sub)}/></div>}
    <button className="vpn-prev" onClick={()=>step(-1)} aria-label={t('home_prev_sub')}><ChevronLeft/></button>
    <button className="vpn-next" onClick={()=>step(1)} aria-label={t('home_next_sub')}><ChevronRight/></button>
   </div>
   <button className="vpn-hint" aria-label={connected?'Disconnect':'Connect'} disabled={busy} onClick={power}>{plus&&!connected?'':hint}</button>
   {!plus&&<div className="vpn-usage" inert={fill>.2?'':undefined} aria-hidden={fill>.2}>{metrics}</div>}
   {issue||failed?<button className="vpn-warning" onClick={()=>{native.clearError();if(failed)load()}}>{issue||failed}</button>:null}
   {v.update==='available'&&!dismissed&&<div className="vpn-update"><button onClick={()=>native.download()}>{tr('Доступно обновление','Update available')}</button><button onClick={()=>dismiss(true)}>{tr('Позже','Later')}</button></div>}
   <button className="vpn-server" onClick={()=>active?show(true):openDetails()}>
     {chosen?<Location node={chosen}/>:<><Artwork name="server" size={40}/><b>{loading?tr('Загрузка…','Loading…'):active?t('retry'):tr('Подписки','Subscriptions')}</b></>}
     <ChevronRight size={19}/>
   </button>
   {drawer&&<PayDialog label={tr('Серверы','Servers')} onClose={()=>show(false)}>
    <div className="vpn-picker" onPointerDown={e=>e.stopPropagation()}>
     <div className="vpn-caption"><Artwork name="server"/><h2>{tr('Серверы','Servers')}</h2>
      <button disabled={loading||v.pinging||!nodes.length} onClick={()=>native.ping()}><Gauge size={19}/>{v.pinging?'…':tr('Пинг','Ping')}</button>
      <button disabled={loading||v.pinging} onClick={load} aria-label={tr('Обновить подписку','Refresh subscription')}><RefreshCw size={18} className={loading?'vpn-spin':''}/></button></div>
     <Segmented value={favorites} onChange={filter} options={[{id:0,label:tr('Все','All')},{id:1,label:tr('Избранное','Favorites')}]}/>
     {failed&&<p role="alert">{failed}</p>}
     {nodes.filter(n=>!favorites||starred.has(n.key)).map(n=><div key={n.key} className={'vpn-location '+(n===chosen?'picked':'')}>
      <button onClick={()=>select(n)}><Location node={n}/></button>
      <button aria-label={tr('В избранное','Favorite')} aria-pressed={starred.has(n.key)} onClick={()=>{
       if(starred.has(n.key))starred.delete(n.key);else starred.add(n.key)
       localStorage.setItem('fav.'+id,JSON.stringify([...starred]));redraw(k=>k+1)
      }}><Star size={20} fill={starred.has(n.key)?'currentColor':'none'}/></button>
     </div>)}
     {!!favorites&&!nodes.some(n=>starred.has(n.key))&&<p>{tr('Нажмите звезду рядом с сервером','Tap a star next to a server')}</p>}
    </div>
   </PayDialog>}
   {children}
 </div>
}

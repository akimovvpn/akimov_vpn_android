import {useEffect,useRef,useState,useSyncExternalStore} from 'react'
import {ChevronLeft,ChevronRight,RefreshCw,Star,Gauge,ShieldCheck,Signal,Search,Check} from 'lucide-react'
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
  let last=''
  const icons=()=>{
   const light=document.documentElement.dataset.theme==='light'
   const shade=document.querySelector('.ui-scrim')
   const top=!shade&&(light||!!document.querySelector('.vpn-home,.v-stage,.access-scene'))
   const bottom=shade?light&&shade.classList.contains('sheet'):light||!!document.querySelector('.vpn-home.online,.vpn-home.shopping')
   const key=String(top)+bottom
   if(key!==last){last=key;native.barIcons(top,bottom)}
  }
  const observer=new MutationObserver(icons)
  observer.observe(document.documentElement,{subtree:true,childList:true,attributeFilter:['class','data-theme']})
  icons()
  return ()=>observer.disconnect()
 },[])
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
export function SearchField({value,onChange,placeholder}){
 return <label className="vpn-search"><Search size={18}/><input type="search" aria-label={placeholder} placeholder={placeholder}
  value={value} onChange={e=>onChange(e.target.value)} autoCapitalize="none" spellCheck={false}/></label>
}
function Location({node,selected=false}){
 const {lang}=useI18n()
 const mark=node.name.match(flag)?.[0]
 const [name,...rest]=node.name.replace(flag,'').trim().split(/\s*[|·—]\s*/)
 return <><span className="vpn-flag">{mark||<Artwork name="server" size={34}/>}</span>
  <span className="ui-item-body"><b>{name||'VPN'}{selected&&<Check size={16}/>}</b>{rest.length>0&&<small>{rest.join(' · ')}</small>}</span>
  {node.ms!==0&&<small className="vpn-ms"><Signal size={16}/>{node.ms<0?'—':node.ms+(lang==='ru'?' мс':' ms')}</small>}</>
}
export function MobileHome({data,subs,sub,at,pick,onNavigate,problem,removeSub,deleting,metrics,children}){
 const {t,lang}=useI18n(),tr=(ru,en)=>lang==='ru'?ru:en
 const confirm=useConfirm(),v=useVpn(),id=data.id+':'+sub.id
 const [drawer,show]=useState(false),[group,filter]=useState('all'),[plus,buy]=useState(false)
 const [error,setError]=useState(''),[access,setAccess]=useState(false)
 const [search,searchNodes]=useState('')
 const drag=useRef(null)
 const closePicker=()=>{show(false);searchNodes('')}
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
 useBackButton(drawer,4,closePicker)
 const select=(node)=>{
   localStorage.setItem('node.'+id,node.key);redraw(n=>n+1);closePicker()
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
 // Hold the released position until the next native snapshot, including permission denial.
 const transition=state=>{snap='';current={...current,state};emit()}
 const power=async()=>{
   if(busy)return
   native.clearError()
   if(connected){transition('stopping');native.stop();return}
   if(plus){onNavigate('buy');return}
   if(!active){openDetails();return}
   if(!chosen){show(true);return}
   if(!localStorage.getItem('down')&&!await confirm({
     title:tr('Запрос на подключение','Connection request'),
     body:tr('Разрешить приложению «акимов vpn» создать VPN-подключение?','Allow акимов vpn to set up a VPN connection?'),
     artwork:<span className="vpn-consent"><ConfirmArtwork name="lock" badge={<ShieldCheck/>}/></span>,
     confirmLabel:tr('Разрешить','Allow'),cancelLabel:t('delete_no')}))return
   localStorage.setItem("vpn.last."+data.id,String(sub.id))
   transition('starting')
   native.start(id,chosen.key,JSON.stringify(preferences()),lang)
 }
 useEffect(()=>{if(connected)localStorage.setItem('down','1')},[connected])
 const start=e=>{
   if(!e.isPrimary||e.button!==0||busy||drawer||!e.currentTarget.contains(e.target)||
      e.target.closest('.vpn-server,.v-metrics button,.vpn-warning,.vpn-update'))return
   const home=e.currentTarget
   drag.current={id:e.pointerId,x:e.clientX,y:e.clientY,time:e.timeStamp,connected,
     canStep:!!e.target.closest('.vpn-top'),travel:Math.max(1,home.clientHeight-home.querySelector('.vpn-top').offsetHeight)}
 }
 const progress=e=>{
   const p=drag.current
   if(!p||e.pointerId!==p.id)return
   const x=e.clientX-p.x,y=e.clientY-p.y,home=e.currentTarget
   if(!p.axis){
     if(Math.max(Math.abs(x),Math.abs(y))<9)return
     p.axis=Math.abs(x)>Math.abs(y)?'x':'y'
     home.setPointerCapture(p.id)
     home.classList.add('moving')
   }
   if(p.axis==='y'&&(!plus||connected))home.style.setProperty('--pull',String(Math.min(1,Math.max(0,+p.connected+y/p.travel))))
   else if(p.canStep)home.style.setProperty('--slide',x*.4+'px')
 }
 const end=e=>{
   const p=drag.current
   if(!p||e.pointerId!==p.id||e.type==='lostpointercapture'&&e.target!==e.currentTarget)return
   drag.current=null
   const home=e.currentTarget
   home.classList.remove('moving')
   home.style.removeProperty('--pull')
   home.style.removeProperty('--slide')
   if(e.type!=='pointerup'||busy||connected!==p.connected)return
   const x=e.clientX-p.x,y=e.clientY-p.y,d=y*(connected?-1:1)
   if(p.axis==='x'&&p.canStep&&Math.abs(x)>Math.max(45,Math.abs(y)*1.25))step(x<0?1:-1)
   const flick=d>42&&d/(e.timeStamp-p.time)>.6
   if(p.axis==='y'&&(!plus||connected)&&d>Math.abs(x)*1.15&&(flick||d>Math.min(96,p.travel*.26)))power()
 }
 const failed=error||problem||(v.failed===id?tr('Ошибка обновления подписки','Subscription update failed'):'')
 const loading=access||v.loading===id||(active&&v.owner!==id&&!failed)
 const issue=v.error?({apps:tr('Выберите приложения','Select apps'),permission:tr('Нет разрешения VPN','VPN permission required'),save:tr('Ошибка сохранения','Save failed')})[v.error]||tr('Xray не запустился. Проверьте конфигурацию.','Could not start Xray. Check your configuration.'):''
 const expanded=connected||v.state==='starting'
 const hint=busy?(expanded?tr('Подключение…','Connecting…'):tr('Отключение…','Disconnecting…')):
   connected?tr('Смахните вверх, чтобы отключиться','Swipe up to disconnect'):tr('Смахните вниз, чтобы подключиться','Swipe down to connect')
 const open=e=>{if(!e.target.closest('button'))openDetails()}
 const query=search.trim().toLowerCase()
 const visible=drawer?nodes.filter(n=>{
   if(!n.name.toLowerCase().includes(query))return false
   const bridge=/bridge|мост/i.test(n.name),lte=/lte/i.test(n.name)
   return group==='all'||group==='basic'&&!bridge&&!lte||group==='bridges'&&bridge||
     group==='lte'&&lte||group==='favorites'&&starred.has(n.key)
 }):[]
 return <div className={'vpn-home'+(expanded?' online':plus?' shopping':'')}
   onPointerDown={start} onPointerMove={progress} onPointerUp={end} onPointerCancel={end} onLostPointerCapture={end}>
   <div className="vpn-fill"><div className="vpn-wave">{Array.from({length:96},(_,i)=><i key={i} style={{height:6+Math.sin(i*.15)**2*6+18*Math.exp(-((i-46)**2)/5)+7*Math.exp(-((i-80)**2)/10)}}/>)}</div></div>
   <div className="vpn-top">
    {plus?<button className="vpn-purchase" onClick={()=>onNavigate('buy')}><Artwork name="pass" size={90}/>{t('buy_sub')}</button>:
     <div key={id} className="vpn-summary" onClick={open}><SubCard sub={sub} deleting={deleting===sub.id} onDelete={()=>removeSub(sub)}/></div>}
    <button className="vpn-prev" onClick={()=>step(-1)} aria-label={t('home_prev_sub')}><ChevronLeft/></button>
    <button className="vpn-next" onClick={()=>step(1)} aria-label={t('home_next_sub')}><ChevronRight/></button>
   </div>
   <button className="vpn-hint" aria-label={hint} disabled={busy||plus&&!connected||!connected&&loading} onClick={power}>{plus&&!connected?'':hint}</button>
   {!plus&&<div className="vpn-usage" inert={expanded?'':undefined} aria-hidden={expanded}>{metrics}</div>}
   {issue||failed?<button className="vpn-warning" onClick={()=>{native.clearError();if(failed)load()}}>{issue||failed}</button>:null}
   {v.update==='available'&&!dismissed&&<div className="vpn-update"><button onClick={()=>native.download()}>{tr('Доступно обновление','Update available')}</button><button onClick={()=>dismiss(true)}>{tr('Позже','Later')}</button></div>}
   {(!plus||connected)&&<button className="vpn-server" disabled={busy||!chosen&&loading} onClick={()=>!active?openDetails():!chosen?load():show(true)}>
     {chosen?<Location node={chosen}/>:<><Artwork name="server" size={40}/><b>{loading?tr('Загрузка…','Loading…'):active?t('retry'):tr('Подписки','Subscriptions')}</b></>}
     <ChevronRight size={19}/>
   </button>}
   {drawer&&<PayDialog label={tr('Серверы','Servers')} onClose={closePicker}>
    <div className="vpn-picker" onPointerDown={e=>e.stopPropagation()}>
     <div className="vpn-caption"><Artwork name="server"/><h2>{tr('Серверы','Servers')}</h2>
      <button disabled={loading||v.pinging||!nodes.length} onClick={()=>native.ping()}><Gauge size={19}/>{v.pinging?'…':tr('Пинг','Ping')}</button>
      <button disabled={loading||v.pinging} onClick={load} aria-label={tr('Обновить подписку','Refresh subscription')}><RefreshCw size={18} className={loading?'vpn-spin':''}/></button></div>
     <SearchField value={search} onChange={searchNodes} placeholder={tr('Страна или город','Country or city')}/>
     <Segmented value={group} onChange={filter} label={tr('Группа серверов','Server group')} options={[
       {id:'all',label:tr('Все','All')},{id:'basic',label:tr('База','Basic')},
       {id:'bridges',label:tr('Мосты','Bridges')},{id:'lte',label:'LTE'},
       {id:'favorites',label:<Star size={17} fill={group==='favorites'?'currentColor':'none'}/>,title:tr('Избранное','Favourites')}
     ]}/>
     {failed&&<p role="alert">{failed}</p>}
     <div className="vpn-locations">{visible.map(n=><div key={n.key} className={'vpn-location '+(n===chosen?'picked':'')}>
      <button onClick={()=>select(n)}><Location node={n} selected={n===chosen}/></button>
      <button aria-label={tr('В избранное','Favorite')} aria-pressed={starred.has(n.key)} onClick={()=>{
       if(starred.has(n.key))starred.delete(n.key);else starred.add(n.key)
       localStorage.setItem('fav.'+id,JSON.stringify([...starred]));redraw(k=>k+1)
      }}><Star size={20} fill={starred.has(n.key)?'currentColor':'none'}/></button>
     </div>)}
     {!visible.length&&!failed&&<p>{loading?t('st_loading'):group==='favorites'&&!query?tr('Нажмите звезду рядом с сервером','Tap a star next to a server'):tr('Серверы не найдены','No servers found')}</p>}
     </div>
    </div>
   </PayDialog>}
   {children}
 </div>
}

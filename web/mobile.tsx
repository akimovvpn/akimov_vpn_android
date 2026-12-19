import {useEffect,useLayoutEffect,useRef,useState,useSyncExternalStore} from 'react'
import {ChevronLeft,ChevronRight,RefreshCw,Star,Gauge,ShieldCheck,Bell,User,Search,Download,Clock3,ArrowRight} from 'lucide-react'
import {getConnectInfo,getMe,completeOAuth} from '@/lib/api'
import {plain} from '@/lib/api/client'
import {oauthAuthorizationURL} from '@/lib/socialOAuth'
import {useI18n} from '@/lib/i18n'
import {useBackButton} from '@/components/BackButtonContext'
import {PayDialog,dismissSheet} from '@/components/PayDialog'
import Segmented from '@/components/ui/Segmented'
import Artwork,{ConfirmArtwork} from '@/components/Artwork'
import {useConfirm} from '@/components/ui/confirm'
import {SubCard} from '@/pages/home/SubCard'
import Swiper from '@/components/ui/Swiper'
import {BrandLockup} from '@/components/LogoTile'
import {NotificationPanel,useServerNotifications} from '@/app/notifications'

export const native=window.Akimov
let snap=native.snapshot(),current=JSON.parse(snap),listeners=new Set<()=>void>()
const subscribe=(fn:()=>void)=>{listeners.add(fn);return ()=>listeners.delete(fn)}
const emit=()=>listeners.forEach(f=>f())
export const useVpn=()=>useSyncExternalStore(subscribe,()=>current)
let details=false,oauthCallback=null,waiting='',requested=0
export const useDetails=()=>useSyncExternalStore(subscribe,()=>details)
function openDetails(){details=true;emit()}
export function applyPlan(id){
 if(current.active&&id&&current.active.split(':')[1]!==String(id))native.stop()
 if(id&&current.owner)localStorage.setItem('vpn.last.'+current.owner.split(':')[0],String(id))
 details=false;emit()
}
export function removed(uid,id){
 if(current.active===uid+':'+id)native.stop()
 if(details)applyPlan(null)
}
// Remember Later across screen changes, but offer a different release immediately.
let postponed=''
export function downloadUpdate(version){
 postponed=version
 native.download()
}
function UpdateNotice(){
 const {lang}=useI18n(),ru=lang==='ru'
 const {version,updateVersion:latest}=useVpn()
 const [open,setOpen]=useState(false)
 const close=()=>{postponed=latest;setOpen(false)}
 useBackButton(open,7,close)
 useEffect(()=>{
   if(!latest||latest===postponed){setOpen(false);return}
   // Never cover a checkout, consent prompt, or another sheet.
   const ready=()=>!document.querySelector('.ui-scrim,[role="dialog"]')
   if(ready()){setOpen(true);return}
   const watch=new MutationObserver(()=>{
     if(ready()){watch.disconnect();setOpen(true)}
   })
   watch.observe(document.body,{subtree:true,childList:true})
   return ()=>watch.disconnect()
 },[latest])
 if(!open||!latest)return null
 const title=ru?'Вышла новая версия':'New version available'
 return <PayDialog label={title} onClose={close}>
   <section className="vpn-release">
     <Artwork name="refresh" size={76}/>
     <h2>{title}</h2>
     <div className="vpn-release-versions" dir="ltr">
       <span>{version}</span><ArrowRight size={18}/><strong>{latest}</strong>
     </div>
     <p>{ru?'Скачайте APK и подтвердите установку в Android.':'Download the APK and confirm installation in Android.'}</p>
     <div className="vpn-release-actions">
       <button className="ui-btn lg" onClick={e=>dismissSheet(e.currentTarget,close)}><Clock3 size={18}/>{ru?'Позже':'Later'}</button>
       <button className="ui-btn primary lg" onClick={()=>{downloadUpdate(latest);setOpen(false)}}><Download size={19}/>{ru?'Обновить':'Update'}</button>
     </div>
   </section>
 </PayDialog>
}

export function AppHeader({page,onNavigate,back}){
 const {t}=useI18n(),detailsOpen=useDetails()
 const bell=useRef(null)
 const [notifications,toggle]=useState(false)
 const {unread,isLoading}=useServerNotifications()
 const closeDetails=()=>{details=false;emit()}
 const goBack=page==='home'?(detailsOpen?closeDetails:null):back
 useBackButton(page==='home'&&detailsOpen,1,closeDetails)
 useBackButton(notifications,6,()=>toggle(false))
 const inbox=<button className="ak-tbtn" ref={bell} aria-expanded={notifications} aria-label={t('notif_panel_title')}
  onClick={()=>toggle(open=>!open)}>
  {notifications&&isLoading?<span className="ui-spin"/>:<Bell/>}
  {unread>0&&<span className="ui-iconbtn-dot"/>}
 </button>
 return <>
  <header className="ak-bar" data-inner={!!goBack}>
   {goBack?<button data-back className="ak-tbtn" aria-label={t('nav_back')} onClick={goBack}><ChevronLeft/></button>:inbox}
   <button className="ak-brand" onClick={()=>{applyPlan(null);onNavigate('home')}} aria-label={t('nav_home')}><BrandLockup size={32}/></button>
   {goBack?inbox:<button className="ak-tbtn" data-account onClick={()=>onNavigate('profile')} aria-label={t('profile_title')}><User/></button>}
  </header>
  {page==='home'&&!notifications&&<UpdateNotice/>}
  {notifications&&<NotificationPanel onClose={()=>toggle(false)} buttonRef={bell}/>}
 </>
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
  if(status==='auth'){details=false}
  if(status==='ready'&&page==='home'&&!details&&current.active)setSub(Number(current.active.split(':')[1]))
  function tick(){
   if(document.hidden)return
   const raw=snap?native.poll():native.snapshot()
   if(raw&&raw!==snap){snap=raw;current=JSON.parse(raw);emit()}
   const d=raw?native.takeLink():''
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
export const pingMode=()=>localStorage.getItem('vpn.ping')==='bars'?'bars':'numbers'
function Ping({ms,bars}){
 const {lang}=useI18n()
 if(!ms)return null
 const text=ms<0?'—':ms+(lang==='ru'?' мс':' ms')
 if(!bars)return <small className="vpn-ms">{text}</small>
 const level=ms<0?0:ms<=80?4:ms<=150?3:ms<=300?2:1
 return <small className="vpn-ms vpn-bars" role="img" aria-label={text}>
  {[1,2,3,4].map(n=><i key={n} style={{opacity:n<=level?1:.22}}/>)}
 </small>
}
// Only relabel the aggregate WiFi/LTE profile. Keep names and keys intact for routing.
const isAuto=(name:string)=>/^auto\s+wi[\s‑-]?fi\s*\/\s*lte(?:\s*[⭐★🌟]\uFE0F?)?$/iu.test(name.replace(flag,'').trim())
const displayName=node=>isAuto(node.name)?'Авто':node.name.replace(flag,'').trim()
function Location({node}){
 const mark=node.name.match(flag)?.[0]
 const [name,...rest]=displayName(node).split(/\s*[|·—]\s*/)
 return <><span className="vpn-flag">{isAuto(node.name)?<Artwork name="bolt" size={38}/>:mark||<Artwork name="server" size={34}/>}</span>
  <span className="ui-item-body"><b>{name||'VPN'}</b>{rest.length>0&&<small>{rest.join(' · ')}</small>}</span></>
}
const wave=Array.from({length:96},(_,i)=><i key={i} style={{height:6+Math.sin(i*.15)**2*6+18*Math.exp(-((i-46)**2)/5)+7*Math.exp(-((i-80)**2)/10)}}/>)
export function MobileHome({data,subs,sub,at,pick,onNavigate,problem,removeSub,deleting,onSummary}){
 const {t,lang}=useI18n(),tr=(ru,en)=>lang==='ru'?ru:en
 const confirm=useConfirm(),v=useVpn(),id=data.id+':'+sub.id
 const [drawer,show]=useState(false),[group,filter]=useState('all'),[plus,buy]=useState(false)
 const [error,setError]=useState(''),[access,setAccess]=useState(false)
 const [search,searchNodes]=useState('')
 const drag=useRef(null),homeRef=useRef(null)
 // Match the gradient edge to the actual cover after the message takes its space.
 useLayoutEffect(()=>{
   const home=homeRef.current,cover=home.querySelector('.vpn-top'),bottom=home.querySelector('.vpn-bottom')
   const fit=()=>{
     home.style.setProperty('--cover',cover.getBoundingClientRect().height+'px')
     bottom.classList.toggle('scrollable',bottom.scrollHeight>bottom.clientHeight+1)
   }
   const observer=new ResizeObserver(fit)
   observer.observe(cover);observer.observe(bottom);observer.observe(bottom.firstElementChild)
   fit()
   return ()=>observer.disconnect()
 },[])
 // Native scroll drives the visuals. Only change focusability after a selection.
 useLayoutEffect(()=>{
   homeRef.current.querySelector('.vpn-bottom').inert=plus
 },[plus])
 const [reset,realign]=useState(0)
 const bars=pingMode()==='bars'
 const announcement=v.owner===id?v.announcement:''
 const closePicker=()=>{show(false);searchNodes('')}
 const [,redraw]=useState(0)
 const connected=v.state==='on',busy=['starting','stopping'].includes(v.state)
 const active=sub.status==='active'&&sub.has_link
 const nodes=v.owner===id?v.nodes:[]
 const selection=v.active===id?v.selected:localStorage.getItem('node.'+id)
 const chosen=nodes.find(n=>n.key===selection)||nodes[0]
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
   if(connected&&node.key!==v.selected)native.start(id,node.key,JSON.stringify(preferences()),lang)
 }
 const choosePlan=async index=>{
   if(busy){realign(n=>n+1);return}
   if(index===subs.length){buy(true);return}
   const item=subs[index]
   if(connected&&v.active!==data.id+':'+item.id){
    if(!await confirm({title:tr('Сменить подписку?','Switch subscription?'),body:tr('Текущее VPN-подключение будет отключено.','Your current VPN will disconnect.'),confirmLabel:tr('Сменить','Switch'),cancelLabel:t('delete_no')})){realign(n=>n+1);return}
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
      e.target.closest('.vpn-server,.vpn-tools,.vpn-warning,.vpn-bottom.scrollable'))return
   const home=e.currentTarget
   drag.current={fill:home.querySelector('.vpn-fill'),id:e.pointerId,x:e.clientX,y:e.clientY,time:e.timeStamp,connected,
     travel:Math.max(1,home.clientHeight-home.querySelector('.vpn-top').offsetHeight)}
 }
 const progress=e=>{
   const p=drag.current
   if(!p||e.pointerId!==p.id)return
   const x=e.clientX-p.x,y=e.clientY-p.y,home=e.currentTarget
   if(!p.axis){
     if(Math.max(Math.abs(x),Math.abs(y))<9)return
     if(Math.abs(x)>Math.abs(y)){drag.current=null;return}
     p.axis='y'
     home.setPointerCapture(p.id)
     home.classList.add('moving')
   }
   if(p.axis==='y'&&(!plus||connected))p.fill.style.setProperty('--pull',String(Math.min(1,Math.max(0,+p.connected+y/p.travel))))
 }
 const end=e=>{
   const p=drag.current
   if(!p||e.pointerId!==p.id||e.type==='lostpointercapture'&&e.target!==e.currentTarget)return
   drag.current=null
   const home=e.currentTarget
   home.classList.remove('moving')
   p.fill.style.removeProperty('--pull')
   if(e.type!=='pointerup'||busy||connected!==p.connected)return
   const x=e.clientX-p.x,y=e.clientY-p.y,d=y*(connected?-1:1)
   const flick=d>42&&d/(e.timeStamp-p.time)>.6
   if(p.axis==='y'&&(!plus||connected)&&d>Math.abs(x)*1.15&&(flick||d>Math.min(96,p.travel*.26)))power()
 }
 const failed=error||problem||(v.failed===id?tr('Ошибка обновления подписки','Subscription update failed'):'')
 const loading=access||v.loading===id||(active&&v.owner!==id&&!failed)
 const issue=v.error?({apps:tr('Выберите приложения','Select apps'),permission:tr('Нет разрешения VPN','VPN permission required'),save:tr('Ошибка сохранения','Save failed')})[v.error]||tr('Xray не запустился. Проверьте конфигурацию.','Could not start Xray. Check your configuration.'):''
 const expanded=connected||v.state==='starting'
 const hint=busy?(expanded?tr('Подключение…','Connecting…'):tr('Отключение…','Disconnecting…')):
   connected?tr('Смахните вверх, чтобы отключиться','Swipe up to disconnect'):tr('Смахните вниз, чтобы подключиться','Swipe down to connect')
 const open=e=>{
   if(e.currentTarget.contains(e.target)&&!e.target.closest('button,a,input,[role=button]'))onSummary()
 }
 const query=search.trim().toLowerCase()
 const visible=drawer?nodes.filter(n=>{
   if(!n.name.toLowerCase().includes(query)&&!displayName(n).toLowerCase().includes(query))return false
   if(group==='all')return true
   if(group==='favorites')return starred.has(n.key)
   const label=n.name.toLowerCase()
   if(label.includes('ниже'))return false
   const bridge=/(?:^|[^\p{L}])(?:bridges?|мосты?)(?!\p{L})/u.test(label)
   const lte=label.includes('lte')
   return group==='bridges'?bridge:group==='lte'?lte:!bridge&&!lte
 }):[]
 const canProbe=active&&!loading&&!v.pinging&&!!chosen
 return <div ref={homeRef} style={{'--buy-start':(100-100/subs.length)+'%'}}
   className={'vpn-home'+(expanded?' online':'')+(plus?' shopping':'')}
   onPointerDown={start} onPointerMove={progress} onPointerUp={end} onPointerCancel={end} onLostPointerCapture={end}>
   <div className="vpn-fill"><div className="vpn-wave">{wave}</div></div>
   <div className="vpn-buy-fill" aria-hidden="true"/>
   <div className="vpn-top">
    <Swiper index={plus?subs.length:at} onIndex={choosePlan} reset={reset} settleOnly arrows
     label={t('nav_subscription')} prevLabel={t('home_prev_sub')} nextLabel={t('home_next_sub')}
     dotLabel={(i,total)=>t('home_plan_n').replace('{n}',String(i+1)).replace('{m}',String(total))}>
     {subs.map(item=><div key={item.id} className="vpn-summary" onClick={open}>
       <button className="vpn-usage-action" aria-label={item.plan+' · '+t('traffic')+', '+t('nav_devices')} aria-haspopup="dialog" onClick={onSummary}/>
       <SubCard sub={item} deleting={deleting===item.id} onDelete={()=>removeSub(item)}/>
     </div>)}
     <button className="vpn-purchase" onClick={()=>onNavigate('buy')}><Artwork name="pass" size={98}/>{t('buy_sub')}</button>
    </Swiper>
   </div>
   <div className="vpn-bottom"><div className="vpn-stack">
   <button className="vpn-hint" aria-label={hint} disabled={busy||plus&&!connected||!connected&&loading} onClick={power}>{hint}</button>
   {announcement&&<aside className="vpn-announcement">
    <b><Artwork name="broadcast" size={24}/>{tr('Объявление','Announcement')}</b>
    <p>{announcement}</p>
   </aside>}
   {issue||failed?<button className="vpn-warning" onClick={()=>{native.clearError();if(failed)load()}}>{issue||failed}</button>:null}
   <div className="vpn-controls">
   {active&&<div className="vpn-tools">
    <button className="vpn-refresh" disabled={loading||v.pinging} onClick={load} aria-label={tr('Обновить подписку','Refresh subscription')}>
     <RefreshCw size={17} className={loading?'vpn-spin':''}/>{tr('Обновить','Refresh')}
    </button>
    <button className="vpn-all" disabled={!canProbe} onClick={()=>native.ping(id,'')}
     aria-label={tr('Пинг всех серверов','Ping all servers')} aria-busy={v.pinging}>
     {v.pinging?<span className="ui-spin"/>:<Gauge size={19}/>}{tr('Пинг','Ping')}
    </button>
   </div>}
   <button className="vpn-server" disabled={busy||!chosen&&loading} onClick={()=>!active?openDetails():!chosen?load():show(true)}>
     {chosen?<><Location node={chosen}/><Ping ms={chosen.ms} bars={bars}/></>:<><Artwork name="server" size={40}/><b>{loading?tr('Загрузка…','Loading…'):active?t('retry'):tr('Подписки','Subscriptions')}</b></>}
     <ChevronRight size={19}/>
   </button>
   </div>
   </div></div>
   {drawer&&<PayDialog label={tr('Серверы','Servers')} onClose={closePicker}>
    <div className="vpn-picker" onPointerDown={e=>e.stopPropagation()}>
     <div className="vpn-caption"><Artwork name="server"/><h2>{tr('Серверы','Servers')}</h2></div>
     <SearchField value={search} onChange={searchNodes} placeholder={tr('Страна или город','Country or city')}/>
     <Segmented value={group} onChange={filter} label={tr('Группа серверов','Server group')} options={[
       {id:'all',label:tr('Все','All')},{id:'basic',label:tr('База','Basic')},
       {id:'bridges',label:tr('Мосты','Bridges')},{id:'lte',label:'LTE'},
       {id:'favorites',label:<Star size={17} fill={group==='favorites'?'currentColor':'none'}/>,title:tr('Избранное','Favourites')}
     ]}/>
     {failed&&<p role="alert">{failed}</p>}
     <div className="vpn-locations">{visible.map(n=><div key={n.key} className={'vpn-location '+(n===chosen?'picked':'')}>
      <button onClick={()=>select(n)} aria-current={n===chosen?'true':undefined}><Location node={n}/></button>
      <button className="vpn-ping-one" disabled={!canProbe} aria-busy={n.pending}
       aria-label={tr('Пинг','Ping')+' · '+displayName(n)} onClick={()=>native.ping(id,n.key)}>
       {n.pending?<span className="ui-spin"/>:<Gauge size={19}/>}
       <Ping ms={n.ms} bars={bars}/>
      </button>
      <button aria-label={tr('В избранное','Favorite')} aria-pressed={starred.has(n.key)} onClick={()=>{
       if(starred.has(n.key))starred.delete(n.key);else starred.add(n.key)
       localStorage.setItem('fav.'+id,JSON.stringify([...starred]));redraw(k=>k+1)
      }}><Star size={20} fill={starred.has(n.key)?'currentColor':'none'}/></button>
     </div>)}
     {!visible.length&&!failed&&<p>{loading?t('st_loading'):group==='favorites'&&!query?tr('Нажмите звезду рядом с сервером','Tap a star next to a server'):tr('Серверы не найдены','No servers found')}</p>}
     </div>
    </div>
   </PayDialog>}
 </div>
}

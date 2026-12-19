import {useState,useEffect,useMemo} from 'react'
import {ChevronRight,ChevronLeft,Trash2,ArrowUp,Plus,Download,Check,ChevronDown} from 'lucide-react'
import {useBackButton} from '@/components/BackButtonContext'
import {useConfirm} from '@/components/ui/confirm'
import {PayDialog} from '@/components/PayDialog'
import Switch from '@/components/ui/Switch'
import Segmented from '@/components/ui/Segmented'
import Artwork from '@/components/Artwork'
import {useI18n} from '@/lib/i18n'
import {native,preferences,useVpn,SearchField,pingMode} from './mobile'

const routes=['VPN','Direct','Block']
function Badge({route}){
 return <strong className="vpn-route" data-route={route}>{route}</strong>
}
function Choice({checked,onClick,children,app}){
 return <button className="ui-item" aria-pressed={checked} onClick={onClick}>
  {app&&<img loading="lazy" src={'/app-icon/'+encodeURIComponent(app)} width="36" height="36" alt="" onError={e=>e.currentTarget.hidden=true}/>}
  <span className="ui-item-body">{children}</span><span className="vpn-tick">{checked&&<Check size={14}/>}</span>
 </button>
}
function Connection({row}){
 const endpoint=row.to.match(/^(?:\[([^\]]+)\]|([^:]+)):(\d+)$/)
 const host=endpoint?.[1]||endpoint?.[2]||row.to
 const detail=[row.network?.toUpperCase(),endpoint?.[3]].filter(Boolean).join(' · ')
 return <div className="ui-item"><span className="ui-item-body"><span className="ui-item-title wrap">{host}</span>
  {detail&&<small className="ui-item-sub">{detail}</small>}</span><Badge route={row.route}/></div>
}

export default function Options(){
 const {lang,t}=useI18n(),tr=(ru,en)=>lang==='ru'?ru:en
 const vpn=useVpn(),confirm=useConfirm()
 const [page,show]=useState(''),[prefs,set]=useState(preferences)
 const [query,filter]=useState(''),[draft,edit]=useState({kind:'domain',value:'',target:'vpn'})
 const [list,rows]=useState([]),[error,fail]=useState('')
 const [route,selectRoute]=useState(''),[choosing,choose]=useState(false)
 const kinds={domain:tr('Домен','Domain'),full:tr('Точный домен','Exact domain'),ip:'IP / CIDR',geoip:'GeoIP',geosite:'GeoSite',regexp:tr('Регулярное выражение','Regular expression')}
 const modes={all:tr('Все приложения','All apps'),except:tr('Кроме выбранных','Except selected'),only:tr('Только выбранные','Only selected')}
 const [ping,setPing]=useState(pingMode)
 const entries=[
  ['theme','ui',tr('Интерфейс','UI')],
  ['traffic','connections',tr('Соединения','Connections')],
  ['settings','rules',tr('Правила маршрутизации','Routing rules')],
  ['devices','apps',tr('Приложения','Apps')],
  ['server','dns','DNS'],
  ['docs','log',tr('Журнал событий','Event log')],
  ['refresh','update',tr('Обновления','Updates')]
 ]
 const close=()=>{show('');filter('');fail('');set(preferences());choose(false);selectRoute('');rows([]);edit({kind:'domain',value:'',target:'vpn'})}
 useBackButton(!!page,5,close)
 const apps=useMemo(()=>page==='apps'?JSON.parse(native.applications()).sort((a,b)=>a.name.localeCompare(b.name)):[],[page])
 useEffect(()=>{
  if(page!=='connections')return
  let previous=''
  const refresh=()=>{
   const raw=native.connections()
   if(raw!==previous){previous=raw;rows(JSON.parse(raw))}
  }
  refresh();const timer=setInterval(refresh,1400);return ()=>clearInterval(timer)
 },[page])
 const save=()=>{
   if(prefs.mode==='only'&&!prefs.apps.length){fail(tr('Выберите приложения','Select apps'));return}
   if(prefs.dns&&!/^(?:https:\/\/[^\s]+|(?:\d{1,3}\.){3}\d{1,3}|[0-9a-f]*:[a-f0-9:]+)$/i.test(prefs.dns)){
     fail(tr('Введите IP или адрес DNS over HTTPS','Enter an IP or DNS over HTTPS URL'));return
   }
   localStorage.setItem('vpn.options',JSON.stringify(prefs));close()
 }
 const add=()=>{
   const value=draft.value.trim()
   if(!value||/\s|:\/\//.test(value)||draft.kind==='ip'&&!/^[a-f\d.:]+(\/\d{1,3})?$/i.test(value)){
     fail(tr('Проверьте значение','Check the value'));return
   }
   fail('');set({...prefs,rules:[...prefs.rules,{...draft,value}]});edit({...draft,value:''})
 }
 const remove=async i=>{
   if(await confirm({title:tr('Удалить правило?','Delete rule?'),body:prefs.rules[i].value,confirmLabel:t('delete_yes'),cancelLabel:t('delete_no'),danger:true}))
    set({...prefs,rules:prefs.rules.filter((_,k)=>k!==i)})
 }
 const title=entries.find(e=>e[1]===page)?.[2]
 const search=query.trim().toLowerCase()
 const matches=list.filter(r=>(!route||r.route===route)&&r.to.toLowerCase().includes(search))
 const filteredApps=apps.filter(a=>(a.name+' '+a.id).toLowerCase().includes(search))
 const empty=tr('Ничего не найдено','No results')
 const configured=page==='rules'||page==='dns'||page==='apps'
 return <>
  <h3 className="ui-sec">{tr('Настройки VPN','VPN settings')}</h3>
  <div className="ui-list">{entries.map(([art,id,title])=><button key={id} data-vpn-page={id} className="ui-item" onClick={()=>show(id)}>
    <Artwork name={art}/><span className="ui-item-body"><span className="ui-item-title">{title}</span>
    {id==='dns'&&<small className="ui-item-sub">{prefs.dns||tr('Из конфигурации Xray','From Xray configuration')}</small>}</span>
    {id==='update'&&vpn.update==='available'&&<b>●</b>}<ChevronRight className="ui-chev"/>
  </button>)}</div>
  {page&&<PayDialog label={title} onClose={close}>
   <section className="vpn-settings" data-page={page}>
    <div className="vpn-caption"><button onClick={close} aria-label={t('nav_back')}><ChevronLeft size={20}/></button><h2>{title}</h2></div>
    <div className="vpn-content">
    {page==='ui'&&<>
     <h3 className="ui-sec">{tr('Пинг серверов','Server ping')}</h3>
     <Segmented label={tr('Пинг серверов','Server ping')} value={ping}
      onChange={mode=>{localStorage.setItem('vpn.ping',mode);setPing(mode)}}
      options={[{id:'numbers',label:tr('Числа','Numbers')},{id:'bars',label:tr('Полоски','Bars')}]}/>
    </>}
    {page==='connections'&&<>
     <SearchField value={query} onChange={filter} placeholder={tr('Домен или IP-адрес','Domain or IP address')}/>
     <Segmented label={tr('Маршрут','Route')} value={route} onChange={selectRoute} options={['',...routes].map(id=>({id,label:id||tr('Все','All')}))}/>
     {matches.length?<><p>{tr('Текущий сеанс','Current session')}</p>
      <div className="ui-list">{matches.map((row,i)=><Connection key={i} row={row}/>)}</div></>:
      <p role="status">{list.length?empty:tr('Здесь появятся последние соединения VPN. После отключения список очищается.','Recent VPN connections appear here until you disconnect.')}</p>}
    </>}
    {page==='dns'&&<>
     <p>{tr('Оставьте поле пустым, чтобы использовать DNS из конфигурации Xray.','Leave blank to use the DNS in your Xray configuration.')}</p>
     <input aria-label="DNS" autoCapitalize="none" spellCheck={false} value={prefs.dns} placeholder="1.1.1.1" onChange={e=>set({...prefs,dns:e.target.value.trim()})}/>
     <button className="ui-btn" onClick={()=>set({...prefs,dns:''})}>{tr('Использовать DNS из Xray','Use Xray DNS')}</button>
    </>}
    {page==='apps'&&<>
     <div className="ui-list">{Object.entries(modes).map(([mode,label])=>
      <Choice key={mode} checked={prefs.mode===mode} onClick={()=>{set({...prefs,mode});fail('')}}>{label}</Choice>)}</div>
     <p>{prefs.mode==='all'?tr('Все приложения используют VPN.','All apps use VPN.'):prefs.mode==='only'?tr('Только отмеченные приложения используют VPN. Остальные работают напрямую.','Only selected apps use VPN. Other apps connect directly.'):tr('Отмеченные приложения работают напрямую. Остальные используют VPN.','Selected apps connect directly. Other apps use VPN.')}</p>
     {prefs.mode!=='all'&&<>
      <SearchField value={query} onChange={filter} placeholder={tr('Найти приложение','Find an app')}/>
      {filteredApps.length?<div className="ui-list">{filteredApps.map(a=>{
       const checked=prefs.apps.includes(a.id)
       return <Choice key={a.id} app={a.id} checked={checked} onClick={()=>{fail('');set({...prefs,apps:checked?prefs.apps.filter(k=>k!==a.id):[...prefs.apps,a.id]})}}>
        <span className="ui-item-title">{a.name}</span><small className="ui-item-sub">{a.id}</small>
       </Choice>
      })}</div>:<p role="status">{empty}</p>}</>}
    </>}
    {page==='rules'&&<>
      <p>{tr('Правила применяются сверху вниз перед правилами подписки.','Rules run from top to bottom before your subscription rules.')}</p>
      {!!prefs.rules.length&&<div className="ui-list">{prefs.rules.map((r,i)=><div className="ui-item" key={i}>
       <span className="ui-item-body"><span className="ui-item-title wrap">{r.value}</span><small className="ui-item-sub">{kinds[r.kind]}</small></span>
       <Badge route={routes.find(name=>name.toLowerCase()===r.target)}/>
       {i>0&&<button className="ui-iconbtn" aria-label={tr("Выше","Move up")} onClick={()=>{const rules=[...prefs.rules];rules.splice(i-1,0,...rules.splice(i,1));set({...prefs,rules})}}><ArrowUp/></button>}
       <button className="ui-iconbtn danger" aria-label={t("delete_yes")} onClick={()=>remove(i)}><Trash2/></button></div>)}</div>}
      <div className="ui-list">
       <button className="ui-item" aria-expanded={choosing} onClick={()=>choose(!choosing)}>
        <span className="ui-item-body"><small className="ui-item-sub">{tr('Тип правила','Rule type')}</small>{kinds[draft.kind]}</span>
        <ChevronDown size={18}/></button>
       {choosing&&Object.entries(kinds).map(([kind,label])=>
        <Choice key={kind} checked={draft.kind===kind} onClick={()=>{edit({...draft,kind});choose(false);fail('')}}>{label}</Choice>)}
      </div>
      <input aria-label={tr('Значение','Value')} autoCapitalize="none" spellCheck={false} placeholder={({domain:'example.org',full:'www.example.org',ip:'192.0.2.0/24',geosite:'google',geoip:'ru',regexp:'^example'})[draft.kind]} value={draft.value} onChange={e=>edit({...draft,value:e.target.value})}/>
      <Segmented label={tr('Маршрут','Route')} value={draft.target} options={routes.map(label=>({id:label.toLowerCase(),label}))} onChange={target=>edit({...draft,target})}/>
      <button className="ui-btn" onClick={add}><Plus/>{tr('Добавить правило','Add rule')}</button>
    </>}
    {page==='log'&&<>
     <pre>{native.log()}</pre>
     <p>{tr('Адреса, ключи и данные аккаунта не включены.','Addresses, keys and account details are excluded.')}</p>
     <button className="ui-btn primary" onClick={()=>native.save()}><Download/>{tr('Сохранить .md','Save .md')}</button>
    </>}
    {page==='update'&&<>
     <div className="vpn-version"><Artwork name="refresh" size={76}/><h3>акимов vpn</h3>
      <p>{tr('Версия','Version')} {vpn.version} · Android</p></div>
     <div className="ui-list"><div className="ui-item">
      <span className="ui-item-body"><span className="ui-item-title wrap">{tr('Автопроверка','Automatic checks')}</span>
       <small className="ui-item-sub wrap">{tr('Проверять обновления при запуске','Check for updates at launch')}</small></span>
      <Switch label={tr('Проверять при запуске','Check on launch')} checked={vpn.auto} onChange={on=>native.updates(on)}/>
     </div></div>
     {vpn.update&&<p role="status">{{available:tr('Доступна новая версия','Update available'),unavailable:tr('Не удалось проверить обновления. Попробуйте позже.','Could not check for updates. Try again later.'),checking:tr('Проверяем…','Checking…'),current:tr('У вас последняя версия','You are up to date')}[vpn.update]}</p>}
     <button className="ui-btn primary" disabled={vpn.update==='checking'} onClick={()=>vpn.update==='available'?native.download():native.check()}>
      {vpn.update==='available'?tr('Скачать обновление','Download update'):tr('Проверить обновления','Check for updates')}</button>
    </>}
    </div>
    {configured&&<>
     {vpn.state==='on'&&<p>{tr('Изменения вступят в силу при следующем подключении.','Changes take effect on your next connection.')}</p>}
     {error&&<p role="alert">{error}</p>}
     <button className="ui-btn primary" disabled={page==='rules'&&!!draft.value.trim()} onClick={save}>{tr('Сохранить','Save')}</button>
    </>}
   </section>
  </PayDialog>}
 </>
}

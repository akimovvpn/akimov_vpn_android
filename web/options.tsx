import {useState,useEffect,useMemo} from 'react'
import {ChevronRight,ChevronLeft,Trash2,ArrowUp,Plus,Download} from 'lucide-react'
import {useBackButton} from '@/components/BackButtonContext'
import {useConfirm} from '@/components/ui/confirm'
import {PayDialog} from '@/components/PayDialog'
import Switch from '@/components/ui/Switch'
import Segmented from '@/components/ui/Segmented'
import Artwork from '@/components/Artwork'
import {useI18n} from '@/lib/i18n'
import {native,preferences,useVpn} from './mobile'

export default function Options(){
 const {lang,t}=useI18n(),tr=(ru,en)=>lang==='ru'?ru:en
 const vpn=useVpn(),confirm=useConfirm()
 const [page,show]=useState(''),[prefs,set]=useState(preferences)
 const [query,filter]=useState(''),[draft,edit]=useState({kind:'domain',value:'',target:'vpn'})
 const [list,rows]=useState([]),[error,fail]=useState('')
 const entries=[
  ['traffic','connections',tr('Соединения','Connections')],
  ['settings','rules',tr('Правила маршрутизации','Routing rules')],
  ['devices','apps',tr('Приложения','Apps')],
  ['server','dns','DNS'],
  ['docs','log',tr('Журнал событий','Event log')],
  ['refresh','update',tr('Обновления','Updates')]
 ]
 const close=()=>{show('');filter('');fail('');set(preferences())}
 useBackButton(!!page,5,close)
 const apps=useMemo(()=>page==='apps'?JSON.parse(native.applications()).sort((a,b)=>a.name.localeCompare(b.name)):[],[page])
 useEffect(()=>{
  if(page!=='connections')return
  const refresh=()=>rows(JSON.parse(native.connections()))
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
 const configured=page==='rules'||page==='dns'||page==='apps'
 return <>
  <h3 className="ui-sec">{tr('Настройки VPN','VPN settings')}</h3>
  <div className="ui-list">{entries.map(([art,id,title])=><button key={id} className="ui-item" onClick={()=>show(id)}>
    <Artwork name={art}/><span className="ui-item-body"><span className="ui-item-title">{title}</span>
    {id==='dns'&&<small className="ui-item-sub">{prefs.dns||tr('Из конфигурации Xray','From Xray configuration')}</small>}</span>
    {id==='update'&&vpn.update==='available'&&<b>●</b>}<ChevronRight className="ui-chev"/>
  </button>)}</div>
  {page&&<PayDialog onClose={close}>
   <section className="vpn-settings">
    <div className="vpn-caption"><button onClick={close} aria-label={t('nav_back')}><ChevronLeft size={18}/></button><h2>{entries.find(e=>e[1]===page)?.[2]}</h2></div>
    {page==='connections'&&<>
     <input value={query} onChange={e=>filter(e.target.value)} placeholder={tr('Поиск по домену или IP','Domain or IP')}/>
     <div className="ui-list">{list.filter(r=>r.to.toLowerCase().includes(query.toLowerCase())).map((row,i)=>
      <div key={i} className="ui-item"><span className="ui-item-body">{row.to}</span><strong>{row.route}</strong></div>)}</div>
     {!list.length&&<p>{tr('Здесь появятся последние соединения VPN. После отключения список очищается.','Recent VPN connections appear here until you disconnect.')}</p>}
    </>}
    {page==='dns'&&<>
     <p>{tr('Оставьте поле пустым, чтобы использовать DNS из конфигурации Xray.','Leave blank to use the DNS in your Xray configuration.')}</p>
     <input value={prefs.dns} placeholder="1.1.1.1" onChange={e=>set({...prefs,dns:e.target.value.trim()})}/>
     <button className="ui-btn" onClick={()=>set({...prefs,dns:''})}>{tr('Использовать DNS из Xray','Use Xray DNS')}</button>
    </>}
    {page==='apps'&&<>
     <Segmented value={prefs.mode} options={[{id:'all',label:tr('Все','All')},{id:'except',label:tr('Кроме','Except')},{id:'only',label:tr('Только','Only')}]} onChange={mode=>set({...prefs,mode})}/>
     <p>{prefs.mode==='all'?tr('Все приложения используют VPN','All apps use VPN'):prefs.mode==='only'?tr('Только выбранные приложения используют VPN','Only selected apps use VPN'):tr('Выбранные приложения обходят VPN','Selected apps bypass VPN')}</p>
     {prefs.mode!=='all'&&<><input value={query} placeholder={tr('Поиск','Search')} onChange={e=>filter(e.target.value)}/>
      <div className="ui-list">{apps.filter(a=>(a.name+a.id).toLowerCase().includes(query.toLowerCase())).map(a=><div key={a.id} className="ui-item">
       <span className="ui-item-body">{a.name}<small className="ui-item-sub">{a.id}</small></span>
       <Switch label={a.name} checked={prefs.apps.includes(a.id)} onChange={on=>set({...prefs,apps:on?[...prefs.apps,a.id]:prefs.apps.filter(k=>k!==a.id)})}/>
      </div>)}</div></>}
    </>}
    {page==='rules'&&<>
      <p>{tr('Правила применяются сверху вниз перед правилами подписки.','Rules run from top to bottom before your subscription rules.')}</p>
      {!!prefs.rules.length&&<div className="ui-list">{prefs.rules.map((r,i)=><div className="ui-item" key={i}>
       <span className="ui-item-body">{r.value}<small className="ui-item-sub">{r.kind} · {r.target}</small></span>
       {i>0&&<button className="ui-iconbtn" onClick={()=>{const rules=[...prefs.rules];rules.splice(i-1,0,...rules.splice(i,1));set({...prefs,rules})}}><ArrowUp/></button>}
       <button className="ui-iconbtn danger" onClick={()=>remove(i)}><Trash2/></button></div>)}</div>}
      <select value={draft.kind} onChange={e=>edit({...draft,kind:e.target.value})}>{['domain','full','ip','geoip','geosite','regexp'].map(k=><option key={k}>{k}</option>)}</select>
      <input placeholder={({domain:'example.org',full:'www.example.org',ip:'192.0.2.0/24',geosite:'google',geoip:'ru',regexp:'^example'})[draft.kind]} value={draft.value} onChange={e=>edit({...draft,value:e.target.value})}/>
      <Segmented value={draft.target} options={['vpn','direct','block'].map(id=>({id,label:id==='vpn'?'VPN':id==='block'?'Block':'Direct'}))} onChange={target=>edit({...draft,target})}/>
      <button className="ui-btn" onClick={add}><Plus/>{tr('Добавить правило','Add rule')}</button>
    </>}
    {configured&&<>
     {vpn.state==='on'&&<p>{tr('Изменения вступят в силу при следующем подключении.','Changes take effect on your next connection.')}</p>}
     {error&&<p role="alert">{error}</p>}
     <button className="ui-btn primary" disabled={page==='rules'&&!!draft.value.trim()} onClick={save}>{tr('Сохранить','Save')}</button>
    </>}
    {page==='log'&&<>
     <pre>{native.log()}</pre>
     <p>{tr('Адреса, ключи и данные аккаунта не включены.','Addresses, keys and account details are excluded.')}</p>
     <button className="ui-btn primary" onClick={()=>native.save()}><Download/>{tr('Сохранить .md','Save .md')}</button>
    </>}
    {page==='update'&&<>
     <p>акимов vpn · Android {vpn.version}</p>
     <div className="ui-item"><span className="ui-item-body">{tr('Проверять при запуске','Check on launch')}</span><Switch checked={vpn.auto} onChange={on=>native.updates(on)}/></div>
     <p>{{available:tr('Доступна новая версия','Update available'),unavailable:tr('Сервис обновлений недоступен','Update service unavailable'),checking:'…',current:tr('У вас последняя версия','You are up to date')}[vpn.update]}</p>
     <button className="ui-btn primary" disabled={vpn.update==='checking'} onClick={()=>vpn.update==='available'?native.download():native.check()}>
      {vpn.update==='available'?tr('Скачать обновление','Download update'):tr('Проверить обновления','Check for updates')}</button>
    </>}
   </section>
  </PayDialog>}
 </>
}

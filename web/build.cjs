// Bundle the real cabinet as local, immutable WebView assets. Never edit its checkout.
const fs=require('node:fs'),path=require('node:path')
const {pathToFileURL}=require('node:url')
const cab=path.resolve(process.argv[2]),out=path.resolve(process.argv[3]),smoke=process.argv[4]==='smoke'
const root=path.resolve(out,'../../ui')
const read=file=>fs.readFileSync(file,'utf8').replace(/\r/g,'')
fs.mkdirSync(root,{recursive:true})
fs.cpSync(path.join(cab,'src'),path.join(root,'src'),{recursive:true})
if(!fs.existsSync(root+'/node_modules'))fs.symlinkSync(path.join(cab,'node_modules'),root+'/node_modules','junction')
const write=(f,s)=>fs.writeFileSync(root+'/src/'+f,s)
function patch(name,changes){
 let s=read(root+'/src/'+name)
 for(const [a,b] of changes){
   let n=s.replace(a,b)
   if(s===n)throw Error('Cabinet integration needs review: '+name+' '+a)
   s=n
 }
 write(name,s)
}
fs.writeFileSync(root+'/index.html',read(cab+'/index.html').replace(/<script src="https:\/\/telegram[^>]*><\/script>/,''))
for(const f of ['mobile.tsx','mobile.css','options.tsx'])write(f,read(__dirname+'/'+f))
if(smoke){
 write('testAccount.ts',read(__dirname+'/../tests/testAccount.ts'))
 patch('main.tsx',[[/^/,'import "./testAccount"\n']])
}
patch('App.tsx',[[/import ".\/styles\/finish.css"/,'$&\nimport "./mobile.css"']])
patch('app/AppInner.tsx',[
 [/^/,'import { useMobile, applyPlan } from "@/mobile"\n'],
 ['const isWide = !isTelegram && viewMode !== "mobile"','const isWide = false'],
 ['setConnectFrom(visiblePage)\n    setSelectedSubId(id)\n    setPage("connect")','setSelectedSubId(id); applyPlan(id); setPage("home")'],
 ['const handleLogout =','useMobile(status, page, setPage, setSelectedSubId)\n  const handleLogout ='],
 ['clearTokens(); qc.clear();','window.Akimov.logout(); clearTokens(); qc.clear();']
])
patch('lib/api/client.ts',[['export function clearTokens(clearShared = true) {','$&\n  if(clearShared)window.Akimov.logout()']])
patch('app/headers.tsx',[
 ['import { Bell, User }','import { ArrowLeft, Bell, User }'],
 ['aria-label={t("profile_title")}','aria-label={t(page === "profile" ? "nav_back" : "profile_title")}'],
 ['<User />','{page === "profile" ? <ArrowLeft /> : <User />}']
])
patch('app/ReadyShell.tsx',[[/\{\["home","profile"[\s\S]*?<CabinetNav[^}]+\}[^}]+\} \/>\}/,'']])
patch('components/BackButtonContext.tsx',[
 ['// Wire the Telegram', 'useEffect(()=>{window.androidBack=()=>{if(document.querySelector("#ui-confirm-title")){window.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape"}));return true}const t=topHandler();if(!t)return false;t.onBack();return true};return ()=>{delete window.androidBack}},[])\n  // Wire the Telegram']
])
patch('pages/Home.tsx',[
 [/^/,'import { MobileHome, useDetails, DetailsBack, removed } from "@/mobile"\n'],
 ['const shownId = subId !== undefined ? subId : localId','const shownId = subId ?? localId ?? Number(localStorage.getItem("vpn.last."+data?.id))'],
 ['const { t, lang } = useI18n()','const details=useDetails()\n  $&'],
 ['await deleteSubscription(target.id)','await deleteSubscription(target.id)\n      removed(data.id,target.id)'],
 ['    prefetchPage("connect")\n    void qc.prefetchQuery({ queryKey: ["connect-info", sub.id], queryFn: () => getConnectInfo(sub.id), staleTime: 120_000 })',''],
 ['  const tone = adding',"  if(!details)return <MobileHome {...{data,subs,sub,at,pick,onNavigate,problem,removeSub,deleting}}\n    metrics={<div className=\"v-metrics\">\n      {metric(\"traffic\",t(\"traffic\"),usedGb(sub),sub.traffic_gb,t(\"home_gb\"),noTrafficLimit,canAddTraffic)}\n      {metric(\"devices\",t(\"nav_devices\"),devData ? devices.length : undefined,sub.devices,\"\",noDeviceLimit,canAddDevices)}\n    </div>}>{limitSheet}</MobileHome>\n  const tone = adding"],
 ['    <Summary tone={tone}', '    <DetailsBack/>\n    <Summary tone={tone}']
])
patch('pages/Devices.tsx',[
 ['onSuccess: () => { qc.invalidateQueries({ queryKey: ["devices"] }); toast(t("device_deleted"))', 'onSuccess: (_,hwid) => { window.Akimov.removedDevice(String(subId),hwid); qc.invalidateQueries({ queryKey: ["devices"] }); toast(t("device_deleted"))']
])
patch('pages/Profile.tsx',[
 [/^/,'import { openDetails } from "@/mobile"\nimport Options from "@/options"\n'],
 ['const activate = () => {','const activate = () => { if(page==="home")openDetails(true);'],
 ['{sub?.status === "active" && link("connect",t("connect_device"),"")}',''],
 ['onConnect: telegram.start,','onConnect: ()=>window.Akimov.open("https://akimov.bid/profile/logins"),'],
 ['onConnect: () => social.start(p),','onConnect: ()=>window.Akimov.open("https://akimov.bid/profile/logins"),'],
 ['<PrefsCard />','<Options/>\n          <PrefsCard />']
])
patch('app/useOAuthPopup.ts',[
 [/^/,'import { mobileOAuth } from "@/mobile"\n'],
 ['runOAuthPopup(provider, browserDeps(request, complete),','mobileOAuth(provider, request===requestOAuth,']
])
patch('components/sheets/kit.tsx',[
 [/else window.open\(url, "_blank", "noopener,noreferrer"\)/,'else window.Akimov.open(url)'],
 ['{lack<=0 && renewalPrice!=null','{renewalPrice!=null'],
 ['{t(method==="balance" ? "renewal_wallet_notice"', '{lack>0 ? t("to_pay")+" · "+money(price) : t(method==="balance" ? "renewal_wallet_notice"']
])
;(async()=>{
 const load=id=>import(pathToFileURL(require.resolve(id,{paths:[cab]})).href)
 const vite=await load('vite')
 const react=(await load('@vitejs/plugin-react')).default
 await vite.build({root,configFile:false,envFile:false,mode:'production',envDir:false,
  plugins:[react()],logLevel:'warn',publicDir:path.resolve(cab,'../assets/web/public'),
  resolve:{alias:{'@':root+'/src','@assets':path.resolve(cab,'../assets/web/src')}},
  build:{target:'chrome110',outDir:out,emptyOutDir:true,chunkSizeWarningLimit:2500}})
 const notices=path.resolve(out,'../notices')
 fs.mkdirSync(notices,{recursive:true})
 for(const name of Object.keys(JSON.parse(read(cab+'/package.json')).dependencies)){
   const dir=path.join(cab,'node_modules',name)
   const file=fs.readdirSync(dir).find(f=>/^LICEN[SC]E(\..*)?$/i.test(f))
   if(file)fs.copyFileSync(path.join(dir,file),path.join(notices,name.replace('/','-')+'.txt'))
 }
})().catch(err=>{console.error(err);process.exitCode=1})

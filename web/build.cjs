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
// Keep the cabinet artwork, minus the mark printed on the purchase card.
patch('art/pass.svg',[[/      <path d="M27 57[^\n]+\n      <circle cx="37"[^\n]+\n/,'      <rect x="27" y="39" width="18" height="14" rx="3" fill="url(#mint)"/>\n      <path d="M27 46h18m-9-7v14" stroke="#185445" stroke-opacity=".5" stroke-width="1.5"/>\n']])
patch('app/ReadyShell.tsx',[
 ['from "./headers"','from "@/mobile"'],
 ['<AppHeader page=', '<AppHeader back={goBack} page='],
 ['{goBack && <button className="ui-iconbtn" onClick={goBack} aria-label={t("nav_back")}><ChevronLeft /></button>}',''],
 [/\{\["home","profile"[\s\S]*?<CabinetNav[^}]+\}[^}]+\} \/>\}/,'']
])
patch('components/ui/Shell.tsx',[
 ['const goBack = noBack ? null : onBack ?? back','const goBack = noBack ? null : onBack']
])
patch('components/BackButtonContext.tsx',[
 ['// Wire the Telegram', 'useEffect(()=>{window.androidBack=()=>{if(document.querySelector("#ui-confirm-title")){window.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape"}));return true}const t=topHandler();if(!t)return false;t.onBack();return true};return ()=>{delete window.androidBack}},[])\n  // Wire the Telegram']
])
// A confirmation opened from a device row must sit above the active sheet.
// Register it on the same focus stack so Back closes just the confirmation.
patch('components/ui/confirm.tsx',[
 [/^/,'import { createPortal } from "react-dom"\nimport { useLayoutEffect } from "react"\nimport { containSheetFocus } from "./sheetFocus"\n'],
 ['const confirmRef =',`const dialogRef = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (pending && dialogRef.current) return containSheetFocus(dialogRef.current)
  }, [pending])
  const confirmRef =`],
 ['{pending && (','{pending && createPortal('],
 ['className="ui-scrim"', 'ref={dialogRef} tabIndex={-1} className="ui-scrim vpn-confirm"'],
 ['</div>\n      )}', '</div>, document.body\n      )}']
])
// Reuse the cabinet's quota controls, full-slot alert and device controls in both views.
const usage=read(root+'/src/pages/Home.tsx').match(/<div className="v-metrics">[\s\S]*?<SmoothHeight>\{deviceList\}<\/SmoothHeight>/)?.[0]
if(!usage)throw Error('Cabinet subscription details changed')
patch('pages/Home.tsx',[
 [/^/,'import { lazy, Suspense } from "react"\nimport { MobileHome, useDetails, removed } from "@/mobile"\nimport { PayDialog } from "@/components/PayDialog"\nimport { useBackButton } from "@/components/BackButtonContext"\n'],
 ['export default function Home(', 'const DeviceList = lazy(() => import("./Devices").then(m=>({default:m.DeviceList})))\nexport default function Home('],
 ['const shownId = subId !== undefined ? subId : localId','const shownId = subId ?? localId ?? Number(localStorage.getItem("vpn.last."+data?.id))'],
 ['const { t, lang } = useI18n()','const details=useDetails()\n  const [peek,setPeek]=useState<number|null>(null)\n  $&'],
 ['await deleteSubscription(target.id)','await deleteSubscription(target.id)\n      removed(data.id,target.id)'],
 ['    prefetchPage("connect")\n    void qc.prefetchQuery({ queryKey: ["connect-info", sub.id], queryFn: () => getConnectInfo(sub.id), staleTime: 120_000 })',''],
 ['enabled: !!sub,','enabled: !!sub && (details || peek===sub.id),'],
 ['const sub = subs[at] ?? null',`$&
  const preview=!!sub && peek===sub.id && !details
  const closePreview=()=>setPeek(null)
  useBackButton(preview,3,closePreview)`],
 ['const open = (page: "connect" | "devices") =>','const open = (page: "connect" | "devices") => { closePreview();'],
 ['onOpenSub(sub.id, page) : onNavigate(page)','onOpenSub(sub.id, page) : onNavigate(page) }'],
 ['<button className="ui-btn xs ghost" onClick={() => open("devices")}>{t("see_all")}</button>', '{!preview && $&}'],
 ['<div className="ui-list flat">\n          {devices.slice(0, DEVICES_SHOWN)', `preview ? <Suspense fallback={<div className="ui-skel" style={{height:136}}/>}><DeviceList key={sub.id} embedded activeSub={sub} onNavigate={onNavigate}/></Suspense> : $&`],
 [usage,'{usage}'],
 ['  const tone = adding',`  const usage=<>\n${usage}\n  </>
  if(!details)return <>
    <MobileHome {...{data,subs,sub,at,pick,onNavigate,problem,removeSub,deleting}} onSummary={()=>setPeek(sub.id)}/>
    {preview&&<PayDialog label={sub.plan} onClose={closePreview}>
      <section className="v-details vpn-usage">
        <div className="vpn-usage-heading">
          <h2>{isTrial?t("trial_title"):sub.plan}</h2>
          <button type="button" className="ui-btn primary vpn-renew" onClick={()=>{closePreview();extend()}}>
            {isTrial?<Plus size={17}/>:<RefreshCw size={17}/>}
            {isTrial?t("buy_sub"):t("renew_plan")}
          </button>
        </div>
        {usage}
        <div className="ui-list vpn-status"><StatusRow /></div>
      </section>
    </PayDialog>}
    {limitSheet}
  </>
  const tone = adding`]
])
// The APK ships the cabinet's status view locally. Only the explicit browser
// action hands the public, language-specific URL to Android.
patch('components/StatusLink.tsx',[
 ['import { telegramLaunch } from "@/app/startup"', ''],
 ['if (!telegramLaunch().miniApp) return <a className={className} {...link}>{children}</a>', ''],
 [/const tg = window\.Telegram\?\.WebApp[\s\S]*?event\.preventDefault\(\)/,
  'event.preventDefault()\n          window.Akimov.open(link.href)']
])
// Only purchase requires an explicit pick. Keep the gift wizard's own default.
patch('components/sheets/BuySheet.tsx',[
 ['openId={tariff?.id ?? tariffs[0]?.id ?? null}', 'autoPick={false} openId={tariff?.id ?? null}']
])
patch('components/WizardSteps.tsx',[
 ['PlanList({ tariffs, openId,', 'PlanList({ tariffs, autoPick = true, openId,'],
 ['openId: number | null','autoPick?: boolean\n  openId: number | null'],
 ['if (openId == null && first) onPick(first) }, [openId, first, onPick]', 'if (autoPick && openId == null && first) onPick(first) }, [autoPick, openId, first, onPick]'],
 ['tf.id === (openId ?? first.id)', 'tf.id === (openId ?? (autoPick ? first.id : null))']
])
// Let the native snap finish before requesting a subscription or asking to disconnect.
patch('components/ui/Swiper.tsx',[
 ['nextLabel, arrows }','nextLabel, arrows, settleOnly = false, reset = 0 }'],
 ['const frame =','const previousReset = useRef(reset)\n  const frame ='],
 ['if (index === shown.current) return','if (index === shown.current && reset === previousReset.current) return\n    previousReset.current = reset'],
 ['[index, goTo]', '[index, goTo, reset]'],
 ['  const onScroll = () => {',`  const settle = () => {
    window.clearTimeout(rest.current)
    const el = track.current
    if (!el?.hasAttribute("data-moving")) return
    delete el.dataset.moving
    navigating.current = false
    stride.current = 0
    report()
  }
  useLayoutEffect(() => {
    const el = track.current
    if (!el || !settleOnly) return
    el.addEventListener("scrollend", settle)
    return () => el.removeEventListener("scrollend", settle)
  })
  const onScroll = () => {`],
 ['rest.current = window.setTimeout(() => { delete moving.dataset.moving; navigating.current = false; stride.current = 0; report() }, 140)',
  'rest.current = window.setTimeout(settle, settleOnly && "onscrollend" in moving ? 700 : 140)'],
 ['if (!navigating.current) frame.current', 'if (!settleOnly && !navigating.current) frame.current']
])
patch('pages/Devices.tsx',[
 // Home owns the devices query while the sheet is open. Share that cache and
 // the cabinet's rename/delete actions without a second fetch or extra footer.
 ['function DeviceList({ activeSub, onNavigate }: DeviceActions & { activeSub?: SubscriptionData })',
  'export function DeviceList({ activeSub, onNavigate, embedded=false }: DeviceActions & { activeSub?: SubscriptionData; embedded?: boolean })'],
 ['queryFn: () => getDevices(subId ?? undefined),', '$& enabled: !embedded,'],
 ['<div className="ui-list">\n          {devices.map', '<div className={embedded ? "ui-list flat vpn-devices" : "ui-list"}>\n          {devices.map'],
 ['{full && <p', '{!embedded && full && <p'],
 ['{buy && devices.length', '{!embedded && buy && devices.length'],
 ['onSuccess: () => { qc.invalidateQueries({ queryKey: ["devices"] }); toast(t("device_deleted"))', 'onSuccess: (_,hwid) => { window.Akimov.removedDevice(String(subId),hwid); qc.invalidateQueries({ queryKey: ["devices"] }); toast(t("device_deleted"))']
])
patch('pages/Profile.tsx',[
 [/^/,'import Options from "@/options"\n'],
 [/<div className="ui-list ak-account-plan">[\s\S]*?<\/div>/,''],
 ['{link("devices",t("nav_devices"),"")}',''],
 ['{sub && link("buy",t("buy_sub"),"")}','{link("buy",t("buy_sub"),"")}'],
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
  define:{'import.meta.env.VITE_STATUS_HOST':JSON.stringify('status.akimov.bid')},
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

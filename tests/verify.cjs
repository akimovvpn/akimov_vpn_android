// Run only on an emulator where Android VPN consent was granted to the smoke package.
const assert=require('node:assert/strict')
const {execFileSync,fork}=require('node:child_process')
const path=require('node:path')
const {once}=require('node:events')
const delay=ms=>new Promise(r=>setTimeout(r,ms))
const serial=process.argv[2]||'emulator-5570'
assert.match(serial,/^emulator-\d+$/)
const pkg='bid.akimov.vpn.smoke'
const adb=(...args)=>execFileSync(process.env.ADB||'adb',['-s',serial,...args],{encoding:'utf8',timeout:12000}).trim()
const shell=(...args)=>adb('shell',...args)
const get=n=>shell('echo GET | nc -w 2 192.0.2.'+n+' 80')
const until=async (fn,message,timeout=14000)=>{
 const end=Date.now()+timeout
 while(Date.now()<end){if(await fn())return;await delay(275)}
 throw Error(message)
}
async function run(){
 const server=fork(path.join(__dirname,'endpoint.cjs'))
 let w,forwarded=false,reverse=false
 try{
  await once(server,'message')
  assert.equal(shell('getprop','ro.kernel.qemu'),'1')
  adb('reverse','--no-rebind','tcp:18888','tcp:18888');reverse=true
  shell('am','start','-W','-n',pkg+'/bid.akimov.vpn.Main')
  const pid=shell('pidof',pkg);assert.match(pid,/^\d+$/)
  const port=adb('forward','tcp:0','localabstract:webview_devtools_remote_'+pid)
  forwarded=port
  let address
  await until(async()=>{
    try{const tabs=await (await fetch('http://127.0.0.1:'+port+'/json/list')).json();address=tabs[0]?.webSocketDebuggerUrl;return !!address}catch{return false}
  },'Test WebView unavailable')
  w=new WebSocket(address);await once(w,'open')
  let seq=0
  const ev=expression=>new Promise((resolve,reject)=>{
    const id=++seq
    const t=setTimeout(()=>reject(Error('WebView timeout')),9000)
    w.onmessage=e=>{
     const response=JSON.parse(e.data)
     if(response.id!==id)return
     clearTimeout(t)
     if(response.result?.exceptionDetails)reject(Error(response.result.result.description))
     else resolve(response.result.result.value)
    }
    w.send(JSON.stringify({id,method:'Runtime.evaluate',params:{expression,returnByValue:true}}))
  })
  const status=()=>ev('JSON.parse(Akimov.snapshot())')
  const click=selector=>ev('document.querySelector('+JSON.stringify(selector)+').click()')
  const swipe=down=>shell('input','swipe','500',down?'600':'1480','500',down?'1480':'600','360')
  await until(async()=>await ev('!!document.querySelector(".vpn-server")')&&(await status()).nodes.length===4,'Cabinet did not load')
  assert.equal((await status()).state,'idle')
  await click('.hm-sub-del')
  await until(()=>ev('!!document.querySelector("#ui-confirm-title")'),'No confirmation')
  shell('input','keyevent','BACK')
  await until(()=>ev('!document.querySelector("#ui-confirm-title")'),'Cancel failed')
  await ev('localStorage.removeItem("node.1:1");localStorage.removeItem("fav.1:1")')
  for(const id of [2,1]){
    shell('am','start','-W','-a','android.intent.action.VIEW','-d','akimov://subscription/'+id,'-p',pkg)
    await until(async()=>(await status()).owner==='1:'+id,'Deep link did not select the owned plan')
  }
  await until(()=>ev('document.querySelector(".vpn-server").textContent.includes("Auto")'),'Auto profile missing')
  await ev('localStorage.setItem("down","1");localStorage.removeItem("vpn.options")')
  await delay(800)
  assert.ok(await ev('parseFloat(getComputedStyle(document.querySelector(".ak-bar")).paddingTop)>0'),'Header lost its status bar inset')
  shell('input','swipe','500','600','500','715','360')
  await delay(600)
  assert.equal((await status()).state,'idle','A short pull must snap back')
  assert.ok(await ev('!!document.querySelector(".vpn-home:not(.moving,.online)")'),'Pull left the home screen displaced')
  swipe(true)
  await until(async()=>(await status()).state==='on','Grant test VPN permission on the emulator, then rerun')
  await until(()=>ev('!!document.querySelector(".vpn-home.online")'),'Gradient did not stay connected')
  await until(()=>ev('Math.abs(document.querySelector(".vpn-fill").getBoundingClientRect().bottom-innerHeight)<2'),'Connected gradient stops above the navigation bar')
  assert.match(get(1),/xray-pass/)
  assert.doesNotMatch(get(2),/xray-pass/)
  await ev('Akimov.ping()')
  await until(async()=>!(await status()).pinging,'Ping did not complete',22000)
  const samples=(await status()).nodes.map(n=>n.ms)
  console.log('Warm HTTPS measurements (ms)',samples)
  assert.ok(samples.every(ms=>ms>0))
  const config={dns:'1.1.1.1',mode:'except',apps:['com.android.settings'],
    rules:[{kind:'ip',value:'192.0.2.1',target:'block'},{kind:'ip',value:'192.0.2.2',target:'vpn'},
           {kind:'geoip',value:'private',target:'direct'},{kind:'geosite',value:'google',target:'vpn'}]}
  const old=(await status()).selected
  await ev('localStorage.setItem("vpn.options",'+JSON.stringify(JSON.stringify(config))+')')
  await click('.vpn-server')
  await until(()=>ev('document.querySelectorAll(".vpn-location").length===4'),'No server picker')
  await until(()=>ev('document.querySelector(".ui-dialog").getBoundingClientRect().bottom<=innerHeight+1'),'Picker did not settle')
  assert.ok(await ev('document.querySelector(".ui-dialog").scrollWidth<=innerWidth'),'Server picker overflows sideways')
  const group=async(index,names)=>{
    await ev('document.querySelectorAll(".vpn-picker .ui-seg button")['+index+'].click()')
    await until(()=>ev('document.querySelectorAll(".vpn-location").length==='+names.length),'Wrong count in group '+index)
    const labels=await ev('Array.from(document.querySelectorAll(".vpn-location b"),e=>e.textContent)')
    assert.equal(labels.length,names.length)
    names.forEach((name,i)=>assert.ok(labels[i].includes(name),name))
  }
  await click('.vpn-location button[aria-pressed]')
  await group(4,['Auto'])
  await click('.vpn-location button[aria-pressed]')
  await until(()=>ev('!document.querySelector(".vpn-location")'),'Unstar failed')
  await group(1,['Нидерланды'])
  await group(2,['BRIDGE','Мост'])
  await group(3,['Auto'])
  await group(0,['Auto','Нидерланды','BRIDGE','Мост'])
  const next=(await status()).nodes.findIndex(n=>n.key!==old)
  await ev('document.querySelectorAll(".vpn-location button:first-child")['+next+'].click()')
  await until(async()=>{const v=await status();return v.state==='on'&&v.selected!==old},'Switch failed')
  assert.doesNotMatch(get(1),/xray-pass/)
  assert.match(get(2),/xray-pass/)
  await until(async()=>{
   const entries=await ev('JSON.parse(Akimov.connections())')
   return ['Block','VPN'].every((route,i)=>entries.some(r=>r.to==='192.0.2.'+(i+1)+':80'&&r.route===route))
  },'Routing mismatch')
  await until(()=>ev('!!document.querySelector(".vpn-server:enabled")'),'Server switch still pending')
  await click('.vpn-server')
  await until(()=>ev('!!document.querySelector(".vpn-location")'),'Picker failed to reopen')
  await click('.vpn-location button')
  await until(async()=>{const v=await status();return v.state==='on'&&v.selected===old},'Auto switch failed')
  assert.doesNotMatch(get(1),/xray-pass/)
  assert.match(get(2),/xray-pass/,'User VPN rule bypassed balancer')
  await ev('localStorage.removeItem("vpn.options")')
  await delay(500);swipe(false)
  await until(async()=>(await status()).state==='idle','Disconnect failed')
  await until(()=>ev('!!document.querySelector(".vpn-home:not(.online,.moving)")'),'Gradient stayed connected after disconnect')
  assert.deepEqual(await ev('JSON.parse(Akimov.connections())'),[])
  assert.doesNotMatch(await ev('Akimov.log()'),/https?:|192\.0\.2\./)
  await click('[data-account]')
  await until(()=>ev('!!document.querySelector("[data-vpn-page=apps]")'),'No profile settings')
  await click('[data-vpn-page=apps]')
  await until(()=>ev('document.querySelector(".vpn-settings")?.closest(".ui-dialog").getBoundingClientRect().bottom<=innerHeight+1'),'Apps did not open')
  const saveTop=()=>ev('document.querySelector(".vpn-settings>.primary").getBoundingClientRect().top')
  const before=await saveTop()
  await click('.vpn-settings .ui-item:nth-child(2)')
  await until(()=>ev('!!document.querySelector(".vpn-settings input[type=search]")'),'Missing app search')
  assert.ok(Math.abs(before-await saveTop())<2,'Save moved when the app list appeared')
  await click('.vpn-settings .vpn-caption button')
  await click('[data-vpn-page=rules]')
  await click('.vpn-settings [aria-expanded]')
  assert.equal(await ev('document.querySelectorAll(".vpn-settings .ui-item[aria-pressed]").length'),6)
  await click('.vpn-settings .vpn-caption button')
  await click('.ak-brand')
  await until(()=>ev('!!document.querySelector(".vpn-prev")'),'Home did not reopen')
  await click('.vpn-prev')
  await until(()=>ev('!!document.querySelector(".vpn-purchase")&&!document.querySelector(".vpn-server")'),'Purchase shows previous server')
  await click('.vpn-purchase')
  await until(()=>ev('!!document.querySelector(".tariff-row")'),'No plans')
  await click('.tariff-row')
  await until(()=>ev('!!document.querySelector(".pay-terms")'),'No billing periods')
  await delay(500)
  const termTop=()=>ev('document.querySelector(".pay-terms").getBoundingClientRect().top')
  const top=await termTop()
  await click('.pay-terms button:nth-of-type(3)')
  await delay(450)
  assert.ok(Math.abs(top-await termTop())<2,'Billing periods moved on insufficient funds')
  await click('.pay-choices button:last-child')
  await click('.pay-submit .primary')
  await until(()=>ev('!!document.querySelector(".pd-wait .accent")'),'No provider waiting screen')
  await click('.pd-wait .ghost')
  await until(()=>ev('!!document.querySelector(".pay-terms")'),'Payment back action failed')
  await click('.pay-compact .ui-iconbtn')
  await click('.vpn-next')
  console.log('OK: checkout, Auto balancer, legacy fallback, five server groups, insets, swipe, app modes, rule types, subscription links, cancel, VPN consent state, real TUN traffic, provider rules, user priority, DNS and geo config, probes, switch, disconnect and logs')
 }finally{
  w?.close()
  if(forwarded)adb('forward','--remove','tcp:'+forwarded)
  if(reverse)adb('reverse','--remove','tcp:18888')
  server.kill()
 }
}
run().catch(e=>{console.error(e);process.exitCode=1})

import {plain,api,setTokens} from '@/lib/api/client'
const plan={id:1,plan:'Оптимум',status:'active',days_left:18,has_link:true,expires_at:new Date(Date.now()+18*86400000).toISOString(),devices:5,traffic_gb:100,used_gb:42,plan_devices:5,plan_traffic_gb:100,price_per_30_kopecks:29900,extra_gb_price_kopecks:400,extra_device_price_kopecks:5000,tariff_id:1}
const me={id:1,trial_used:true,oferta_accepted:true,first_name:'Александр',telegram_linked:true,username:'example',email:'',balance:70000,balance_formatted:'700 ₽',payment_methods:[{id:'yookassa',name:'ЮKassa',fee_percent:5}],subscriptions:[plan,{...plan,id:2,plan:'Старт',days_left:3}]}
const auth={access_token:'fixture.'+btoa(JSON.stringify({type:'access',sub:'1'}))+'.fixture',refresh_token:'test'}
const responses={
 '/auth/methods':{email_signin:true},
 '/tariffs':{tariffs:[{id:1,name:'Базовый',price_kopecks:20000,devices:5,traffic_gb:100},{id:2,name:'Оптимум',price_kopecks:29900,devices:10,traffic_gb:150}]},
 '/buy':{ok:true,status:'pending',request_id:'fixture',link:'about:blank'},
 '/subscription/connect-info?sub_id=2':{link:'https://test.invalid/legacy'},
 '/referral':{count:0},'/status':{nodeCount:8,upCount:8,overall:'up',uptime30:99.98,regions:[]},'/me':me,'/me/traffic':{used_gb:42,sub_id:1},'/subscription/connect-info':{link:'https://test.invalid/fixture?mode=1'},'/auth/refresh':auth,'/devices':{devices:[{hwid:'test1',name:'Android'},{hwid:'test2',name:'PC'}]},'/notifications':{unread:0,notifications:[{id:1,type:'sub_purchased',params:{plan:'Оптимум'},read:true,created_at:null}]}}
setTokens(auth.access_token,auth.refresh_token)
plain.defaults.adapter=api.defaults.adapter=async config=>({config,status:200,statusText:'OK',headers:{},data:responses[config.url]||responses[config.url.split('?')[0]]||{}})

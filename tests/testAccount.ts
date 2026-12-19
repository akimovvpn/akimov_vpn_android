import {plain,api,setTokens} from '@/lib/api/client'
const plan={id:1,plan:'Оптимум',status:'active',days_left:18,has_link:true,expires_at:new Date(Date.now()+18*86400000).toISOString(),devices:5,traffic_gb:100,used_gb:42,plan_devices:5,plan_traffic_gb:100,price_per_30_kopecks:29900,extra_gb_price_kopecks:400,extra_device_price_kopecks:5000,tariff_id:1}
const me={id:1,trial_used:true,oferta_accepted:true,first_name:'Александр',email:'smoke@example.invalid',balance:10000,balance_formatted:'100 ₽',subscriptions:[plan,{...plan,id:2,plan:'Старт',days_left:3}]}
const responses={'/referral':{count:0},'/status':{nodeCount:0,regions:[]},'/me':me,'/me/traffic':{used_gb:42,sub_id:1},'/subscription/connect-info':{link:'https://test.invalid/fixture'},'/auth/refresh':{access_token:'test',refresh_token:'test'},'/devices':{devices:[{hwid:'test1',name:'Android'},{hwid:'test2',name:'PC'}]},'/notifications':{items:[]}}
setTokens('test','test')
plain.defaults.adapter=api.defaults.adapter=async config=>({config,status:200,statusText:'OK',headers:{},data:responses[config.url.split('?')[0]]||{}})

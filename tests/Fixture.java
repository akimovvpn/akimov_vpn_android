package bid.akimov.vpn;
import org.json.*;
final class Fixture {
    static final boolean enabled=true;
    static JSONArray releases(long installed)throws JSONException {
        JSONArray releases=new JSONArray();
        // Only the next release has a public APK. Keep this true as the app version changes.
        for(int offset:new int[]{1,0,2,3}){
            long code=installed+offset;
            String tag=(code/1000000)+"."+(code/1000%1000)+"."+(code%1000);
            String name=offset==2?"source.zip":"akimov-vpn-"+tag+".apk";
            releases.put(new JSONObject().put("tag_name",tag).put("draft",offset==3)
                .put("assets",new JSONArray().put(new JSONObject().put("name",name))));
        }
        return releases;
    }
    static JSONObject proxy(String tag,int port) throws Exception {
        JSONObject proxy=Core.outbound("http",tag);
        proxy.getJSONObject("settings").put("servers",new JSONArray().put(new JSONObject()
            .put("address","127.0.0.1").put("port",port)));
        return proxy;
    }
    static Core.Feed subscription(String url) throws Exception {
        if(url.equals("https://test.invalid/legacy"))return new Core.Feed(new JSONObject().put("remarks","Legacy")
            .put("outbounds",new JSONArray().put(proxy("proxy",18888))).toString(),"Legacy notice");
        if(!url.equals("https://test.invalid/fixture/json?mode=1"))throw new java.io.IOException();
        JSONArray profiles=new JSONArray();
        for(String name:new String[]{"🇪🇺 Auto WiFi / LTE ⭐","🇳🇱 Нидерланды","🇪🇪 Estonia BRIDGE","🇫🇮 Мост · Финляндия","Мосты НИЖЕ LTE","⚡ Ниже","🇩🇪 Германия · LTE"}){
            // A provider block on the second address must lose to a user override.
            JSONObject rule=new JSONObject().put("type","field").put("ip",new JSONArray().put("192.0.2.2")).put("outboundTag","block");
            JSONArray rules=new JSONArray().put(rule);
            JSONObject routing=new JSONObject().put("rules",rules);
            JSONArray outs=new JSONArray();
            JSONObject profile=new JSONObject().put("remarks",name).put("routing",routing).put("outbounds",outs);
            if(name.contains("Auto")){
                // A first-outbound shortcut would send both TUN traffic and probes to a closed port.
                outs.put(proxy("dead",18889)).put(proxy("pool-a",18888)).put(proxy("pool-b",18888));
                profile.put("inbounds",new JSONArray().put(Core.outbound("socks","provider-local")));
                routing.put("balancers",new JSONArray().put(new JSONObject().put("tag","auto").put("selector",new JSONArray().put("pool-"))
                    .put("strategy",new JSONObject().put("type","roundRobin"))));
                rules.put(new JSONObject().put("type","field").put("inboundTag",new JSONArray().put("provider-local")).put("balancerTag","auto"));
            }else outs.put(proxy("proxy",18888));
            outs.put(Core.outbound("blackhole","block"));
            profiles.put(profile);
        }
        String message="В случае проблем нажмите на 🔄 и заново подключитесь!\nВаша подписка активна ✅\n\nСброс трафика будет 16.01.2027 🤗\n📺 — YouTube без рекламы\n☀️ — Новые серверы";
        String header="base64:"+android.util.Base64.encodeToString(message.getBytes("UTF-8"),android.util.Base64.NO_WRAP);
        return new Core.Feed(new JSONObject().put("configs",profiles).toString(),header);
    }
    static void failure(String detail){android.util.Log.w("Fixture",detail);}
}

package bid.akimov.vpn;
import org.json.*;
final class Fixture {
    static final boolean enabled=true;
    static JSONObject proxy(String tag,int port) throws Exception {
        JSONObject proxy=Core.outbound("http",tag);
        proxy.getJSONObject("settings").put("servers",new JSONArray().put(new JSONObject()
            .put("address","127.0.0.1").put("port",port)));
        return proxy;
    }
    static String subscription(String url) throws Exception {
        if(url.equals("https://test.invalid/legacy"))return new JSONObject().put("remarks","Legacy")
            .put("outbounds",new JSONArray().put(proxy("proxy",18888))).toString();
        if(!url.equals("https://test.invalid/fixture/json?mode=1"))throw new java.io.IOException();
        JSONArray profiles=new JSONArray();
        for(String name:new String[]{"🇪🇺 Auto WiFi / LTE ⭐","🇳🇱 Нидерланды","🇪🇪 Estonia BRIDGE","🇫🇮 Мост · Финляндия"}){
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
        return new JSONObject().put("configs",profiles).toString();
    }
    static void failure(String detail){android.util.Log.w("Fixture",detail);}
}

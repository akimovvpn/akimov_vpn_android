package bid.akimov.vpn;
import org.json.*;
final class Fixture {
    static final boolean enabled=true;
    static String subscription(String url) throws Exception {
        JSONArray profiles=new JSONArray();
        for(String name:new String[]{"🇳🇱 Нидерланды · Амстердам","🇫🇮 Финляндия · Хельсинки"}){
            JSONObject proxy=Core.outbound("http","proxy");
            proxy.getJSONObject("settings").put("servers",new JSONArray().put(new JSONObject()
                .put("address","127.0.0.1").put("port",18888)));
            // A provider block on the second address must lose to a user override.
            JSONObject rule=new JSONObject().put("type","field").put("ip",new JSONArray().put("192.0.2.2")).put("outboundTag","block");
            profiles.put(new JSONObject().put("remarks",name)
                .put("routing",new JSONObject().put("rules",new JSONArray().put(rule)))
                .put("outbounds",new JSONArray().put(proxy).put(Core.outbound("blackhole","block"))));
        }
        return profiles.toString();
    }
    static void failure(String detail){android.util.Log.w("Fixture",detail);}
}

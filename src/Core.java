package bid.akimov.vpn;

import android.content.Context;
import android.os.Build;
import android.provider.Settings;
import java.io.*;
import java.util.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import javax.net.ssl.HttpsURLConnection;
import libXray.LibXray;
import org.json.*;

final class Core {
    static Object call(String method, JSONObject args) throws Exception {
        JSONObject req=new JSONObject().put("apiVersion",3).put("method",method).put("payload",args);
        JSONObject res=new JSONObject(LibXray.invoke(req.toString()));
        if(!res.optBoolean("success")){
            // Core errors can contain credentials. Never forward them to the UI or logcat.
            Fixture.failure(res.optString("error"));
            if(args.has("xrayJson")&&"runXray".equals(method)&&args.optString("xrayJson").contains("xray.tun.fd"))
                History.startupFailure(res.optString("error"));
            throw new IOException("Xray: "+method);
        }
        return res.opt("data");
    }

    static String read(InputStream stream,int max) throws IOException {
        try(InputStream in=stream; ByteArrayOutputStream out=new ByteArrayOutputStream()){
            byte[] buf=new byte[16384];
            int n;
            while((n=in.read(buf))!=-1){
                if(out.size()+n>max)throw new IOException("Response too large");
                out.write(buf,0,n);
            }
            return out.toString("UTF-8");
        }
    }

    static final class Feed {
        final String body, announcement;
        Feed(String text, String header){
            body=text;
            announcement=decodeAnnouncement(header);
        }
    }

    static String decodeAnnouncement(String header){
        if(header==null||header.length()>8192)return "";
        String value=header.trim();
        if(value.regionMatches(true,0,"base64:",0,7)){
            try{
                byte[] bytes=android.util.Base64.decode(value.substring(7),android.util.Base64.DEFAULT);
                value=StandardCharsets.UTF_8.newDecoder().decode(java.nio.ByteBuffer.wrap(bytes)).toString();
            }catch(IllegalArgumentException|java.nio.charset.CharacterCodingException ignored){return "";}
        }
        value=value.replaceAll("[\\p{Cntrl}&&[^\\n]]","").trim();
        return value.length()<=4096?value:"";
    }

    static Feed fetch(Context ctx,String link,boolean subscription) throws Exception {
        if(subscription && Fixture.enabled)return Fixture.subscription(link);
        URL url=new URL(link);
        for(int hops=0;hops<4;hops++){
            if(!url.getProtocol().equals("https")||url.getUserInfo()!=null||url.getHost().isEmpty())throw new IOException();
            HttpsURLConnection c=(HttpsURLConnection)url.openConnection();
            try {
                c.setInstanceFollowRedirects(false);
                c.setUseCaches(false);
                c.setConnectTimeout(6000); c.setReadTimeout(10000);
                c.setRequestProperty("Accept","application/json, text/plain");
                c.setRequestProperty("User-Agent","AkimovVPN/"+ctx.getPackageManager().getPackageInfo(ctx.getPackageName(),0).versionName+" (Android; Xray)");
                if(subscription){
                    c.setRequestProperty("x-hwid",Settings.Secure.getString(ctx.getContentResolver(),Settings.Secure.ANDROID_ID));
                    c.setRequestProperty("x-device-os","Android");
                    c.setRequestProperty("x-ver-os",Build.VERSION.RELEASE);
                    c.setRequestProperty("x-device-model",Build.MODEL.replaceAll("[^ -~]",""));
                }
                int status=c.getResponseCode();
                if(status>=300&&status<400){url=new URL(url,c.getHeaderField("Location"));continue;}
                if(status!=200)throw new IOException("HTTP "+status);
                return new Feed(read(c.getInputStream(),subscription?8*1024*1024:1024*1024).trim(),
                    subscription?c.getHeaderField("announce"):null);
            } finally { c.disconnect(); }
        }
        throw new IOException("Redirect limit");
    }

    static final class Subscription {
        final List<Node> nodes;
        final String announcement;
        Subscription(Feed feed) throws Exception {
            nodes=parse(feed.body);
            announcement=feed.announcement;
        }
    }

    static Subscription subscription(Context ctx,String link) throws Exception {
        android.net.Uri uri=android.net.Uri.parse(link);
        if(!"json".equalsIgnoreCase(uri.getLastPathSegment())){
            // The share-link feed cannot represent Xray routing or balancers.
            try{return new Subscription(fetch(ctx,uri.buildUpon().appendPath("json").build().toString(),true));}
            catch(Exception ignored){/* Older subscriptions only serve the original URL. */}
        }
        return new Subscription(fetch(ctx,link,true));
    }

    static final class Node {
        final JSONObject source;
        final String label,tag,key,balancer;
        final int index;
        final boolean balanced;
        Node(JSONObject src,int idx) throws Exception {
            source=src; index=idx;
            JSONObject routing=src.optJSONObject("routing");
            if(routing==null)routing=new JSONObject();
            if(!routing.has("balancers")&&src.has("balancers"))
                src.put("routing",routing.put("balancers",src.get("balancers")));
            JSONArray pools=routing.optJSONArray("balancers");
            balanced=pools!=null&&pools.length()>0;
            balancer=balanced&&pools.length()==1?pools.getJSONObject(0).getString("tag"):"";
            JSONObject out=src.getJSONArray("outbounds").getJSONObject(idx);
            tag=out.optString("tag","proxy");
            String title=src.optString("remarks",src.optString("name",out.optString("remarks",tag))).trim();
            label=title.isEmpty()?"VPN":title.substring(0,Math.min(140,title.length()));
            key=UUID.nameUUIDFromBytes((label+"\n"+tag+"\n"+idx).getBytes(StandardCharsets.UTF_8)).toString();
        }
        JSONObject info() throws Exception {return new JSONObject().put("name",label).put("key",key);}
    }

    static boolean proxy(String p){
        return Arrays.asList("vless","vmess","shadowsocks","trojan","hysteria","hysteria2","wireguard","socks","http","tuic").contains(p.toLowerCase(Locale.ROOT));
    }

    static List<Node> parse(String text) throws Exception {
        text=text.replace("\uFEFF","").trim();
        boolean json=text.startsWith("[")||text.startsWith("{");
        if(!json&&!text.contains("://")){
            try{
                String decoded=new String(android.util.Base64.decode(text,android.util.Base64.DEFAULT),StandardCharsets.UTF_8).trim();
                if(decoded.startsWith("[")||decoded.startsWith("{")||decoded.contains("://"))text=decoded;
            }catch(IllegalArgumentException ignored){}
        }
        JSONArray list=new JSONArray();
        boolean links=false;
        if(text.startsWith("["))list=new JSONArray(text);
        else if(text.startsWith("{")){
            JSONObject root=new JSONObject(text);
            list=root.has("configs")?root.getJSONArray("configs"):list.put(root);
        }
        else {list.put(call("convertShareLinksToXrayJson",new JSONObject().put("text",text)));links=true;}
        List<Node> nodes=new ArrayList<>();
        for(int n=0;n<list.length();n++){
            JSONObject src=list.optJSONObject(n);
            JSONArray outs=src==null?null:src.optJSONArray("outbounds");
            if(outs==null)continue;
            for(int i=0;i<outs.length();i++){
                JSONObject o=outs.getJSONObject(i);
                if(!proxy(o.optString("protocol")))continue;
                nodes.add(new Node(src,i));
                // One full JSON profile may contain fallback or chained outbounds.
                if(!links&&(src.has("routing")||src.has("remarks")||src.has("balancers")))break;
            }
        }
        if(nodes.isEmpty()||nodes.size()>500)throw new IOException("Profile count");
        return nodes;
    }

    static JSONObject outbound(String protocol,String tag) throws JSONException {
        return new JSONObject().put("protocol",protocol).put("tag",tag).put("settings",new JSONObject());
    }
    static String findOrAdd(JSONArray outs,String protocol,String fallback) throws JSONException {
        for(int i=0;i<outs.length();i++){
            JSONObject o=outs.getJSONObject(i);
            if(protocol.equals(o.optString("protocol"))){
                if(o.optString("tag").isEmpty())o.put("tag",fallback);
                return o.getString("tag");
            }
        }
        outs.put(outbound(protocol,fallback));return fallback;
    }

    static synchronized String geo(Context ctx) throws IOException {
        File dir=ctx.getFilesDir();
        for(String name:new String[]{"geoip.dat","geosite.dat"}){
            File file=new File(dir,name);
            if(file.exists())continue;
            File tmp=File.createTempFile("geo",".tmp",dir);
            try(InputStream in=ctx.getAssets().open(name);FileOutputStream o=new FileOutputStream(tmp)){
                byte[] b=new byte[65536];int n;while((n=in.read(b))!=-1)o.write(b,0,n);
            }
            if(!tmp.renameTo(file))throw new IOException();
        }
        return dir.getPath();
    }

    static JSONObject profile(Node node,JSONObject prefs) throws Exception {
        JSONObject src=new JSONObject(node.source.toString());
        JSONObject config=new JSONObject();
        for(String k:new String[]{"dns","routing","policy","fakedns","observatory","burstObservatory","stats"})
            if(src.has(k))config.put(k,src.get(k));
        JSONObject chosen=src.getJSONArray("outbounds").getJSONObject(node.index);
        if(chosen.optString("tag").isEmpty())chosen.put("tag","proxy");
        JSONArray outs=src.getJSONArray("outbounds");
        if(!node.balanced&&node.index!=0){
            JSONArray ordered=new JSONArray().put(chosen);
            for(int i=0;i<outs.length();i++)if(i!=node.index)ordered.put(outs.get(i));
            outs=ordered;
        }
        String direct=findOrAdd(outs,"freedom","ak-direct"),block=findOrAdd(outs,"blackhole","ak-block");
        JSONObject routing=config.optJSONObject("routing");
        if(routing==null)routing=new JSONObject();
        JSONArray existing=routing.optJSONArray("rules"),rules=new JSONArray();
        String dns=prefs.optString("dns","").trim();
        if(!dns.isEmpty()){
            JSONObject resolver=config.optJSONObject("dns");
            if(resolver==null)resolver=new JSONObject();
            config.put("dns",resolver.put("servers",new JSONArray().put(dns)));
        }
        if(config.has("dns")){
            String dnsTag=findOrAdd(outs,"dns","ak-dns");
            rules.put(new JSONObject().put("type","field").put("ip",new JSONArray().put("10.111.0.2")).put("port","53").put("outboundTag",dnsTag));
            rules.put(new JSONObject().put("type","field").put("ip",new JSONArray().put("10.111.0.2")).put("outboundTag",block));
        }
        // The local TUN replaces the provider's SOCKS and HTTP listeners.
        Set<String> listeners=new HashSet<>(Arrays.asList("socks","http","socks-in","http-in","tun","mixed"));
        JSONArray inbounds=src.optJSONArray("inbounds");
        for(int i=0;inbounds!=null&&i<inbounds.length();i++){
            JSONObject in=inbounds.getJSONObject(i);
            if(Arrays.asList("socks","http","tun","mixed").contains(in.optString("protocol"))&&in.has("tag"))
                listeners.add(in.getString("tag"));
        }
        boolean routed=false;
        String pool=node.balancer;
        for(int i=0;existing!=null&&i<existing.length();i++){
            JSONObject rule=existing.getJSONObject(i);
            JSONArray tags=rule.optJSONArray("inboundTag");
            for(int j=0;tags!=null&&j<tags.length();j++){
                if(listeners.contains(tags.optString(j)))tags.put(j,"tun-in");
            }
            if(rule.has("balancerTag")){
                routed=true;
                if(pool.isEmpty()&&"tcp,udp".equals(rule.optString("network"))&&!rule.has("ip")&&!rule.has("domain")&&!rule.has("port"))
                    pool=rule.getString("balancerTag");
            }
        }
        JSONArray user=prefs.optJSONArray("rules");
        for(int i=0;user!=null&&i<user.length();i++){
            JSONObject u=user.getJSONObject(i);
            String kind=u.getString("kind"),value=u.getString("value").trim(),target=u.getString("target");
            boolean ip=kind.equals("ip")||kind.equals("geoip");
            if(!kind.equals("ip")&&!kind.equals("domain"))value=kind+":"+value;
            else if(kind.equals("domain")&&!value.contains(":"))value="domain:"+value;
            String tag=target.equals("direct")?direct:target.equals("block")?block:chosen.getString("tag");
            JSONObject rule=new JSONObject().put("type","field").put(ip?"ip":"domain",new JSONArray().put(value));
            rules.put(target.equals("vpn")&&!pool.isEmpty()?rule.put("balancerTag",pool):rule.put("outboundTag",tag));
        }
        if(existing!=null)for(int i=0;i<existing.length();i++)rules.put(existing.get(i));
        if(!routed&&!pool.isEmpty())rules.put(new JSONObject().put("type","field")
            .put("inboundTag",new JSONArray().put("tun-in")).put("balancerTag",pool));
        return config.put("routing",routing.put("rules",rules)).put("outbounds",outs);
    }

    static JSONObject tunnel(Node node,JSONObject prefs,String dir,int fd,Diagnostics trace) throws Exception {
        JSONObject config=profile(node,prefs);
        JSONObject sniff=new JSONObject().put("enabled",true).put("routeOnly",true)
            .put("destOverride",new JSONArray(Arrays.asList("http","tls","quic","fakedns")));
        JSONObject inbound=outbound("tun","tun-in").put("sniffing",sniff);
        inbound.getJSONObject("settings").put("mtu",1500).put("name","akimov");
        config.put("inbounds",new JSONArray().put(inbound));
        config.put("env",new JSONObject().put("xray.tun.fd",Integer.toString(fd)).put("xray.location.asset",dir));
        config.put("log",new JSONObject().put("loglevel","info")
            .put("error",trace.info.getPath()).put("access",trace.access.getPath()));
        return config;
    }
}

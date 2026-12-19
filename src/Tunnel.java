package bid.akimov.vpn;

import android.app.*;
import android.content.*;
import android.net.VpnService;
import android.os.*;
import java.util.concurrent.*;
import java.io.*;
import java.util.*;
import java.util.regex.*;
import libXray.LibXray;
import org.json.*;

public final class Tunnel extends VpnService {
    static final ExecutorService worker=Executors.newSingleThreadExecutor();
    static final String STOP="bid.akimov.vpn.STOP";
    static volatile String state="idle",error="",active="",selected="";
    static volatile Request pending;
    static volatile Tunnel running;
    static final Deque<String> events=new ArrayDeque<>();
    private ParcelFileDescriptor tun;
    private static volatile Map<String,String> routes=Collections.emptyMap();
    private final Handler handler=new Handler(Looper.getMainLooper());
    private static final Pattern ACCESS=Pattern.compile("accepted (?:(tcp|udp):)?(\\S+) \\[([^\\]]+)\\]");

    static final class Request {
        final String id;
        final Core.Node node;
        final JSONObject prefs;
        Request(String id,Core.Node node,JSONObject prefs){this.id=id;this.node=node;this.prefs=prefs;}
    }

    static synchronized void log(String msg){
        if(events.size()==120)events.removeFirst();
        events.addLast(new java.text.SimpleDateFormat("HH:mm:ss",Locale.ROOT).format(new Date())+"  "+msg);
    }
    static synchronized String markdown(){
        StringBuilder text=new StringBuilder("# акимов vpn · Android "+Build.VERSION.RELEASE+"\n\n```text\n");
        for(String line:events)text.append(line).append('\n');
        return text.append("```\n").toString();
    }
    static File access(Context ctx){return new File(ctx.getCacheDir(),"current-access.log");}
    static JSONArray connections(Context ctx){
        JSONArray result=new JSONArray();
        try(RandomAccessFile r=new RandomAccessFile(access(ctx),"r")){
            r.seek(Math.max(0,r.length()-65536));
            String line;ArrayDeque<JSONObject> tail=new ArrayDeque<>();
            while((line=r.readLine())!=null){
                Matcher m=ACCESS.matcher(line);if(!m.find())continue;
                String[] parts=m.group(3).split("\\s+");
                String tag=parts[parts.length-1];
                tail.addFirst(new JSONObject().put("to",m.group(2)).put("network",m.group(1)).put("route",routes.containsKey(tag)?routes.get(tag):tag));
                if(tail.size()>150)tail.removeLast();
            }
            for(JSONObject item:tail)result.put(item);
        }catch(Exception ignored){}
        return result;
    }
    private final Runnable trim=new Runnable(){public void run(){
        if(running!=Tunnel.this)return;
        worker.execute(()->{
            File f=access(Tunnel.this);
            if(f.length()>1048576)try(RandomAccessFile out=new RandomAccessFile(f,"rw")){out.setLength(0);}catch(IOException ignored){}
        });
        handler.postDelayed(this,30000);
    }};
    static void stop(Context c){
        pending=null;
        if(running!=null)c.startService(new Intent(c,Tunnel.class).setAction(STOP));
    }
    public void onCreate(){
        super.onCreate();running=this;
        getSystemService(NotificationManager.class).createNotificationChannel(
            new NotificationChannel("tunnel","VPN",NotificationManager.IMPORTANCE_LOW));
        handler.postDelayed(trim,30000);
    }
    Notification notice(boolean on){
        boolean ru=getSharedPreferences("vpn",0).getString("lang","ru").equals("ru");
        PendingIntent open=PendingIntent.getActivity(this,0,new Intent(this,Main.class),PendingIntent.FLAG_IMMUTABLE);
        PendingIntent stop=PendingIntent.getService(this,1,new Intent(this,Tunnel.class).setAction(STOP),PendingIntent.FLAG_IMMUTABLE);
        return new Notification.Builder(this,"tunnel").setSmallIcon(R.drawable.vpn_status).setContentTitle(getString(R.string.app_name))
            .setContentText(on?(ru?"VPN подключён":"VPN connected"):(ru?"Подключение…":"Connecting…"))
            .setContentIntent(open).setOngoing(true).setOnlyAlertOnce(true)
            .addAction(new Notification.Action.Builder(android.graphics.drawable.Icon.createWithResource(this,R.drawable.disconnect),ru?"Отключить":"Disconnect",stop).build()).build();
    }
    @Override public int onStartCommand(Intent intent,int flags,int startId){
        Request req=pending;
        if(intent==null||STOP.equals(intent.getAction())||req==null){
            pending=null;state="stopping";
            worker.execute(()->{cleanup();state="idle";stopSelfResult(startId);});
            return START_NOT_STICKY;
        }
        startForeground(9,notice(false));
        state="starting";error="";
        worker.execute(()->{
            cleanup();
            if(req!=pending){state="idle";stopSelfResult(startId);return;}
            try{
                if(prepare(this)!=null)throw new IOException();
                Builder b=new Builder().setSession(getString(R.string.app_name)).setMtu(1500)
                    .addAddress("10.111.0.1",30).addAddress("fd11:1234:abcd::1",126)
                    .addRoute("0.0.0.0",0).addRoute("::",0);
                String dns=req.prefs.optString("dns","");
                boolean configured=!dns.isEmpty()||req.node.source.has("dns");
                if(configured)b.addDnsServer("10.111.0.2");
                else b.addDnsServer("1.1.1.1").addDnsServer("1.0.0.1");
                String mode=req.prefs.optString("mode","all");
                JSONArray apps=req.prefs.optJSONArray("apps");
                boolean only=mode.equals("only");
                if(!only)b.addDisallowedApplication(getPackageName());
                int count=0;
                for(int i=0;!mode.equals("all")&&apps!=null&&i<apps.length();i++){
                    String p=apps.getString(i);if(getPackageName().equals(p))continue;
                    try{
                        if(only)b.addAllowedApplication(p);else b.addDisallowedApplication(p);
                        count++;
                    }catch(android.content.pm.PackageManager.NameNotFoundException ignored){}
                }
                if(only&&count==0){error="apps";throw new IOException();}
                String dir=Core.geo(this);
                LibXray.registerDialerController(fd->protect((int)fd));
                tun=b.establish();
                if(tun==null)throw new IOException();
                JSONObject cfg=Core.tunnel(req.node,req.prefs,dir,tun.getFd(),access(this).getPath());
                JSONArray outs=cfg.getJSONArray("outbounds");
                Map<String,String> tags=new HashMap<>();
                for(int i=0;i<outs.length();i++){
                    JSONObject o=outs.getJSONObject(i);
                    String protocol=o.optString("protocol");
                    tags.put(o.optString("tag"),protocol.equals("freedom")?"Direct":protocol.equals("blackhole")?"Block":protocol.equals("dns")?"DNS":"VPN");
                }
                routes=tags;
                Core.call("runXray",new JSONObject().put("xrayJson",cfg.toString()));
                if(req!=pending){cleanup();state="idle";stopSelfResult(startId);return;}
                active=req.id;selected=req.node.key;state="on";log("Xray started · "+mode);
                getSystemService(NotificationManager.class).notify(9,notice(true));
            }catch(Exception|LinkageError ex){
                Fixture.failure(ex.toString());log("VPN start failed · "+ex.getClass().getSimpleName());
                cleanup();if(error.isEmpty())error="start";state="idle";stopSelfResult(startId);
            }
        });
        return START_NOT_STICKY;
    }
    private void cleanup(){
        if(tun!=null){
            try{Core.call("stopXray",new JSONObject());}catch(Exception|LinkageError ignored){}
            try{tun.close();}catch(IOException ignored){}
            tun=null;log("Xray stopped");
        }
        access(this).delete();active="";selected="";
    }
    @Override public void onRevoke(){pending=null;stopSelf();}
    @Override public void onDestroy(){
        handler.removeCallbacks(trim);
        if(running==this)running=null;
        worker.execute(()->{cleanup();if(running==null)state="idle";});
        stopForeground(STOP_FOREGROUND_REMOVE);super.onDestroy();
    }
}

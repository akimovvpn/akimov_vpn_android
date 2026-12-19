package bid.akimov.vpn;

import android.content.*;
import android.content.pm.*;
import android.net.ConnectivityManager;
import android.os.*;
import android.system.OsConstants;
import java.io.*;
import java.net.*;
import java.util.*;
import java.util.regex.*;
import java.util.concurrent.atomic.AtomicBoolean;

// Xray logs the original destination on access, and the sniffed domain on the
// dispatcher line. Join by Xray session id and the full source/destination pair.
// Keep routeOnly enabled: recording a host must never change where we dial.
final class Diagnostics {
    private static final Pattern START=Pattern.compile("\\[(\\d+)\\] .*?processing from (\\S+) to (\\S+)");
    private static final Pattern HOST=Pattern.compile("\\[(\\d+)\\] .*?sniffed domain: ([a-zA-Z0-9._-]{1,253})");
    private static final Pattern ACCEPT=Pattern.compile("from (\\S+) (accepted|rejected) (\\S+)(?: \\[([^\\]]+)\\])?");
    private static final Pattern ADDRESS=Pattern.compile("(?:(tcp|udp):)?\\[?([0-9a-fA-F.:]+)\\]?:(\\d+)");
    private static final Pattern LEVEL=Pattern.compile("\\[(Debug|Info|Warning|Error|Critical)\\]");
    private static final class Flow {
        final String id,key;
        String domain="",pkg="",app="",owner="unknown";
        Flow(String id,String key){this.id=id;this.key=key;}
    }
    private final String session=UUID.randomUUID().toString();
    private final LinkedHashMap<String,Flow> ids=new LinkedHashMap<>();
    private final Map<String,Flow> sockets=new HashMap<>();
    private final Map<Integer,String[]> apps=new HashMap<>();
    private final ConnectivityManager network;
    private final PackageManager pm;
    private final AtomicBoolean queued=new AtomicBoolean();
    private final FileObserver watch;
    private final ArrayList<String> pending=new ArrayList<>();
    private int scheduled;
    private Map<String,String> routes;
    private boolean closed,reported;
    final File access,info;
    private long accessPos,infoPos;

    static void cleanStaleFiles(Context c){
        File[] stale=new File(c.getCacheDir(),"xray").listFiles();
        if(stale!=null)for(File f:stale)if(f.getName().endsWith(".log"))f.delete();
    }
    Diagnostics(Context c){
        network=c.getSystemService(ConnectivityManager.class);
        pm=c.getPackageManager();
        File dir=new File(c.getCacheDir(),"xray");
        dir.mkdirs();
        access=new File(dir,session+"-access.log");info=new File(dir,session+"-info.log");
        watch=new FileObserver(dir.getPath(),FileObserver.MODIFY|FileObserver.CREATE){
            public void onEvent(int event,String path){
                if(path!=null&&path.startsWith(session)&&queued.compareAndSet(false,true))History.post(()->{queued.set(false);drain();});
            }
        };
    }
    void start(Map<String,String> tags){
        routes=tags;
        History.begin(session);
        watch.startWatching();
    }
    void close(){
        watch.stopWatching();
        History.end(session);
        // A new tunnel can start immediately using its own files.
        History.post(()->{
            try{drain();finish(pending.size());}
            finally{closed=true;info.delete();access.delete();}
        });
    }
    private void drain(){
        if(closed)return;
        try{
            infoPos=read(info,infoPos,true);
            accessPos=read(access,accessPos,false);
            if(scheduled==0&&!pending.isEmpty()){
                // Only flush the lines that were already here when this timer started.
                // New arrivals need their own window for the dispatcher log to catch up.
                scheduled=pending.size();
                History.later(this::flushBatch,120);
            }
        }catch(IOException|RuntimeException ex){
            if(!reported){reported=true;History.event("Log reader · "+ex.getClass().getSimpleName());}
        }
    }
    // Read only new bytes. Xray opens its writers with O_APPEND.
    private long read(File file,long pos,boolean general)throws IOException{
        if(file.length()<=pos)return pos;
        try(RandomAccessFile r=new RandomAccessFile(file,"rw")){
            r.seek(pos);
            int size=(int)Math.min(262144,r.length()-pos);
            byte[] data=new byte[size];
            r.readFully(data);
            int start=0;
            for(int i=0;i<size;i++)if(data[i]=='\n'){
                String line=new String(data,start,i-start,"UTF-8").trim();
                if(general)parse(line);
                else pending.add(line);
                start=i+1;
            }
            pos+=start==0&&size==262144?size:start;
            if(pos>=2097152&&pos==r.length()){r.setLength(0);return 0;}
            if(size==262144)History.post(this::drain);
            return pos;
        }
    }
    private void parse(String line){
        Matcher begin=START.matcher(line);
        if(begin.find()){
            String from=begin.group(2),to=begin.group(3);
            Flow f=new Flow(begin.group(1),from+" "+to);
            identify(f,from,to);
            ids.put(f.id,f);sockets.put(f.key,f);
            if(ids.size()>2048)forget(ids.values().iterator().next());
        }else{
            Matcher host=HOST.matcher(line);
            if(host.find()){
                Flow f=ids.get(host.group(1));
                if(f!=null)f.domain=host.group(2);
            }
        }
        Matcher level=LEVEL.matcher(line);
        if(level.find())History.add(History.row("xray",line.substring(level.start())));
    }
    private void forget(Flow f){
        ids.remove(f.id,f);sockets.remove(f.key,f);
    }
    private void flushBatch(){
        if(closed)return;
        // A FileObserver event may still be queued behind this callback.
        drain();
        finish(scheduled);
        scheduled=pending.size();
        if(scheduled>0)History.later(this::flushBatch,120);
    }
    private void finish(int count){
        List<String> batch=pending.subList(0,count);
        for(String line:batch){
            Matcher m=ACCEPT.matcher(line);
            if(!m.find())continue;
            String from=m.group(1),to=m.group(3),tag=m.group(4);
            Flow f=sockets.get(from+" "+to);
            if(f==null){f=new Flow("", "");identify(f,from,to);}
            else forget(f);
            if(tag!=null)tag=tag.replaceFirst("^.*?\\s(?:==>|->|>>)\\s","");
            String route=m.group(2).equals("rejected")?"Block":routes.getOrDefault(tag,"VPN");
            int sep=to.indexOf(':');
            String protocol=sep<0?"":to.substring(0,sep),dest=to.substring(sep+1);
            String owner=f.app.isEmpty()?f.owner:f.app+" "+f.pkg;
            ContentValues row=History.row("flow",owner+" · "+m.group(2)+" "+to+" "+f.domain+" ["+route+"]");
            row.put("network",protocol);row.put("dest",dest);row.put("domain",f.domain);
            row.put("route",route);row.put("owner",f.owner);row.put("app",f.app);row.put("pkg",f.pkg);
            row.put("session",session);
            History.add(row);
        }
        batch.clear();
    }
    private static InetSocketAddress endpoint(Matcher match)throws Exception{
        return new InetSocketAddress(android.net.InetAddresses.parseNumericAddress(match.group(2)),Integer.parseInt(match.group(3)));
    }
    private void identify(Flow flow,String from,String to){
        if(Build.VERSION.SDK_INT<29)return;
        Matcher src=ADDRESS.matcher(from),dst=ADDRESS.matcher(to);
        if(!src.matches()||!dst.matches())return;
        try{
            int protocol="udp".equals(dst.group(1))?OsConstants.IPPROTO_UDP:OsConstants.IPPROTO_TCP;
            int uid=network.getConnectionOwnerUid(protocol,endpoint(src),endpoint(dst));
            if(uid<0)return;
            flow.owner="UID "+uid;
            String[] entry=apps.get(uid);
            if(entry==null){
                String[] packages=pm.getPackagesForUid(uid);
                // Shared UIDs are ambiguous. Never attribute them to the first package.
                if(packages==null||packages.length!=1)entry=new String[]{"",""};
                else{
                    String pkg=packages[0];
                    entry=new String[]{pkg,pm.getApplicationLabel(pm.getApplicationInfo(pkg,0)).toString()};
                }
                apps.put(uid,entry);
            }
            flow.pkg=entry[0];flow.app=entry[1];
        }catch(Exception ignored){/* Closed socket or unavailable package metadata. */}
    }
}

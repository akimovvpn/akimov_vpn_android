package bid.akimov.vpn;

import android.app.Service;
import android.content.*;
import android.os.*;
import java.util.concurrent.*;
import java.io.*;
import java.util.*;
import java.net.*;
import javax.net.ssl.*;
import org.json.*;

// A separate core instance keeps tests independent of the running tunnel.
public final class Probes extends Service {
    private final ExecutorService queue=Executors.newSingleThreadExecutor();
    private final ExecutorService pool=Executors.newFixedThreadPool(6);
    static void start(Context ctx,List<Core.Node> nodes,ResultReceiver cb)throws Exception {
        // Intents cannot contain file descriptors. Send the pipe over the bound Messenger.
        CountDownLatch bound=new CountDownLatch(1);
        Messenger[] endpoint=new Messenger[1];
        ServiceConnection link=new ServiceConnection(){
            public void onServiceConnected(ComponentName n,IBinder binder){endpoint[0]=new Messenger(binder);bound.countDown();}
            public void onServiceDisconnected(ComponentName n){bound.countDown();}
        };
        Context app=ctx.getApplicationContext();
        if(!app.bindService(new Intent(app,Probes.class),link,Context.BIND_AUTO_CREATE))throw new IOException();
        try{
            if(!bound.await(6,TimeUnit.SECONDS)||endpoint[0]==null)throw new IOException();
            CountDownLatch completed=new CountDownLatch(1);
            ResultReceiver receiver=new ResultReceiver(null){
                protected void onReceiveResult(int idx,Bundle data){
                    if(idx==-1)completed.countDown();else cb.send(idx,data);
                }
            };
            ParcelFileDescriptor[] fds=ParcelFileDescriptor.createPipe();
            int batches;
            try(ParcelFileDescriptor input=fds[0]; ParcelFileDescriptor output=fds[1]){
                Message m=Message.obtain();
                m.getData().putParcelable("input",input);
                // Marshal as the framework ResultReceiver. The framework Messenger
                // classloader cannot resolve our anonymous callback subclass.
                Parcel parcel=Parcel.obtain();
                try{
                    receiver.writeToParcel(parcel,0);parcel.setDataPosition(0);
                    m.getData().putParcelable("callback",ResultReceiver.CREATOR.createFromParcel(parcel));
                }finally{parcel.recycle();}
                endpoint[0].send(m);
                batches=write(output,nodes);
            }
            completed.await(16L*batches,TimeUnit.SECONDS);
        }finally{app.unbindService(link);cb.send(-1,Bundle.EMPTY);}
    }
    private static int write(ParcelFileDescriptor output,List<Core.Node> nodes)throws Exception {
        try(DataOutputStream out=new DataOutputStream(new ParcelFileDescriptor.AutoCloseOutputStream(output))){
            int batches=0;
            for(int pos=0;pos<nodes.size();){
                // A balancer needs its own core so selectors and outbound tags stay intact.
                int end=pos+1;
                if(!nodes.get(pos).balanced)
                    while(end<nodes.size()&&end-pos<6&&!nodes.get(end).balanced)end++;
                out.writeInt(end-pos);
                out.writeBoolean(nodes.get(pos).balanced);
                while(pos<end){
                    Core.Node n=nodes.get(pos++);
                    JSONObject item=n.balanced?Core.profile(n,new JSONObject()):n.source.getJSONArray("outbounds").getJSONObject(n.index);
                    byte[] bytes=item.toString().getBytes("UTF-8");
                    out.writeInt(bytes.length);out.write(bytes);
                }
                batches++;
            }
            out.writeInt(0);
            return batches;
        }
    }
    private final Messenger binder=new Messenger(new Handler(Looper.getMainLooper(),m->{
        Bundle message=m.getData();
        ResultReceiver cb=message.getParcelable("callback");
        ParcelFileDescriptor input=message.getParcelable("input");
        queue.execute(()->{
            try(DataInputStream data=new DataInputStream(new ParcelFileDescriptor.AutoCloseInputStream(input))){
                int pos=0,count;
                while((count=data.readInt())>0){
                    boolean balanced=data.readBoolean();
                    List<JSONObject> group=new ArrayList<>();
                    for(int i=0;i<count;i++){
                        byte[] bytes=new byte[data.readInt()];data.readFully(bytes);
                        group.add(new JSONObject(new String(bytes,"UTF-8")));
                    }
                    try{batch(group,balanced,pos,cb);}catch(Exception e){Fixture.failure(e.toString());}
                    pos+=count;
                }
            }catch(Exception|LinkageError ex){Fixture.failure(ex.toString());}
            finally{cb.send(-1,Bundle.EMPTY);}
        });
        return true;
    }));
    public IBinder onBind(Intent intent){return binder.getBinder();}
    private void batch(List<JSONObject> group,boolean balanced,int offset,ResultReceiver cb)throws Exception{
        String password=UUID.randomUUID().toString();
        JSONArray outs=new JSONArray(),ins=new JSONArray(),rules=new JSONArray();
        JSONArray ports=((JSONObject)Core.call("getFreePorts",new JSONObject().put("count",group.size()))).getJSONArray("ports");
        for(int i=0;i<group.size();i++){
            String tag=balanced?"tun-in":"p"+i;
            if(!balanced)outs.put(group.get(i).put("tag",tag));
            JSONObject account=new JSONObject().put("user","probe").put("pass",password);
            ins.put(Core.outbound("http",tag).put("listen","127.0.0.1").put("port",ports.getInt(i))
                .put("settings",new JSONObject().put("accounts",new JSONArray().put(account))));
            if(!balanced)rules.put(new JSONObject().put("type","field").put("inboundTag",new JSONArray().put(tag)).put("outboundTag",tag));
        }
        JSONObject config=balanced?group.get(0):new JSONObject().put("outbounds",outs).put("routing",new JSONObject().put("rules",rules));
        if(balanced)config.put("env",new JSONObject().put("xray.location.asset",Core.geo(this)));
        config.put("inbounds",ins).put("log",new JSONObject().put("loglevel","none"));
        try{
            Core.call("runXray",new JSONObject().put("xrayJson",config.toString()));
            CountDownLatch done=new CountDownLatch(group.size());
            for(int i=0;i<group.size();i++){
                final int idx=i+offset,port=ports.getInt(i);
                pool.execute(()->{
                    Bundle res=new Bundle();int ms=-1;
                    try{ms=measure(port,password);}catch(Exception e){Fixture.failure(e.getClass().getName());}
                    res.putInt("ms",ms);cb.send(idx,res);done.countDown();
                });
            }
            done.await(14,TimeUnit.SECONDS);
        }finally{Core.call("stopXray",new JSONObject());}
    }
    private static void headers(InputStream in,int status)throws IOException{
        ByteArrayOutputStream b=new ByteArrayOutputStream();int end=0;
        while(b.size()<16384){
            int c=in.read();if(c<0)break;
            b.write(c);end=(end<<8)|c;
            if(end==0x0d0a0d0a){
                String lines=b.toString("US-ASCII");
                if(!lines.startsWith("HTTP/1.")||!lines.substring(8).startsWith(" "+status))throw new IOException();
                return;
            }
        }
        throw new IOException();
    }
    static int measure(int port,String pass)throws Exception{
        String host="connectivitycheck.gstatic.com";
        try(Socket socket=new Socket()){
            socket.connect(new InetSocketAddress("127.0.0.1",port),1200);socket.setSoTimeout(3500);
            String auth=Base64.getEncoder().encodeToString(("probe:"+pass).getBytes("UTF-8"));
            socket.getOutputStream().write(("CONNECT "+host+":443 HTTP/1.1\r\nHost: "+host+":443\r\nProxy-Authorization: Basic "+auth+"\r\n\r\n").getBytes("US-ASCII"));
            headers(socket.getInputStream(),200);
            SSLSocketFactory factory=(SSLSocketFactory)SSLSocketFactory.getDefault();
            try(SSLSocket tls=(SSLSocket)factory.createSocket(socket,host,443,true)){
                SSLParameters params=tls.getSSLParameters();params.setEndpointIdentificationAlgorithm("HTTPS");tls.setSSLParameters(params);
                tls.setSoTimeout(3000);tls.startHandshake();
                byte[] get=("GET /generate_204 HTTP/1.1\r\nHost: "+host+"\r\nConnection: keep-alive\r\n\r\n").getBytes("US-ASCII");
                long start=0;
                for(int i=0;i<2;i++){
                    start=System.nanoTime();tls.getOutputStream().write(get);tls.getOutputStream().flush();
                    headers(tls.getInputStream(),204);
                }
                return (int)Math.max(1,(System.nanoTime()-start)/1000000);
            }
        }
    }
    @Override public void onDestroy(){queue.shutdown();pool.shutdown();super.onDestroy();}
}

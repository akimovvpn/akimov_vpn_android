package bid.akimov.vpn;

import android.app.*;
import android.content.*;
import android.content.pm.*;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.drawable.Drawable;
import android.net.*;
import android.os.*;
import android.provider.Settings;
import android.view.*;
import android.webkit.*;
import android.widget.Toast;
import java.io.*;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.*;
import org.json.*;

public final class Main extends Activity {
    private static final String ORIGIN="https://akimov.bid";
    private static final String REPO="akimovvpn/akimov_vpn_android";
    private String announcement="";
    private volatile String updateVersion="";
    private WebView web;
    private SharedPreferences prefs;
    private final ExecutorService io=Executors.newFixedThreadPool(3);
    private final Handler ui=new Handler(Looper.getMainLooper());
    private volatile List<Core.Node> nodes=Collections.emptyList();
    private volatile String owner="",loading="",loadError="",update="",deep="";
    private volatile int[] latency=new int[0];
    private volatile boolean probing;
    private String probeTarget="";
    private final AtomicInteger generation=new AtomicInteger();
    private volatile Tunnel.Request asking;
    private int safeTop,safeBottom;
    private boolean typing;
    private String version="";
    private String lastSnapshot="";
    private List<Object> lastState;
    private ValueCallback<Uri[]> chooser;

    @Override public void onCreate(Bundle b){
        super.onCreate(b);
        prefs=getSharedPreferences("vpn",0);
        History.init(this);
        try{version=getPackageManager().getPackageInfo(getPackageName(),0).versionName;}catch(PackageManager.NameNotFoundException ignored){}
        link(getIntent());
        web=new WebView(this);
        web.setBackgroundColor(Color.rgb(9,10,9));
        Window window=getWindow();
        window.setStatusBarColor(Color.TRANSPARENT);
        window.setNavigationBarColor(Color.TRANSPARENT);
        window.setNavigationBarDividerColor(Color.TRANSPARENT);
        if(Build.VERSION.SDK_INT>=29){
            window.setStatusBarContrastEnforced(false);
            window.setNavigationBarContrastEnforced(false);
        }
        if(Build.VERSION.SDK_INT>=30)window.setDecorFitsSystemWindows(false);
        else window.getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_LAYOUT_STABLE |
            View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION);
        android.widget.FrameLayout frame=new android.widget.FrameLayout(this);
        frame.addView(web);
        frame.setOnApplyWindowInsetsListener((v,in)->{
            // Let the cabinet paint under both bars. Only the keyboard should resize the viewport.
            int bottom=in.getSystemWindowInsetBottom();
            int keyboard=Build.VERSION.SDK_INT>=30?in.getInsets(WindowInsets.Type.ime()).bottom:
                (bottom>in.getStableInsetBottom()?bottom:0);
            v.setPadding(in.getSystemWindowInsetLeft(),0,in.getSystemWindowInsetRight(),keyboard);
            safeTop=in.getSystemWindowInsetTop();
            typing=keyboard>0;
            safeBottom=typing?0:bottom;
            applyInsets();
            return in.consumeSystemWindowInsets();
        });
        setContentView(frame);
        WebSettings s=web.getSettings();
        s.setJavaScriptEnabled(true);s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);s.setAllowContentAccess(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        s.setSupportMultipleWindows(false);
        CookieManager.getInstance().setAcceptThirdPartyCookies(web,false);
        web.addJavascriptInterface(new Bridge(),"Akimov");
        if(Fixture.enabled)WebView.setWebContentsDebuggingEnabled(true);
        web.setWebChromeClient(new WebChromeClient(){
            public boolean onShowFileChooser(WebView w,ValueCallback<Uri[]> c,FileChooserParams p){
                if(chooser!=null)chooser.onReceiveValue(null);
                chooser=c;
                Intent i=new Intent(Intent.ACTION_OPEN_DOCUMENT).setType("image/*").addCategory(Intent.CATEGORY_OPENABLE);
                try{startActivityForResult(i,5);}catch(Exception e){chooser=null;c.onReceiveValue(null);}
                return true;
            }
        });
        web.setWebViewClient(new WebViewClient(){
            public void onPageFinished(WebView w,String url){applyInsets();}
            public boolean shouldOverrideUrlLoading(WebView w,WebResourceRequest req){
                if(req.isForMainFrame())external(req.getUrl());
                return true;
            }
            public WebResourceResponse shouldInterceptRequest(WebView w,WebResourceRequest req){
                Uri uri=req.getUrl();
                String path=uri.getPath();
                if(!"https".equals(uri.getScheme())||!"akimov.bid".equals(uri.getAuthority())||path==null||path.contains(".."))return denied();
                if(!req.isForMainFrame()&&path.startsWith("/api/v1/"))return Fixture.enabled?denied():null;
                if(!req.isForMainFrame()&&path.equals("/vpn-history")){
                    try{
                        byte[] json=History.page(uri).toString().getBytes("UTF-8");
                        return new WebResourceResponse("application/json","UTF-8",200,"OK",
                            Collections.singletonMap("Cache-Control","no-store"),new ByteArrayInputStream(json));
                    }catch(Exception ex){return denied();}
                }
                if(!req.isForMainFrame()&&path.matches("/app-icon/[a-zA-Z0-9_.]+"))return appIcon(path.substring(10));
                if(req.isForMainFrame())path="/index.html";
                if(!path.matches("/[\\w/.-]+"))return denied();
                String mime=path.endsWith(".js")?"application/javascript":path.endsWith(".css")?"text/css":
                    path.endsWith(".svg")?"image/svg+xml":path.endsWith(".woff2")?"font/woff2":path.endsWith(".ttf")?"font/ttf":
                    path.endsWith(".html")?"text/html":"image/png";
                try{
                    Map<String,String> h=new HashMap<>();
                    h.put("Cache-Control","no-store");h.put("X-Content-Type-Options","nosniff");
                    h.put("Content-Security-Policy","default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self' data:; img-src 'self' data: blob:; connect-src 'self'; frame-src 'none'; base-uri 'none'; form-action 'none'");
                    return new WebResourceResponse(mime,"UTF-8",200,"OK",h,getAssets().open("www"+path));
                }catch(IOException e){return denied();}
            }
        });
        web.loadUrl(ORIGIN+"/");
        if(prefs.getBoolean("auto",false))checkUpdate();
    }
    // Resolve only the icons requested by visible rows, off the UI thread.
    private WebResourceResponse appIcon(String pkg){
        try{
            Drawable icon=getPackageManager().getApplicationIcon(pkg);
            Bitmap image=Bitmap.createBitmap(96,96,Bitmap.Config.ARGB_8888);
            icon.setBounds(0,0,96,96);
            icon.draw(new Canvas(image));
            ByteArrayOutputStream bytes=new ByteArrayOutputStream();
            image.compress(Bitmap.CompressFormat.PNG,100,bytes);
            return new WebResourceResponse("image/png",null,new ByteArrayInputStream(bytes.toByteArray()));
        }catch(Exception e){return denied();}
    }
    private void applyInsets(){
        web.evaluateJavascript("document.documentElement?.toggleAttribute('data-ime',"+typing+");"+
            "document.documentElement?.style.setProperty('--safe-top',"+safeTop+"/devicePixelRatio+'px');"+
            "document.documentElement?.style.setProperty('--safe-bottom',"+safeBottom+"/devicePixelRatio+'px')",null);
    }
    private WebResourceResponse denied(){
        return new WebResourceResponse("text/plain","UTF-8",403,"Unavailable",Collections.emptyMap(),new ByteArrayInputStream(new byte[0]));
    }
    private void external(Uri uri){
        if(!"https".equals(uri.getScheme())&&!"tg".equals(uri.getScheme()))return;
        try{startActivity(new Intent(Intent.ACTION_VIEW,uri).addCategory(Intent.CATEGORY_BROWSABLE));}
        catch(ActivityNotFoundException e){Toast.makeText(this,"No browser / Нет браузера",Toast.LENGTH_SHORT).show();}
    }
    @Override protected void onNewIntent(Intent i){super.onNewIntent(i);link(i);}
    private void link(Intent i){
        Uri u=i.getData();if(u==null)return;
        String raw=u.toString();
        if(raw.matches("akimov://(profile|home)/?"))deep=u.getHost();
        else if(raw.matches("(akimov://subscription/|https://akimov\\.bid/app/subscription/)[1-9][0-9]{0,15}"))deep=u.getLastPathSegment();
        else if(raw.startsWith("akimovvpn://oauth/callback?")&&raw.length()<16384)deep=raw;
    }
    @Override public void onBackPressed(){
        web.evaluateJavascript("window.androidBack?.()===true",handled->{
            if(!"true".equals(handled))moveTaskToBack(true);
        });
    }
    @Override protected void onDestroy(){
        generation.incrementAndGet();io.shutdownNow();
        if(chooser!=null)chooser.onReceiveValue(null);
        web.removeJavascriptInterface("Akimov");web.destroy();super.onDestroy();
    }
    private void connect(Tunnel.Request req){
        if(!req.id.equals(owner)||!nodes.contains(req.node))return;
        try{
            Intent permission=VpnService.prepare(this);
            if(permission!=null){asking=req;startActivityForResult(permission,3);return;}
            Tunnel.pending=req;Tunnel.state="starting";Tunnel.error="";
            startForegroundService(new Intent(this,Tunnel.class));
            if(Build.VERSION.SDK_INT>=33&&checkSelfPermission("android.permission.POST_NOTIFICATIONS")!=PackageManager.PERMISSION_GRANTED&&!prefs.contains("asked")){
                prefs.edit().putBoolean("asked",true).apply();
                requestPermissions(new String[]{"android.permission.POST_NOTIFICATIONS"},7);
            }
        }catch(Exception e){asking=null;Tunnel.state="idle";Tunnel.error="permission";}
    }
    @Override public void onActivityResult(int request,int result,Intent data){
        super.onActivityResult(request,result,data);
        if(request==3){
            Tunnel.Request r=asking;asking=null;
            if(result==RESULT_OK&&r!=null)connect(r);else{Tunnel.error="permission";History.event("VPN permission denied");}
        }else if(request==4){
            if(result==RESULT_OK&&data!=null&&data.getData()!=null){
                Uri dst=data.getData();
                io.execute(()->{
                    try(OutputStream o=getContentResolver().openOutputStream(dst,"wt")){History.export(o);}
                    catch(Exception e){Tunnel.error="save";History.event("Export failed");}
                });
            }
        }else if(request==5&&chooser!=null){
            Uri uri=data==null?null:data.getData();
            chooser.onReceiveValue(result==RESULT_OK&&uri!=null&&"content".equals(uri.getScheme())?new Uri[]{uri}:null);
            chooser=null;
        }
    }
    private void checkUpdate(){
        if("checking".equals(update))return;
        update="checking";
        io.execute(()->{
            try{
                // The latest stable endpoint omits beta releases.
                long best=getPackageManager().getPackageInfo(getPackageName(),0).getLongVersionCode();
                JSONArray releases=Fixture.enabled?Fixture.releases(best):
                    new JSONArray(Core.fetch(this,"https://api.github.com/repos/"+REPO+"/releases?per_page=30",false).body);
                String latest="";
                for(int i=0;i<releases.length();i++){
                    JSONObject r=releases.getJSONObject(i);
                    String tag=r.optString("tag_name");
                    if(r.optBoolean("draft")||!tag.matches("(0|[1-9][0-9]{0,3})(\\.(0|[1-9][0-9]{0,2})){2}"))continue;
                    String[] parts=tag.split("\\.");
                    int major=Integer.parseInt(parts[0]);
                    if(major>2099)continue;
                    long code=major*1000000L+Integer.parseInt(parts[1])*1000L+Integer.parseInt(parts[2]);
                    if(code<=best)continue;
                    String apk="akimov-vpn-"+tag+".apk";
                    JSONArray assets=r.getJSONArray("assets");
                    for(int j=0;j<assets.length();j++)if(apk.equals(assets.getJSONObject(j).optString("name"))){
                        best=code;
                        latest=tag;
                    }
                }
                updateVersion=latest;
                update=latest.isEmpty()?"current":"available";
            }catch(Exception e){Fixture.failure(e.toString());update="unavailable";}
        });
    }
    private synchronized void reset(){
        generation.incrementAndGet();owner="";announcement="";loading="";loadError="";nodes=Collections.emptyList();latency=new int[0];probing=false;
    }
    private synchronized void load(String id,String url){
        if(!id.equals(owner))reset();
        int epoch=generation.incrementAndGet();loading=id;loadError="";probing=false;
        io.execute(()->{
            try{
                Core.Subscription next=Core.subscription(this,url);
                synchronized(Main.this){
                    if(generation.get()!=epoch)return;
                    owner=id;nodes=next.nodes;announcement=next.announcement;latency=new int[nodes.size()];loading="";
                    History.event("Subscription refreshed · "+nodes.size());
                }
            }catch(Exception|LinkageError e){
                synchronized(Main.this){
                    if(generation.get()!=epoch)return;
                    loading="";loadError=id;History.event("Refresh failed · "+e.getClass().getSimpleName());
                }
            }
        });
    }
    // The probe service returns indices relative to the batch we passed it.
    private synchronized void ping(String subscription,String key){
        if(probing||!owner.equals(subscription)||!loading.isEmpty()||nodes.isEmpty()||key==null)return;
        int first=0;
        if(!key.isEmpty()){
            while(first<nodes.size()&&!nodes.get(first).key.equals(key))first++;
            if(first==nodes.size())return;
        }
        final int offset=first,epoch=generation.get();
        List<Core.Node> list=key.isEmpty()?nodes:Collections.singletonList(nodes.get(offset));
        Arrays.fill(latency,offset,offset+list.size(),0);
        lastState=null;
        probeTarget=key;
        probing=true;
        ResultReceiver cb=new ResultReceiver(ui){
            protected void onReceiveResult(int idx,Bundle data){
                synchronized(Main.this){
                    if(generation.get()!=epoch||!probing)return;
                    if(idx==-1){
                        probing=false;
                        for(int i=offset;i<offset+list.size();i++)if(latency[i]==0)latency[i]=-1;
                    }else if(idx>=0&&idx<list.size())latency[offset+idx]=data.getInt("ms");
                }
            }
        };
        io.execute(()->{try{Probes.start(this,list,cb);}catch(Exception e){Fixture.failure(e.toString());cb.send(-1,Bundle.EMPTY);}});
    }
    private synchronized String snapshot()throws Exception{
        String state=asking!=null?"starting":Tunnel.state,active=Tunnel.active,selected=Tunnel.selected,error=Tunnel.error;
        String checked=update,latest="available".equals(checked)?updateVersion:"";
        boolean auto=prefs.getBoolean("auto",false);
        List<Object> key=Arrays.asList(state,active,selected,error,checked,latest,auto,generation.get(),owner,loading,loadError);
        if(!probing&&key.equals(lastState))return lastSnapshot;
        JSONArray list=new JSONArray();
        for(int i=0;i<nodes.size();i++){
            Core.Node node=nodes.get(i);
            boolean pending=probing&&latency[i]==0&&(probeTarget.isEmpty()||node.key.equals(probeTarget));
            list.put(node.info().put("ms",latency[i]).put("pending",pending));
        }
        String raw=new JSONObject().put("state",state).put("active",active).put("selected",selected)
            .put("error",error).put("nodes",list).put("owner",owner).put("announcement",announcement).put("loading",loading)
            .put("version",version).put("failed",loadError).put("pinging",probing).put("update",checked).put("updateVersion",latest).put("auto",auto).toString();
        lastState=probing?null:key;
        return lastSnapshot=raw;
    }
    public final class Bridge {
        private String delivered;
        @JavascriptInterface public void barIcons(boolean darkTop,boolean darkBottom){
            ui.post(()->{
                if(isDestroyed())return;
                Window window=getWindow();
                if(Build.VERSION.SDK_INT>=30){
                    int top=WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS;
                    int bottom=WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
                    window.getInsetsController().setSystemBarsAppearance((darkTop?top:0)|(darkBottom?bottom:0),top|bottom);
                }else{
                    View decor=window.getDecorView();
                    int top=View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR,bottom=View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
                    decor.setSystemUiVisibility((decor.getSystemUiVisibility()&~(top|bottom))|(darkTop?top:0)|(darkBottom?bottom:0));
                }
            });
        }
        @JavascriptInterface public String snapshot(){try{return Main.this.snapshot();}catch(Exception e){return "{}";}}
        @JavascriptInterface public String poll(){
            String value=snapshot();
            if(value==delivered&&deep.isEmpty())return "";
            delivered=value;
            return value;
        }
        @JavascriptInterface public String takeLink(){String d=deep;deep="";return d;}
        @JavascriptInterface public void open(String url){ui.post(()->external(Uri.parse(url)));}
        @JavascriptInterface public void removedDevice(String id,String hwid){
            if(Tunnel.active.endsWith(":"+id)&&hwid.equals(Settings.Secure.getString(getContentResolver(),Settings.Secure.ANDROID_ID))){
                reset();stop();
            }
        }
        @JavascriptInterface public void clearError(){Tunnel.error="";}
        @JavascriptInterface public void stop(){ui.post(()->{asking=null;Tunnel.stop(Main.this);});}
        @JavascriptInterface public void logout(){reset();ui.post(()->{asking=null;Tunnel.stop(Main.this);Tunnel.worker.execute(History::clear);});}
        @JavascriptInterface public void refresh(String id,String url){
            if(id.matches("-?[0-9]+:[1-9][0-9]*")&&url.startsWith("https://"))load(id,url);
        }
        @JavascriptInterface public void ping(String subscription,String key){Main.this.ping(subscription,key);}
        @JavascriptInterface public void start(String id,String key,String config,String lang){
            try{
                for(Core.Node n:nodes)if(id.equals(owner)&&n.key.equals(key)){
                    Tunnel.Request req=new Tunnel.Request(id,n,new JSONObject(config));
                    prefs.edit().putString("lang",lang).apply();
                    ui.post(()->connect(req));return;
                }
            }catch(Exception ignored){}
            Tunnel.error="start";
        }
        @JavascriptInterface public String applications(){
            JSONArray arr=new JSONArray();
            PackageManager pm=getPackageManager();
            Set<String> seen=new HashSet<>();
            for(ResolveInfo info:pm.queryIntentActivities(new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER),0)){
                String name=info.activityInfo.packageName;
                if(name.equals(getPackageName())||!seen.add(name))continue;
                try{arr.put(new JSONObject().put("id",name).put("name",info.loadLabel(pm).toString()));}catch(JSONException ignored){}
            }
            return arr.toString();
        }
        @JavascriptInterface public void clearHistory(){History.clear();}
        @JavascriptInterface public void save(){ui.post(()->{
            try{startActivityForResult(new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                .setType("text/markdown").putExtra(Intent.EXTRA_TITLE,"akimov-vpn.md"),4);}
            catch(ActivityNotFoundException e){Tunnel.error="save";}
        });}
        @JavascriptInterface public void updates(boolean enabled){prefs.edit().putBoolean("auto",enabled).apply();}
        @JavascriptInterface public void check(){checkUpdate();}
        @JavascriptInterface public void download(){
            if(!"available".equals(update))return;
            String tag=updateVersion;
            if(!tag.isEmpty())open("https://github.com/"+REPO+"/releases/download/"+tag+"/akimov-vpn-"+tag+".apk");
        }
    }
}

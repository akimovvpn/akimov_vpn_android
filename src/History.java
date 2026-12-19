package bid.akimov.vpn;

import android.content.*;
import android.database.Cursor;
import android.database.sqlite.*;
import android.net.Uri;
import android.os.*;
import java.util.*;
import java.io.*;
import java.util.regex.*;
import org.json.*;

// One writer. Neither the tunnel thread nor the UI waits on SQLite or log rotation.
final class History extends SQLiteOpenHelper {
    private static volatile History db;
    private static volatile String session="";
    private static final java.util.concurrent.atomic.AtomicLong revision=new java.util.concurrent.atomic.AtomicLong();
    private static volatile boolean failed;
    private static final Handler writer;
    static {
        HandlerThread thread=new HandlerThread("VPN history",android.os.Process.THREAD_PRIORITY_BACKGROUND);
        thread.start();
        writer=new Handler(thread.getLooper());
    }
    static synchronized void init(Context c){
        if(db==null){
            db=new History(c.getApplicationContext());
            db.setWriteAheadLoggingEnabled(true);
            new File(c.getCacheDir(),"current-access.log").delete();
            Diagnostics.cleanStaleFiles(c);
            event("Android "+Build.VERSION.RELEASE+" · app started");
        }
    }
    private History(Context c){super(c,"diagnostics.db",null,1);}
    public void onCreate(SQLiteDatabase d){
        d.execSQL("CREATE TABLE entries(id INTEGER PRIMARY KEY AUTOINCREMENT,kind TEXT,stamp INTEGER,session TEXT,"+
            "message TEXT,network TEXT,dest TEXT,domain TEXT,route TEXT,owner TEXT,app TEXT,pkg TEXT)");
        d.execSQL("CREATE INDEX by_kind ON entries(kind,id)");
        d.execSQL("CREATE INDEX by_session ON entries(session,kind,id)");
    }
    public void onUpgrade(SQLiteDatabase d,int old,int next){throw new IllegalStateException();}

    // Avoid persisting links, credentials, config dumps and account identifiers.
    private static final Pattern SECRET=Pattern.compile("(?i)\\S*://\\S+|\\S+@\\S+|\\b[\\da-f]{8}-(?:[\\da-f]{4}-){3}[\\da-f]{12}\\b|[\\w+/_=-]{32,}|(?:password|authorization|cookie|secret|token|key|uuid|email)\\s*[:=].*|[\\r\\n\\x60{}].*");
    static String clean(String line){
        return SECRET.matcher(line.substring(0,Math.min(600,line.length()))).replaceAll("[redacted]");
    }
    static ContentValues row(String kind,String message){
        ContentValues v=new ContentValues();
        v.put("kind",kind);v.put("message",clean(message));v.put("stamp",System.currentTimeMillis());
        return v;
    }
    static void startupFailure(String message){
        // Configuration parse errors can echo an entire subscription. Keep only the reason.
        String reason="configuration rejected";
        String lower=message.toLowerCase(Locale.ROOT);
        for(String hint:new String[]{"permission denied","address already in use","no such file","failed to load geosite",
            "failed to load geoip","invalid port","unknown protocol","unsupported","invalid uuid","invalid address",
            "failed to build routing","failed to build outbound","failed to initialize","failed to listen","invalid character"}){
            if(lower.contains(hint)){reason=hint;break;}
        }
        ContentValues v=row("xray","[Error] runXray · "+reason);
        writer.post(()->add(v));
    }
    static void event(String msg){
        ContentValues v=row("vpn",msg);
        writer.post(()->add(v));
    }
    static void begin(String id){session=id;revision.incrementAndGet();}
    static void end(String id){if(id.equals(session)){session="";revision.incrementAndGet();}}
    private static final ArrayList<ContentValues> queue=new ArrayList<>();
    static void add(ContentValues v){
        if(queue.isEmpty())writer.postDelayed(FLUSH,180);
        queue.add(v);
        if(queue.size()>=256){writer.removeCallbacks(FLUSH);FLUSH.run();}
    }
    private static int written=256;
    private static final Runnable FLUSH=()->{
        if(queue.isEmpty())return;
        try{
            SQLiteDatabase d=db.getWritableDatabase();
            d.beginTransactionNonExclusive();
            try{
                for(ContentValues item:queue)d.insertOrThrow("entries",null,item);
                written+=queue.size();
                if(written>=256){
                    for(String kind:new String[]{"vpn","xray","flow"}){
                        int limit=kind.equals("vpn")?500:kind.equals("flow")?10000:5000;
                        d.execSQL("DELETE FROM entries WHERE kind=? AND id<=(SELECT id FROM entries WHERE kind=? ORDER BY id DESC LIMIT 1 OFFSET "+limit+")",new Object[]{kind,kind});
                    }
                    written=0;
                }
                d.setTransactionSuccessful();
            }finally{d.endTransaction();}
            failed=false;
        }catch(SQLiteException ex){failed=true;}
        finally{queue.clear();revision.incrementAndGet();}
    };
    static void clear(){
        writer.post(()->{
            queue.clear();
            try{db.getWritableDatabase().delete("entries",null,null);failed=false;}
            catch(SQLiteException ex){failed=true;}
            revision.incrementAndGet();
        });
    }
    static void post(Runnable work){writer.post(work);}
    static void later(Runnable work,long ms){writer.postDelayed(work,ms);}

    // Called only by the local WebView request interceptor on its own thread.
    static JSONObject page(Uri u)throws Exception{
        long rev=revision.get();
        JSONObject result=new JSONObject().put("revision",rev).put("failed",failed);
        if(Long.toString(rev).equals(u.getQueryParameter("since")))return result;
        String kind=u.getQueryParameter("kind");
        boolean apps="apps".equals(kind),live=apps||"live".equals(kind);
        if(!live&&!"flow".equals(kind)&&!"xray".equals(kind)&&!"vpn".equals(kind))throw new IllegalArgumentException();
        String where="kind=?";
        ArrayList<String> args=new ArrayList<>();
        args.add(live?"flow":kind);
        if(live){
            where+=" AND session=?";args.add(session);
            if(!apps){where+=" AND owner=?";args.add(u.getQueryParameter("owner"));}
        }
        String route=u.getQueryParameter("route"),search=u.getQueryParameter("q"),before=u.getQueryParameter("before");
        if(route!=null&&!route.isEmpty()){where+=" AND route=?";args.add(route);}
        if(search!=null&&!search.isEmpty()){
            where+=" AND instr(lower(message),lower(?))>0";args.add(search);
        }
        if(before!=null&&!before.isEmpty()&&!apps){where+=" AND id<?";args.add(before);}
        String fields=apps?"max(id) AS id,owner,app,pkg,count(*) AS total":
            "id,stamp,message,network,dest AS 'to',domain,route,owner,app,pkg";
        String sql="SELECT "+fields+" FROM entries WHERE "+where+(apps?" GROUP BY owner":"")+" ORDER BY id DESC"+(apps?"":" LIMIT 81");
        JSONArray rows=new JSONArray();
        try(Cursor c=db.getReadableDatabase().rawQuery(sql,args.toArray(new String[0]))){
            while(c.moveToNext()){
                if(!apps&&rows.length()==80){result.put("more",true);break;}
                JSONObject item=new JSONObject();
                for(int i=0;i<c.getColumnCount();i++)if(!c.isNull(i))item.put(c.getColumnName(i),c.getString(i));
                rows.put(item);
            }
        }
        return result.put("rows",rows);
    }
    static void export(OutputStream output)throws IOException{
        java.text.SimpleDateFormat time=new java.text.SimpleDateFormat("yyyy-MM-dd HH:mm:ss.SSS",Locale.ROOT);
        try(Writer out=new BufferedWriter(new OutputStreamWriter(output,"UTF-8"));
            Cursor c=db.getReadableDatabase().rawQuery("SELECT stamp,kind,message FROM entries ORDER BY id",null)){
            out.write("# akimov vpn · Android "+Build.VERSION.RELEASE+"\n\n~~~text\n");
            while(c.moveToNext())out.write(time.format(new Date(c.getLong(0)))+" ["+c.getString(1)+"] "+c.getString(2)+"\n");
            out.write("~~~\n");
        }
    }
}

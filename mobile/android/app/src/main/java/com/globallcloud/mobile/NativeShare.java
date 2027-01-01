package com.globallcloud.mobile;

import android.app.AlertDialog;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.ClipData;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.net.Uri;
import android.os.Build;
import android.util.Base64;
import android.webkit.WebMessage;
import android.webkit.WebMessagePort;
import android.webkit.WebView;
import org.json.JSONObject;
import java.io.ByteArrayOutputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.UUID;

/** A bounded send-only channel to the OS chooser. It has no file read commands
 * and no access to login data or contacts. Each navigation drops the port. */
final class NativeShare {
    private static final int LIMIT=48*1024*1024;
    private static final int PICK_APP=605;
    private final PortalActivity host;
    private final PortalPrint printer;
    private ByteArrayOutputStream document;
    private int printSize;
    private WebView source;
    private final ArrayList<Uri> items=new ArrayList<>();
    private WebMessagePort channel;
    private int count=-1,total,left;
    private String text="",mime,expected,action;
    private FileOutputStream out;
    private AlertDialog confirmation;
    private boolean presenting,registered;
    private final BroadcastReceiver selected=new BroadcastReceiver(){
        @Override public void onReceive(Context ctx,Intent intent) {
            if (presenting && action!=null && action.equals(intent.getAction())) end("ok");
        }
    };
    NativeShare(PortalActivity host) { this.host=host; printer=new PortalPrint(host); }

    void attach(WebView view) {
        if (channel!=null) return;
        try (InputStream input=host.getAssets().open("share.js")) {
            ByteArrayOutputStream buffer=new ByteArrayOutputStream();
            byte[] chunk=new byte[4096];
            int n;
            while ((n=input.read(chunk))!=-1) buffer.write(chunk,0,n);
            WebMessagePort[] ports=view.createWebMessageChannel();
            source=view;
            channel=ports[0];
            channel.setWebMessageCallback(new WebMessagePort.WebMessageCallback(){
                @Override public void onMessage(WebMessagePort port,WebMessage message){
                    if (port!=channel || presenting) return;
                    try {
                        if (!host.activeOrigin()) throw new IOException();
                        String data=message.getData();
                        if (data==null || data.length()>68000) throw new IOException();
                        if (receive(new JSONObject(data))) answer("ok");
                    } catch (Exception invalid) { end("error"); }
                }
            });
            String js=new String(buffer.toByteArray(),StandardCharsets.UTF_8);
            view.evaluateJavascript(js,result->{
                if (channel==ports[0] && host.trustedPage())
                    view.postWebMessage(new WebMessage("gc.share.1",new WebMessagePort[]{ports[1]}),Uri.parse(AppScreen.BASE));
            });
        } catch (Exception unavailable) { disconnect(); }
    }

    // Only the foreground, first-party message port above calls this in the app.
    boolean receive(JSONObject data) throws Exception {
        String op=data.getString("op");
        if ("reset".equals(op)) { clear(false); return true; }
        if ("printBegin".equals(op)) {
            if (!(host instanceof PortalActivity.Staff) || count!=-1 || document!=null) throw new IOException();
            printSize=data.getInt("size");
            if (printSize<=0 || printSize>PortalPrint.LIMIT) throw new IOException();
            document=new ByteArrayOutputStream(printSize);
            return true;
        }
        if ("printBytes".equals(op)) {
            if (document==null) throw new IOException();
            byte[] bytes=Base64.decode(data.getString("payload"),Base64.NO_WRAP);
            if (bytes.length<1 || bytes.length>49152 || bytes.length>printSize-document.size()) throw new IOException();
            document.write(bytes);
            return true;
        }
        if ("printDocument".equals(op) || "printPage".equals(op)) {
            boolean page="printPage".equals(op);
            if (count!=-1 || source==null || page!=(document==null)) throw new IOException();
            if (!page && document.size()!=printSize) throw new IOException();
            String html=page?null:document.toString("UTF-8");
            document=null;
            presenting=true;
            printer.start(source,html,this::end);
            return false;
        }
        if (document!=null) throw new IOException();
        if ("start".equals(op)) {
            clear(false);
            count=data.getInt("count");
            text=data.getString("text");
            if (count<0 || count>25 || text.length()>8000 || (count==0 && text.trim().isEmpty())) throw new IOException();
            return true;
        }
        if (count<0) throw new IOException();
        if ("file".equals(op)) {
            int size=data.getInt("size");
            if (left!=0 || out!=null || items.size()>=count || size<=0 || size>LIMIT-total ||
                    data.getInt("index")!=items.size()+1) throw new IOException();
            total+=size;
            left=size;
            expected=data.getString("type");
            String extension;
            switch(expected){
                case "image/png": extension="png"; break;
                case "image/jpeg": extension="jpg"; break;
                case "image/webp": extension="webp"; break;
                case "application/pdf": extension="pdf"; break;
                default: throw new IOException();
            }
            if (mime==null) mime=expected;
            else if (!mime.equals(expected)) {
                if (!mime.startsWith("image/") || !expected.startsWith("image/")) throw new IOException();
                mime="image/*";
            }
            String name=data.optString("name","").replaceFirst("\\.[^.]*$","").replaceAll("[^A-Za-z0-9_-]","");
            if (name.isEmpty() || name.length()>76) name="GloballCloud";
            Uri uri=ExchangeProvider.create(host,name+"-"+(items.size()+1)+"."+extension);
            items.add(uri);
            out=new FileOutputStream(ExchangeProvider.file(host,uri));
            return true;
        }
        if ("bytes".equals(op)) {
            byte[] b=Base64.decode(data.getString("payload"),Base64.NO_WRAP);
            if (out==null || b.length<1 || b.length>left || b.length>49152) throw new IOException();
            if (out.getChannel().position()==0 && !signature(b,expected)) throw new IOException();
            out.write(b);
            left-=b.length;
            if (left==0) { out.close(); out=null; }
            return true;
        }
        if ("present".equals(op) && count==items.size() && left==0 && out==null) {
            presenting=true;
            confirmation=new AlertDialog.Builder(host).setTitle(host.words.share()).setMessage(host.words.verify())
                .setNegativeButton(host.words.cancel(),(d,i)->end("cancel"))
                .setPositiveButton(host.words.share(),(d,i)->openChooser())
                .setOnCancelListener(d->end("cancel")).show();
            return false;
        }
        throw new IOException();
    }

    static boolean signature(byte[] b,String type) {
        if (b.length<12) return false;
        switch (type) {
            case "image/jpeg": return b[0]==(byte)255 && b[1]==(byte)216 && b[2]==(byte)255;
            case "image/png": return b[0]==(byte)137 && b[1]=='P' && b[2]=='N' && b[3]=='G';
            case "image/webp": return "RIFF".equals(new String(b,0,4,StandardCharsets.US_ASCII))
                && "WEBP".equals(new String(b,8,4,StandardCharsets.US_ASCII));
            case "application/pdf": return "%PDF-".equals(new String(b,0,5,StandardCharsets.US_ASCII));
            default: return false;
        }
    }

    private void openChooser() {
        if (!presenting || !host.activeOrigin()) { end("cancel"); return; }
        try {
            Intent send=new Intent(count>1?Intent.ACTION_SEND_MULTIPLE:Intent.ACTION_SEND);
            send.setType(mime==null?"text/plain":mime);
            if (!text.isEmpty()) send.putExtra(Intent.EXTRA_TEXT,text);
            if (count>0) {
                if (count==1) send.putExtra(Intent.EXTRA_STREAM,items.get(0));
                else send.putParcelableArrayListExtra(Intent.EXTRA_STREAM,new ArrayList<>(items));
                ClipData clips=ClipData.newRawUri("Globall Cloud",items.get(0));
                for (int i=1;i<count;i++) clips.addItem(new ClipData.Item(items.get(i)));
                send.setClipData(clips);
                send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            }
            // The system only signals when the user chooses a target. Closing
            // the chooser without choosing must not advance the parcel batch.
            action=host.getPackageName()+".CHOSEN."+UUID.randomUUID();
            IntentFilter filter=new IntentFilter(action);
            if (Build.VERSION.SDK_INT>=33) host.registerReceiver(selected,filter,Context.RECEIVER_NOT_EXPORTED);
            else host.registerReceiver(selected,filter);
            registered=true;
            PendingIntent chosen=PendingIntent.getBroadcast(host,0,new Intent(action).setPackage(host.getPackageName()),
                PendingIntent.FLAG_ONE_SHOT|PendingIntent.FLAG_IMMUTABLE);
            Intent chooser=Intent.createChooser(send,host.words.share(),chosen.getIntentSender());
            host.startActivityForResult(chooser,PICK_APP);
        } catch (RuntimeException failed) { end("error"); }
    }
    void returned(int request) {
        if (request!=PICK_APP || !presenting) return;
        String pending=action;
        host.root.postDelayed(()->{if (presenting && pending!=null && pending.equals(action)) end("cancel");},750);
    }

    private void answer(String result) {
        if (channel!=null) channel.postMessage(new WebMessage(result));
    }
    private void end(String result) {
        clear("ok".equals(result));
        answer(result);
    }
    private void clear(boolean keep) {
        printer.stop();
        document=null;
        printSize=0;
        if (out!=null) try { out.close(); } catch (IOException ignored) {}
        if (registered) host.unregisterReceiver(selected);
        registered=false;
        if (confirmation!=null) confirmation.dismiss();
        if (!keep) for (Uri uri:items) ExchangeProvider.discard(host,uri);
        items.clear();
        text=""; mime=null; expected=null; out=null; left=0; count=-1; total=0;
        action=null; presenting=false; confirmation=null;
    }
    void disconnect() {
        if (channel!=null) channel.close();
        channel=null;
        source=null;
        clear(false);
    }
    void close() { disconnect(); }
}

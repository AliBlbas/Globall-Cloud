package com.globallcloud.mobile;

import android.content.Context;
import android.os.Bundle;
import android.os.CancellationSignal;
import android.os.ParcelFileDescriptor;
import android.print.PageRange;
import android.print.PrintAttributes;
import android.print.PrintDocumentAdapter;
import android.print.PrintManager;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import java.util.function.Consumer;

/** The system dialog always chooses the printer. No file or remote printer commands. */
final class PortalPrint {
    static final int LIMIT=12*1024*1024;
    private static final String HEADER="<!doctype html><meta charset=\"utf-8\"><meta http-equiv=\"Content-Security-Policy\" "+
        "content=\"default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; "+
        "base-uri 'none'; form-action 'none'; frame-src 'none'\">";
    private final PortalActivity host;
    private WebView layout;
    private Consumer<String> reply;
    private long generation;
    private final Runnable timedOut=()->finish("error");

    PortalPrint(PortalActivity host) { this.host=host; }

    void start(WebView source, String html, Consumer<String> completion) {
        if (reply!=null || !host.activeOrigin()) throw new IllegalStateException();
        reply=completion;
        long token=++generation;
        if (html==null) { present(source,token); return; }
        // The invoice or label is already fully rendered by the signed-in staff page.
        // Give the layout no script bridge, network access, cookies, files or navigation.
        if (!(host instanceof PortalActivity.Staff)) { finish("error"); return; }
        layout=new WebView(host);
        WebSettings settings=layout.getSettings();
        settings.setJavaScriptEnabled(false);
        settings.setAllowContentAccess(false);
        settings.setAllowFileAccess(false);
        settings.setBlockNetworkLoads(true);
        settings.setDomStorageEnabled(false);
        layout.setWebViewClient(new WebViewClient(){
            @Override public boolean shouldOverrideUrlLoading(WebView view,android.webkit.WebResourceRequest request) { return true; }
            @Override public void onPageFinished(WebView view,String url) {
                if (token!=generation || view!=layout) return;
                host.root.removeCallbacks(timedOut);
                view.setWebViewClient(new WebViewClient());
                if (!"about:blank".equals(url)) { finish("error"); return; }
                present(view,token);
            }
            @Override public boolean onRenderProcessGone(WebView view,android.webkit.RenderProcessGoneDetail details) {
                if (view==layout && token==generation) finish("error");
                return true;
            }
        });
        host.root.postDelayed(timedOut,20000);
        layout.loadDataWithBaseURL(null,HEADER+html,"text/html","UTF-8",null);
    }

    private void present(WebView view,long token) {
        try {
            if (token!=generation || !host.activeOrigin() || view==null) { finish("error"); return; }
            PrintManager manager=(PrintManager)host.getSystemService(Context.PRINT_SERVICE);
            if (manager==null) { finish("error"); return; }
            String title="Globall Cloud";
            PrintDocumentAdapter target=view.createPrintDocumentAdapter(title);
            // Android needs the WebView until the user finishes or cancels preview.
            PrintDocumentAdapter adapter=new PrintDocumentAdapter(){
                @Override public void onStart() { target.onStart(); }
                @Override public void onLayout(PrintAttributes oldAttributes, PrintAttributes attributes,
                        CancellationSignal signal, LayoutResultCallback callback, Bundle extras) {
                    if (token!=generation) { callback.onLayoutCancelled(); return; }
                    target.onLayout(oldAttributes,attributes,signal,callback,extras);
                }
                @Override public void onWrite(PageRange[] pages, ParcelFileDescriptor destination,
                        CancellationSignal signal, WriteResultCallback callback) {
                    if (token!=generation) { callback.onWriteCancelled(); return; }
                    target.onWrite(pages,destination,signal,callback);
                }
                @Override public void onFinish() {
                    try { target.onFinish(); }
                    finally { if (token==generation) finish("ok"); }
                }
            };
            if (manager.print(title,adapter,new PrintAttributes.Builder().build())==null) finish("error");
        } catch (RuntimeException unavailable) { finish("error"); }
    }
    private void finish(String result) {
        Consumer<String> current=reply;
        stop();
        if (current!=null) current.accept(result);
    }
    void stop() {
        generation++;
        reply=null;
        host.root.removeCallbacks(timedOut);
        WebView old=layout;
        layout=null;
        if (old!=null) {
            old.stopLoading();
            old.destroy();
        }
    }
}

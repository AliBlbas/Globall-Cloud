package com.globallcloud.mobile;

import androidx.activity.OnBackPressedCallback;
import android.content.Intent;
import android.graphics.Bitmap;
import android.net.Uri;
import android.net.http.SslError;
import android.os.Bundle;
import android.view.Gravity;
import android.view.View;
import android.view.WindowManager;
import android.webkit.CookieManager;
import android.webkit.PermissionRequest;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.SslErrorHandler;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;
import android.widget.ScrollView;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Each concrete activity runs in its own private process. The app does not
 * collect credentials, request an admin role, or share cookies between roles.
 */
public abstract class PortalActivity extends ProtectedScreen {
    public static final class Customer extends PortalActivity {}
    public static final class Staff extends PortalActivity {}
    private static String profile;
    private String entry;
    private FrameLayout stage;
    private WebView web;
    private ProgressBar progress;
    private LinearLayout problem;
    private ScrollView problemPane, cover;
    private boolean guarded, unlocked, started, failed, resumed;
    private PortalMedia media;
    private NativeShare sharing;

    private static synchronized void configureProfile(boolean staff) {
        String expected=staff?"staff":"customer";
        if (profile==null) {
            WebView.setDataDirectorySuffix(expected);
            profile=expected;
        } else if (!profile.equals(expected)) {
            throw new IllegalStateException("Each workspace must have its own process");
        }
    }

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        boolean staff=this instanceof Staff;
        guarded=getIntent().getBooleanExtra("guard",false) || accountLockRequired();
        unlocked=!guarded;
        if (guarded) getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        entry=BASE+(staff?"/staff":"/");
        setResult(RESULT_OK);
        progress=new ProgressBar(this,null,android.R.attr.progressBarStyleHorizontal);
        progress.setVisibility(View.INVISIBLE);
        stage=new FrameLayout(this);
        root.addView(stage,new LinearLayout.LayoutParams(FULL,0,1));
        stage.addView(progress,new FrameLayout.LayoutParams(FULL,dp(3),Gravity.TOP));
        problem=column();
        problem.setGravity(Gravity.CENTER);
        padding(problem,24,15);
        problemPane=overlay(problem);
        problemPane.setVisibility(View.GONE);
        if (guarded) {
            LinearLayout panel=column();
            panel.setGravity(Gravity.CENTER);
            padding(panel,22,16);
            panel.addView(icon(R.drawable.lock,MINT),dp(38),dp(38));
            panel.addView(text(words.locked(),22,LIGHT,true));
            stack(panel,button(words.unlock(),true,this::unlock),16);
            stack(panel,button(words.back(),false,this::finish),10);
            cover=overlay(panel);
            cover.setBackgroundColor(NAVY);
        }
        media=new PortalMedia(this);
        sharing=new NativeShare(this);
        // AndroidX routes both system gestures and older Back key events here.
        getOnBackPressedDispatcher().addCallback(new OnBackPressedCallback(true) {
            @Override public void handleOnBackPressed() { back(); }
        });
    }

    private void unlock() {
        if (!unlocked && !verifying()) verifyDevice(()->{
            unlocked=true;
            if (resumed) reveal();
        });
    }
    private void reveal() {
        if (isFinishing() || isDestroyed()) return;
        unlocked=true;
        if (cover!=null) cover.setVisibility(View.GONE);
        if (web==null && !started) initWeb();
        else if (web!=null && !failed) { web.setVisibility(View.VISIBLE); web.onResume(); }
        media.onVisible();
    }
    @Override protected void onResume() {
        super.onResume();
        // A user can enable the app lock from a shortcut while another
        // process still retains a previously unlocked page.
        if (!guarded && accountLockRequired()) { finish(); return; }
        resumed=true;
        if (unlocked) reveal();
        else unlock();
    }
    @Override protected void onPause() {
        resumed=false;
        if (web!=null) web.onPause();
        super.onPause();
    }
    @Override protected void onStop() {
        if (guarded && !verifying()) {
            unlocked=false;
            cover.setVisibility(View.VISIBLE);
            if (web!=null) web.setVisibility(View.INVISIBLE);
        }
        super.onStop();
    }

    static boolean trusted(Uri uri) {
        return uri!=null && "https".equalsIgnoreCase(uri.getScheme())
            && ("globallcloud.com".equalsIgnoreCase(uri.getEncodedAuthority()) ||
                "globallcloud.com:443".equalsIgnoreCase(uri.getEncodedAuthority()));
    }
    boolean trustedPage() {
        return !failed && web!=null && web.getUrl()!=null && trusted(Uri.parse(web.getUrl())) && !isFinishing();
    }
    boolean activeOrigin() { return resumed && unlocked && trustedPage(); }

    private ScrollView overlay(LinearLayout content) {
        ScrollView scroll=new ScrollView(this);
        scroll.setFillViewport(true);
        scroll.addView(content,new ScrollView.LayoutParams(FULL,AUTO));
        stage.addView(scroll,FULL,FULL);
        return scroll;
    }
    // Account routes require Object.hasOwn and staff sessions use AbortSignal.timeout.
    // System WebView can be much older than the installed Android version.
    static boolean needsUpdate(String userAgent) {
        if (userAgent==null) return false;
        Matcher version=Pattern.compile("(?:^|\\s)Chrome/(\\d{1,4})(?:\\.|\\s|$)").matcher(userAgent);
        return version.find() && Integer.parseInt(version.group(1))<103;
    }
    String engineUserAgent() { return WebSettings.getDefaultUserAgent(this); }

    private void initWeb() {
        if (!unlocked || isFinishing()) return;
        started=true;
        failed=false;
        problemPane.setVisibility(View.GONE);
        try {
            configureProfile(this instanceof Staff);
            ExchangeProvider.prune(this);
            if (needsUpdate(engineUserAgent())) {
                showProblem(words.updateBrowser());
                return;
            }
            web=new WebView(this);
            web.setBackgroundColor(NAVY);
            web.setSaveEnabled(false);
            web.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_YES);
            stage.addView(web,0,new FrameLayout.LayoutParams(FULL,FULL));
            WebSettings s=web.getSettings();
            s.setJavaScriptEnabled(true);
            s.setDomStorageEnabled(true);
            s.setAllowFileAccess(false);
            s.setAllowContentAccess(false);
            s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
            s.setSafeBrowsingEnabled(true);
            s.setGeolocationEnabled(this instanceof Staff);
            s.setJavaScriptCanOpenWindowsAutomatically(false);
            s.setMediaPlaybackRequiresUserGesture(true);
            s.setUserAgentString(s.getUserAgentString()+" GloballCloudMobile/1.0");
            CookieManager.getInstance().setAcceptThirdPartyCookies(web,false);
            web.setWebChromeClient(new Chrome());
            web.setWebViewClient(new Browser());
            web.loadUrl(entry);
        } catch (RuntimeException unavailable) {
            showProblem(words.updateBrowser());
        }
    }
    private void showProblem(String reason) {
        if (isFinishing() || isDestroyed()) return;
        failed=true;
        media.clear();
        sharing.disconnect();
        progress.setVisibility(View.INVISIBLE);
        if (web!=null) web.setVisibility(View.INVISIBLE);
        problem.removeAllViews();
        problem.addView(icon(R.drawable.globe,MINT),dp(45),dp(45));
        boolean update=words.updateBrowser().equals(reason);
        TextView title=text(update?reason:words.network(),update?19:23,LIGHT,true);
        title.setGravity(Gravity.CENTER);
        stack(problem,title,12);
        if (!update) {
            TextView body=text(reason,16,MUTED,false);
            body.setGravity(Gravity.CENTER);
            stack(problem,body,9);
        }
        stack(problem,button(words.retry(),true,()->{ dropWeb(); initWeb(); }),22);
        stack(problem,button(words.browser(),false,()->external(entry)),10);
        stack(problem,button(words.back(),false,this::finish),10);
        problemPane.scrollTo(0,0);
        problemPane.setVisibility(View.VISIBLE);
    }
    private void back() {
        if (unlocked && !failed && web!=null && web.canGoBack()) web.goBack();
        else requestLeave();
    }
    private void requestLeave() {
        if (failed || !unlocked || web==null) finish();
        else confirm(words.leave(),words.leaveHint(),words.back(),words.keep(),this::finish);
    }

    // The site's existing footer link switches to a private staff profile.
    // Never forward a URL, fragment, query or authentication data across profiles.
    boolean changeWorkspace(Uri target,boolean gesture) {
        if (!trusted(target)) return false;
        String path=target.getPath();
        if (path==null) return true;
        if ("/app/".equals(path) || "/app".equals(path)) path="/";
        if (this instanceof Staff) {
            if (!"/".equals(path) && !"/index.html".equals(path)) return false;
            if (gesture && activeOrigin()) requestLeave();
            return true;
        }
        if (!path.startsWith("/staff")) return false;
        if (gesture && activeOrigin() && ("/staff".equals(path) || "/staff/".equals(path))) {
            startActivity(new Intent(this,Staff.class)
                .putExtra("language",words.lang).putExtra("guard",guarded || accountLockRequired()));
        }
        return true;
    }

    private final class Browser extends WebViewClient {
        @Override public boolean shouldOverrideUrlLoading(WebView view,WebResourceRequest request) {
            Uri target=request.getUrl();
            if (!request.isForMainFrame()) return false;
            if (trusted(target)) return changeWorkspace(target,request.hasGesture());
            if (!request.hasGesture() || !activeOrigin()) return true;
            String scheme=target.getScheme();
            if ("https".equals(scheme) && target.getUserInfo()==null && target.getHost()!=null) {
                String host=target.getHost();
                if (host.equals("wa.me") || host.equals("api.whatsapp.com") || host.equals("maps.app.goo.gl"))
                    external(target.toString());
                else confirm(words.browser(),host,words.browser(),words.cancel(),()->external(target.toString()));
            } else if ("tel".equals(scheme) && target.getSchemeSpecificPart().matches("\\+?[0-9 -]{3,22}")) {
                external(target.toString());
            } else if ("mailto".equals(scheme)) external(target.toString());
            return true;
        }
        @Override public void onPageStarted(WebView v,String address,Bitmap fav) {
            if (v!=web) return;
            sharing.disconnect();
            media.clear();
            if (!trusted(Uri.parse(address))) {
                v.stopLoading();
                showProblem(words.networkHint());
            }
        }
        @Override public void onPageFinished(WebView v,String url) {
            if (v==web && trustedPage() && trusted(Uri.parse(url))) sharing.attach(v);
        }
        @Override public void onReceivedError(WebView v,WebResourceRequest req,WebResourceError err) {
            if (v==web && req.isForMainFrame()) showProblem(words.networkHint());
        }
        @Override public void onReceivedHttpError(WebView v,WebResourceRequest req,WebResourceResponse response) {
            if (v==web && req.isForMainFrame() && response.getStatusCode()>=400) showProblem(words.networkHint());
        }
        @Override public void onReceivedSslError(WebView v,SslErrorHandler handler,SslError error) {
            handler.cancel();
            if (v==web && error.getUrl()!=null && error.getUrl().equals(v.getUrl())) showProblem(words.networkHint());
        }
        @Override public boolean onRenderProcessGone(WebView v,RenderProcessGoneDetail details) {
            if (v==web) { dropWeb(); showProblem(words.networkHint()); }
            return true;
        }
    }

    private final class Chrome extends WebChromeClient {
        @Override public void onProgressChanged(WebView v,int value) {
            if (v!=web) return;
            progress.setProgress(value);
            progress.setVisibility(value==100 || failed?View.INVISIBLE:View.VISIBLE);
        }
        @Override public void onGeolocationPermissionsShowPrompt(String origin,android.webkit.GeolocationPermissions.Callback reply) {
            media.position(origin,reply);
        }
        @Override public void onGeolocationPermissionsHidePrompt() { media.stopPosition(); }
        @Override public void onPermissionRequest(PermissionRequest req) { media.video(req); }
        @Override public void onPermissionRequestCanceled(PermissionRequest req) { media.cancelled(req); }
        @Override public boolean onShowFileChooser(WebView v,ValueCallback<Uri[]> callback,FileChooserParams params) {
            return media.choose(callback,params);
        }
    }
    @Override public void onRequestPermissionsResult(int id,String[] permissions,int[] granted) {
        super.onRequestPermissionsResult(id,permissions,granted);
        media.granted(id);
    }
    @Override protected void onActivityResult(int id,int result,Intent data) {
        super.onActivityResult(id,result,data);
        media.returned(id,result,data);
        sharing.returned(id);
    }
    private void dropWeb() {
        sharing.disconnect();
        media.clear();
        WebView previous=web;
        web=null;
        if (previous!=null) {
            stage.removeView(previous);
            previous.destroy();
        }
    }
    @Override protected void onDestroy() {
        dropWeb();
        sharing.close();
        super.onDestroy();
    }
}

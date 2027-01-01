package com.globallcloud.mobile;

import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ShortcutInfo;
import android.content.pm.ShortcutManager;
import android.graphics.drawable.Icon;
import android.os.Bundle;
import android.view.Gravity;
import android.widget.LinearLayout;
import android.widget.TextView;
import java.util.ArrayList;
import java.util.List;

/** A normal launch opens the site's original customer page. The other routes
 * are fixed, optional shortcuts on the app icon, never caller-provided URLs. */
public final class MainActivity extends ProtectedScreen {
    static final String STAFF="com.globallcloud.mobile.STAFF";
    static final String SCAN="com.globallcloud.mobile.SCAN";
    static final String HELP="com.globallcloud.mobile.HELP";
    static final String LOCK="com.globallcloud.mobile.LOCK";
    private static final int ACCOUNT=81;
    private SharedPreferences choices;
    private boolean recovering;

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        choices=getSharedPreferences("choices",MODE_PRIVATE);
        installShortcuts();
        if (state!=null && state.getBoolean("recovering")) { recover(); return; }
        if (state==null || LOCK.equals(getIntent().getAction())) dispatch();
    }
    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        if (isFinishing() || verifying()) return;
        setIntent(intent);
        recovering=false;
        root.removeAllViews();
        dispatch();
    }
    @Override protected void onSaveInstanceState(Bundle state) {
        state.putBoolean("recovering",recovering);
        super.onSaveInstanceState(state);
    }
    private void dispatch() {
        if (LOCK.equals(getIntent().getAction())) { lockSettings(); return; }
        Class<? extends AppScreen> destination=destination(getIntent().getAction());
        if (destination==TrackingActivity.class || destination==HelpActivity.class) {
            openScreen(destination);
            finish();
            return;
        }
        launch(destination);
    }
    static Class<? extends AppScreen> destination(String action) {
        if (STAFF.equals(action)) return PortalActivity.Staff.class;
        if (SCAN.equals(action)) return TrackingActivity.class;
        if (HELP.equals(action)) return HelpActivity.class;
        return PortalActivity.Customer.class;
    }
    private boolean locked() { return accountLockRequired() || choices.getBoolean("guard",false); }
    private void launch(Class<? extends AppScreen> page) {
        recovering=false;
        startActivityForResult(new Intent(this,page)
            .putExtra("language",words.lang)
            .putExtra("guard",locked()),ACCOUNT);
    }
    @Override protected void onActivityResult(int request,int result,Intent data) {
        super.onActivityResult(request,result,data);
        if (request!=ACCOUNT || isFinishing()) return;
        if (result==RESULT_OK) { finish(); return; }
        recover();
    }
    private void recover() {
        recovering=true;
        root.removeAllViews();
        // A crash of the system WebView may terminate a profile's whole
        // process. Recovery never resubmits work or forwards session state.
        if (locked()) { finish(); return; }
        LinearLayout body=column();
        padding(body,20,28);
        body.setGravity(Gravity.CENTER);
        root.addView(body,FULL,AUTO);
        stack(body,text(words.updateBrowser(),18,LIGHT,true),6);
        Class<? extends AppScreen> page=destination(getIntent().getAction());
        String url=BASE+(page==PortalActivity.Staff.class?"/staff":"/");
        stack(body,button(words.browser(),true,()->external(url)),16);
        stack(body,button(words.retry(),false,()->{root.removeAllViews();launch(page);}),10);
        stack(body,button(words.back(),false,this::finish),10);
    }
    private ShortcutInfo shortcut(String action,String title,int icon) {
        return new ShortcutInfo.Builder(this,action).setShortLabel(title)
            .setIcon(Icon.createWithResource(this,icon))
            .setIntent(new Intent(this,MainActivity.class).setAction(action)).build();
    }
    private void installShortcuts() {
        try {
            ShortcutManager manager=getSystemService(ShortcutManager.class);
            if (manager==null || manager.isRateLimitingActive()) return;
            String stamp="direct-1-"+words.lang;
            if (stamp.equals(choices.getString("shortcuts","")) && !manager.getDynamicShortcuts().isEmpty()) return;
            List<ShortcutInfo> actions=new ArrayList<>();
            actions.add(shortcut(STAFF,words.staff(),R.drawable.staff));
            actions.add(shortcut(SCAN,words.track(),R.drawable.scan));
            actions.add(shortcut(HELP,words.help(),R.drawable.phone));
            actions.add(shortcut(LOCK,words.accountLock(),R.drawable.lock));
            int count=Math.min(actions.size(),manager.getMaxShortcutCountPerActivity());
            if (count>0 && manager.setDynamicShortcuts(actions.subList(0,count)))
                choices.edit().putString("shortcuts",stamp).apply();
        } catch (RuntimeException unavailable) {
            // The standard staff link on the original page is always available.
        }
    }
    private void lockSettings() {
        toolbar(words.accountLock(),this::finish);
        LinearLayout body=column();
        padding(body,22,22);
        root.addView(body,FULL,AUTO);
        stack(body,text(words.lockHint(),16,MUTED,false),8);
        boolean enable=!locked();
        TextView action=button(enable?words.switchOn():words.switchOff(),true,()->{
            if (verifying()) return;
            verifyDevice(()->{
                try {
                    if (enable) {
                        if (!guardMarker().createNewFile() && !accountLockRequired()) throw new java.io.IOException();
                    } else {
                        if (accountLockRequired() && !guardMarker().delete()) throw new java.io.IOException();
                    }
                } catch (java.io.IOException | SecurityException unavailable) {
                    notifyUser(words.noLock());
                    return;
                }
                choices.edit().putBoolean("guard",enable).apply();
                finish();
            });
        });
        stack(body,action,18);
        stack(body,button(words.cancel(),false,this::finish),10);
    }
}

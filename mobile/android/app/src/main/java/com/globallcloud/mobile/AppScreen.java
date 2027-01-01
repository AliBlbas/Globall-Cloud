package com.globallcloud.mobile;

import androidx.activity.ComponentActivity;
import android.app.AlertDialog;
import android.content.Intent;
import android.content.res.ColorStateList;
import android.graphics.Color;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.RippleDrawable;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;

/** Shared native typography, direction and safe-area behavior. */
abstract class AppScreen extends ComponentActivity {
    static final int NAVY = 0xff071725, PANEL = 0xff11283d, BORDER = 0xff33526c;
    static final int LIGHT = 0xfff5fbff, MUTED = 0xffbdd1e1, MINT = 0xff80f2e2, DARK = 0xff03283a;
    static final int FULL = -1, AUTO = -2;
    static final String BASE = "https://globallcloud.com";
    Words words;
    LinearLayout root;

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        String locale = this instanceof MainActivity
            ? getSharedPreferences("choices", MODE_PRIVATE).getString("language", java.util.Locale.getDefault().getLanguage())
            : getIntent().getStringExtra("language");
        words = new Words(locale);
        if (Build.VERSION.SDK_INT >= 33) setRecentsScreenshotEnabled(false);
        root = column();
        root.setLayoutDirection(words.rtl ? View.LAYOUT_DIRECTION_RTL : View.LAYOUT_DIRECTION_LTR);
        root.setBackground(gradient(0, 0xff0d293c, NAVY, 0xff051220));
        if (Build.VERSION.SDK_INT >= 30) {
            getWindow().setDecorFitsSystemWindows(false);
            root.setOnApplyWindowInsetsListener((v, insets) -> {
                android.graphics.Insets bars = insets.getInsets(WindowInsets.Type.systemBars()
                    | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                v.setPadding(bars.left, bars.top, bars.right, bars.bottom);
                return WindowInsets.CONSUMED;
            });
        }
        setContentView(root);
    }

    final int dp(float px) { return Math.round(px * getResources().getDisplayMetrics().density); }
    final int direction() { return words.rtl ? View.LAYOUT_DIRECTION_RTL : View.LAYOUT_DIRECTION_LTR; }
    final void padding(View v,int x,int y) { v.setPadding(dp(x),dp(y),dp(x),dp(y)); }
    final LinearLayout column() {
        LinearLayout v = new LinearLayout(this);
        v.setOrientation(LinearLayout.VERTICAL);
        return v;
    }
    final LinearLayout row() {
        LinearLayout v = new LinearLayout(this);
        v.setGravity(Gravity.CENTER_VERTICAL);
        return v;
    }
    final GradientDrawable panel(int fill,int border,int radius) {
        GradientDrawable d = new GradientDrawable();
        d.setColor(fill);
        d.setCornerRadius(dp(radius));
        if (border != 0) d.setStroke(Math.max(1,dp(0.75f)),border);
        return d;
    }
    final GradientDrawable gradient(int radius,int... colors) {
        GradientDrawable d = new GradientDrawable(GradientDrawable.Orientation.TL_BR, colors);
        d.setCornerRadius(dp(radius));
        return d;
    }
    final void tappable(View v, Runnable onTap) {
        v.setFocusable(true);
        v.setClickable(true);
        v.setForeground(new RippleDrawable(ColorStateList.valueOf(0x2ac4eefa), null, panel(Color.WHITE,0,15)));
        v.setOnClickListener(view -> onTap.run());
    }
    final TextView text(String s, int size, int color, boolean bold) {
        TextView v = new TextView(this);
        v.setText(s);
        v.setTextColor(color);
        v.setTextSize(size);
        v.setTypeface(getResources().getFont(bold? R.font.bold : R.font.medium));
        v.setIncludeFontPadding(false);
        v.setTextDirection(View.TEXT_DIRECTION_FIRST_STRONG);
        v.setGravity(Gravity.START | Gravity.CENTER_VERTICAL);
        v.setLineSpacing(dp(2),1);
        return v;
    }
    final ImageView icon(int res,int color) {
        ImageView v = new ImageView(this);
        v.setImageResource(res);
        v.setColorFilter(color);
        v.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
        return v;
    }
    final ImageView brand(int pad) {
        ImageView v = new ImageView(this);
        v.setImageResource(R.drawable.brand);
        v.setBackground(panel(Color.WHITE,0,10));
        v.setClipToOutline(true);
        padding(v,pad,pad);
        return v;
    }
    final void stack(LinearLayout layout,View v,int top) {
        LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(FULL,AUTO);
        p.topMargin=dp(top);
        layout.addView(v,p);
    }
    final void fill(LinearLayout layout,View v) {
        layout.addView(v,new LinearLayout.LayoutParams(0,AUTO,1));
    }
    final TextView button(String label,boolean filled,Runnable tap) {
        TextView b=text(label,16,filled?DARK:MINT,true);
        b.setGravity(Gravity.CENTER);
        b.setMinHeight(dp(50));
        padding(b,12,9);
        b.setBackground(filled?gradient(15,0xff24c3cf,0xff66efd4):panel(PANEL,BORDER,15));
        b.setAccessibilityDelegate(new View.AccessibilityDelegate(){
            @Override public void onInitializeAccessibilityNodeInfo(View v,android.view.accessibility.AccessibilityNodeInfo i) {
                super.onInitializeAccessibilityNodeInfo(v,i);
                i.setClassName("android.widget.Button");
            }
        });
        tappable(b,tap);
        return b;
    }

    final LinearLayout page(boolean center) {
        ScrollView scroll=new ScrollView(this);
        scroll.setFillViewport(true);
        scroll.setVerticalScrollBarEnabled(false);
        root.addView(scroll,new LinearLayout.LayoutParams(FULL,0,1));
        FrameLayout frame=new FrameLayout(this);
        scroll.addView(frame,new ScrollView.LayoutParams(FULL,AUTO));
        LinearLayout body=column();
        int width=getResources().getConfiguration().screenWidthDp;
        padding(body,Math.max(16, (width-500)/2),16);
        frame.addView(body,new FrameLayout.LayoutParams(FULL,AUTO,center?Gravity.CENTER:Gravity.TOP));
        return body;
    }

    final void toolbar(String title, Runnable close) {
        LinearLayout bar=row();
        padding(bar,8,3);
        ImageView x=icon(R.drawable.xmark,LIGHT);
        padding(x,12,12);
        x.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_YES);
        x.setContentDescription(words.back());
        tappable(x,close);
        bar.addView(x,dp(48),dp(48));
        TextView t=text(title,18,LIGHT,true);
        t.setGravity(Gravity.CENTER);
        t.setAccessibilityHeading(true);
        fill(bar,t);
        ImageView logo=brand(3);
        LinearLayout.LayoutParams p=new LinearLayout.LayoutParams(dp(32),dp(32));
        p.setMargins(dp(8),0,dp(8),0);
        bar.addView(logo,p);
        root.addView(bar,FULL,AUTO);
    }

    // File existence works across the two WebView processes without depending
    // on Android's single-process SharedPreferences cache.
    final java.io.File guardMarker() { return new java.io.File(getNoBackupFilesDir(),"account.lock"); }
    final boolean accountLockRequired() { return guardMarker().exists(); }

    final void openScreen(Class<? extends AppScreen> dest) {
        Intent next = new Intent(this, dest).putExtra("language",words.lang);
        if (this instanceof MainActivity) next.putExtra("guard",getSharedPreferences("choices",MODE_PRIVATE).getBoolean("guard",false));
        startActivity(next);
    }
    final void notifyUser(String message) { Toast.makeText(this,message,Toast.LENGTH_LONG).show(); }
    final void external(String url) {
        try {
            Intent i = new Intent(url.startsWith("tel:")?Intent.ACTION_DIAL:Intent.ACTION_VIEW,Uri.parse(url));
            startActivity(i);
        } catch (RuntimeException unavailable) { notifyUser(words.noOpen()); }
    }
    final void confirm(String title,String body,String ok,String cancel,Runnable action) {
        if (isFinishing() || isDestroyed()) return;
        AlertDialog sheet=new AlertDialog.Builder(this).setTitle(title).setMessage(body)
            .setNegativeButton(cancel,null).setPositiveButton(ok,(d,i)->action.run()).create();
        sheet.getWindow().getDecorView().setLayoutDirection(direction());
        sheet.show();
    }
}

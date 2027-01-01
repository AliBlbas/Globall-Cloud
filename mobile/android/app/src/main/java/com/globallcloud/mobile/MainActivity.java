package com.globallcloud.mobile;

import android.app.AlertDialog;
import android.content.SharedPreferences;
import android.graphics.drawable.GradientDrawable;
import android.os.Bundle;
import android.view.Gravity;
import android.view.View;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;

/** No role is inferred from a customer code, email address or stored identity. */
public final class MainActivity extends ProtectedScreen {
    private final String[] languages={"ckb","ar","en"};
    private final String[] names={"کوردی","العربية","English"};
    private SharedPreferences choices;
    private TextView guardLabel;

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        choices = getSharedPreferences("choices",MODE_PRIVATE);
        boolean compact=getResources().getConfiguration().screenHeightDp<=680;
        LinearLayout body=page(true);
        LinearLayout bar=row();
        bar.setLayoutDirection(View.LAYOUT_DIRECTION_LTR);
        bar.addView(brand(4),dp(38),dp(38));
        TextView name=text("Globall Cloud",20,LIGHT,true);
        name.setPadding(dp(10),0,dp(5),0);
        fill(bar,name);
        LinearLayout language=row();
        language.setBackground(panel(PANEL,BORDER,14));
        language.setMinimumHeight(dp(48));
        padding(language,11,5);
        language.addView(icon(R.drawable.globe,MINT),dp(18),dp(18));
        TextView current=text("  "+names["ckb".equals(words.lang)?0:words.rtl?1:2],14,LIGHT,true);
        current.setPadding(dp(5),0,0,0);
        language.addView(current);
        language.setContentDescription(words.language()+" · "+current.getText());
        tappable(language,this::changeLanguage);
        bar.addView(language);
        stack(body,bar,0);

        LinearLayout caption=column();
        FrameLayout hero=new FrameLayout(this) {
            @Override protected void onMeasure(int width,int height) {
                // Measure the caption before the two match-parent layers. An
                // unbounded scroller must not use the photo's intrinsic height.
                caption.measure(width,MeasureSpec.makeMeasureSpec(0,MeasureSpec.UNSPECIFIED));
                int desired=Math.max(dp(compact?155:205),caption.getMeasuredHeight());
                super.onMeasure(width,MeasureSpec.makeMeasureSpec(desired,MeasureSpec.EXACTLY));
            }
        };
        hero.setBackground(panel(PANEL,BORDER,23));
        hero.setClipToOutline(true);
        ImageView banner=new ImageView(this);
        banner.setImageResource(R.drawable.dubai);
        banner.setScaleType(ImageView.ScaleType.CENTER_CROP);
        hero.addView(banner,FULL,FULL);
        View shade=new View(this);
        shade.setBackground(new GradientDrawable(GradientDrawable.Orientation.TOP_BOTTOM,
            new int[]{0x00102233,0x42041626,0xf0031525}));
        hero.addView(shade,FULL,FULL);
        padding(caption,18,14);
        TextView title=text(words.welcome(),30,LIGHT,true);
        title.setAccessibilityHeading(true);
        stack(caption,title,0);
        stack(caption,text(words.choose(),16,LIGHT,true),3);
        hero.addView(caption,new FrameLayout.LayoutParams(FULL,AUTO,Gravity.BOTTOM));
        stack(body,hero,compact?14:22);

        stack(body,route(true,R.drawable.packagebox,words.customer(),words.customerInfo(),PortalActivity.Customer.class),compact?15:20);
        stack(body,route(false,R.drawable.staff,words.staff(),words.staffInfo(),PortalActivity.Staff.class),12);
        LinearLayout track=row();
        track.setGravity(Gravity.CENTER);
        track.setMinimumHeight(dp(56));
        padding(track,0,6);
        track.addView(icon(R.drawable.scan,MINT),dp(26),dp(26));
        TextView action=text(words.track(),17,MINT,true);
        padding(action,9,2);
        track.addView(action);
        track.addView(text(words.trackInfo(),13,MUTED,false));
        track.setContentDescription(words.track()+" · "+words.trackInfo());
        tappable(track,()->openScreen(TrackingActivity.class));
        stack(body,track,8);
        LinearLayout tools=row();
        TextView help=button(words.help(),false,()->openScreen(HelpActivity.class));
        help.setTextSize(14);
        fill(tools,help);
        tools.addView(new View(this),dp(10),1);
        guardLabel=button("",false,this::toggleGuard);
        guardLabel.setTextSize(14);
        updateGuard();
        fill(tools,guardLabel);
        stack(body,tools,8);
        LinearLayout footer=row();
        footer.setLayoutDirection(View.LAYOUT_DIRECTION_LTR);
        footer.setGravity(Gravity.CENTER);
        footer.addView(icon(R.drawable.shield,0xff80c4c7),dp(16),dp(16));
        footer.addView(text("   globallcloud.com",13,0xffaec3d5,false));
        stack(body,footer,20);
    }

    private LinearLayout route(boolean first,int glyph,String name,String note,Class<? extends AppScreen> dest) {
        LinearLayout layout=row();
        layout.setMinimumHeight(dp(90));
        layout.setBackground(first ? gradient(20,0xff20c0ce,0xff6df3d6) : panel(PANEL,BORDER,20));
        padding(layout,15,14);
        ImageView icon=icon(glyph,first?DARK:MINT);
        icon.setBackground(panel(first?0x46ffffff:0xff21465f,0,15));
        padding(icon,10,10);
        layout.addView(icon,dp(48),dp(48));
        LinearLayout labels=column();
        padding(labels,12,0);
        stack(labels,text(name,21,first?DARK:LIGHT,true),0);
        stack(labels,text(note,14,first?DARK:MUTED,false),1);
        fill(layout,labels);
        ImageView arrow=icon(R.drawable.ahead,first?DARK:LIGHT);
        arrow.setScaleX(words.rtl?-1:1);
        layout.addView(arrow,dp(18),dp(18));
        layout.setContentDescription(name+" · "+note);
        tappable(layout,()->openScreen(dest));
        return layout;
    }
    private void changeLanguage() {
        new AlertDialog.Builder(this).setTitle(words.language()).setItems(names,(d,i)->{
            if (!languages[i].equals(words.lang)) {
                choices.edit().putString("language",languages[i]).apply();
                recreate();
            }
        }).show();
    }
    private void updateGuard() {
        guardLabel.setText(getString(R.string.lock_status,words.accountLock(),
            choices.getBoolean("guard",false)?words.isOn():words.isOff()));
    }
    private void toggleGuard() {
        boolean enable=!choices.getBoolean("guard",false);
        confirm(words.accountLock(),words.lockHint(),enable?words.switchOn():words.switchOff(),words.cancel(),
            ()->verifyDevice(()->{
                choices.edit().putBoolean("guard",enable).apply();
                updateGuard();
            }));
    }
}

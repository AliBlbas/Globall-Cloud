package com.globallcloud.mobile;

import android.content.ClipData;
import android.content.ClipboardManager;
import android.os.Bundle;
import android.view.View;
import android.widget.LinearLayout;
import android.widget.TextView;

/** The public branch directory remains usable even before the first network request. */
public final class HelpActivity extends AppScreen {
    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        toolbar(words.help(), this::finish);
        LinearLayout body=page(false);
        stack(body,text(words.localTime(),15,MUTED,false),0);
        branch(body,words.erbil(),words.erbilAddress(),words.erbilDays(),"09:00–17:00",
            "https://maps.app.goo.gl/voDBiX3PwevoDjWJ8",
            "+964 751 727 1686","+964 750 429 1341","+964 750 768 1884");
        branch(body,words.dubai(),"Global Cloud – GCX Point Cargo & Shipping LLC\nAl Mulla Warehouses, Warehouse B-24\nStreet 5th, Al Qusais Industrial Area 1\nDubai, United Arab Emirates",words.dubaiDays(),
            "10:30–19:30","https://maps.app.goo.gl/vbaY2AGZgQGQ3XNR9","+971 50 720 6201","+971 50 451 1341");
        stack(body,button(words.support(),true,()->external("https://wa.me/9647507577137")),20);
        stack(body,button(words.privacy(),false,()->external(BASE+"/app/privacy/#"+words.lang)),10);
        stack(body,button(words.deleteAccount(),false,()->external(BASE+"/app/delete/#"+words.lang)),10);
    }
    private void branch(LinearLayout body,String name,String address,String days,String hours,String map,String... numbers) {
        LinearLayout card=column();
        padding(card,17,16);
        card.setBackground(panel(PANEL,BORDER,20));
        TextView title=text(name,23,LIGHT,true);
        title.setAccessibilityHeading(true);
        stack(card,title,0);
        stack(card,text(days+"  ·  \u2066"+hours+"\u2069",15,MINT,true),2);
        stack(card,text(address,16,LIGHT,false),10);
        for (String number:numbers) {
            TextView line=text(number,17,MINT,true);
            line.setLayoutDirection(View.LAYOUT_DIRECTION_LTR);
            line.setTextDirection(View.TEXT_DIRECTION_LTR);
            line.setCompoundDrawablesWithIntrinsicBounds(R.drawable.phone,0,0,0);
            line.setCompoundDrawablePadding(dp(10));
            line.setMinHeight(dp(48));
            tappable(line,()->external("tel:"+number.replace(" ","")));
            stack(card,line,0);
        }
        LinearLayout actions=row();
        fill(actions,button(words.maps(),true,()->external(map)));
        actions.addView(new View(this),dp(8),1);
        fill(actions,button(words.copy(),false,()->{
            getSystemService(ClipboardManager.class).setPrimaryClip(ClipData.newPlainText(name,address));
            if (android.os.Build.VERSION.SDK_INT<33) notifyUser(words.copied());
        }));
        stack(card,actions,9);
        stack(body,card,16);
    }
}

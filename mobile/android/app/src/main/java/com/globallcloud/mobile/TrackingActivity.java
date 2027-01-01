package com.globallcloud.mobile;

import android.Manifest;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Bundle;
import android.text.Editable;
import android.text.InputType;
import android.text.TextWatcher;
import android.view.Gravity;
import android.view.View;
import android.view.inputmethod.EditorInfo;
import android.view.inputmethod.InputMethodManager;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.TextView;

import org.json.JSONObject;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.URL;
import java.net.URLEncoder;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import javax.net.ssl.HttpsURLConnection;

/** Read-only public lookup, independent of both private WebView profiles. */
public final class TrackingActivity extends AppScreen {
    private static final int CAMERA=400, SCAN=401;
    private final ExecutorService io=Executors.newSingleThreadExecutor();
    private volatile HttpsURLConnection pending;
    private volatile int generation;
    private EditText code;
    private TextView search,message;
    private LinearLayout results;

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        toolbar(words.track(),this::finish);
        LinearLayout body=page(false);
        LinearLayout card=column();
        card.setBackground(panel(PANEL,BORDER,20));
        padding(card,18,19);
        stack(body,card,4);
        stack(card,text(words.number(),22,LIGHT,true),0);
        stack(card,text(words.lookupHint(),16,MUTED,false),6);
        code=new EditText(this);
        code.setInputType(InputType.TYPE_CLASS_TEXT|InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS);
        code.setImeOptions(EditorInfo.IME_ACTION_SEARCH|EditorInfo.IME_FLAG_NO_PERSONALIZED_LEARNING);
        code.setHint("GC-2027-…");
        code.setHintTextColor(0xff95acc0);
        code.setContentDescription(words.number());
        code.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO);
        code.setSaveEnabled(false);
        code.setTextColor(LIGHT);
        code.setTextSize(18);
        code.setTextDirection(View.TEXT_DIRECTION_LTR);
        code.setLayoutDirection(View.LAYOUT_DIRECTION_LTR);
        code.setGravity(Gravity.START|Gravity.CENTER_VERTICAL);
        code.setBackground(panel(NAVY,BORDER,14));
        code.setMinHeight(dp(54));
        padding(code,14,12);
        code.setOnEditorActionListener((v,action,event)->{
            if (action==EditorInfo.IME_ACTION_SEARCH) { lookup(); return true; }
            return false;
        });
        stack(card,code,18);
        TextView scan=button(words.camera(),false,this::startScanner);
        scan.setCompoundDrawablesRelativeWithIntrinsicBounds(R.drawable.scan,0,0,0);
        stack(card,scan,10);
        search=button(words.search(),true,this::lookup);
        stack(card,search,10);
        message=text("",15,MINT,false);
        message.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        message.setVisibility(View.GONE);
        stack(card,message,14);
        results=column();
        stack(body,results,15);
        code.addTextChangedListener(new TextWatcher(){
            @Override public void beforeTextChanged(CharSequence s,int start,int count,int after) {}
            @Override public void onTextChanged(CharSequence s,int start,int before,int count) {}
            @Override public void afterTextChanged(Editable s) { reset(); }
        });
    }
    private void feedback(String value,boolean error) {
        message.setText(value);
        message.setTextColor(error?0xffffce9d:MINT);
        message.setVisibility(value.isEmpty()?View.GONE:View.VISIBLE);
    }
    private void cancelRead() {
        generation++;
        HttpsURLConnection old=pending;
        if (old!=null) old.disconnect();
    }
    private void reset() {
        cancelRead();
        results.removeAllViews();
        search.setEnabled(true);
        search.setText(words.search());
        feedback("",false);
    }
    private void startScanner() {
        if (checkSelfPermission(Manifest.permission.CAMERA)==PackageManager.PERMISSION_GRANTED)
            startActivityForResult(new Intent(this,ScanActivity.class).putExtra("language",words.lang),SCAN);
        else requestPermissions(new String[]{Manifest.permission.CAMERA},CAMERA);
    }
    @Override public void onRequestPermissionsResult(int request,String[] permissions,int[] grants) {
        super.onRequestPermissionsResult(request,permissions,grants);
        if (request!=CAMERA) return;
        if (grants.length>0 && grants[0]==PackageManager.PERMISSION_GRANTED) startScanner();
        else feedback(words.cameraDenied(),true);
    }
    @Override protected void onActivityResult(int request,int result,Intent data) {
        super.onActivityResult(request,result,data);
        if (request!=SCAN || result!=RESULT_OK || data==null) return;
        String proposed=TrackCode.read(data.getStringExtra("number"));
        if (proposed.isEmpty()) { feedback(words.checkCode(),true); return; }
        code.setText(proposed);
        code.setSelection(proposed.length());
        feedback(words.scanReview(),false);
    }
    private void lookup() {
        if (!search.isEnabled()) return;
        // Let the validation message remain visible above a small screen's keyboard.
        getSystemService(InputMethodManager.class).hideSoftInputFromWindow(code.getWindowToken(),0);
        code.clearFocus();
        String number=TrackCode.read(code.getText().toString());
        reset();
        if (number.isEmpty()) { feedback(words.checkCode(),true); return; }
        code.setText(number);
        code.setSelection(number.length());
        if (TrackCode.privateCode(number)) { feedback(words.needLogin(),true); return; }
        int epoch=generation;
        search.setEnabled(false);
        search.setText(words.searching());
        io.execute(()->fetch(number,epoch));
    }

    private void fetch(String number,int epoch) {
        HttpsURLConnection call=null;
        try {
            call=(HttpsURLConnection)new URL(TrackingService.URL+"?id="+URLEncoder.encode(number,"UTF-8")).openConnection();
            pending=call;
            if (epoch!=generation) return;
            call.setConnectTimeout(10000);
            call.setReadTimeout(12000);
            call.setInstanceFollowRedirects(false);
            call.setUseCaches(false);
            call.setRequestProperty("apikey",TrackingService.PUBLIC_KEY);
            call.setRequestProperty("Cache-Control","no-store");
            call.setRequestProperty("Accept","application/json");
            int status=call.getResponseCode();
            if (status!=200) {
                String reason=status==404?words.notFound():status==429?words.tooMany():
                    status==400?words.checkCode():status==401?words.needLogin():words.networkHint();
                complete(epoch,null,reason);
                return;
            }
            try (InputStream input=call.getInputStream(); ByteArrayOutputStream data=new ByteArrayOutputStream()) {
                byte[] buffer=new byte[8192];
                int n;
                while ((n=input.read(buffer))!=-1) {
                    if (epoch!=generation) return;
                    if (data.size()+n>1024*1024) throw new java.io.IOException("Unexpected response");
                    data.write(buffer,0,n);
                }
                JSONObject shipment=new JSONObject(data.toString("UTF-8")).getJSONObject("shipment");
                if (!number.equalsIgnoreCase(shipment.optString("tracking_id","")) &&
                    !number.equalsIgnoreCase(shipment.optString("id",""))) {
                    complete(epoch,null,words.notFound());
                    return;
                }
                complete(epoch,shipment,number);
            }
        } catch (Exception unavailable) {
            complete(epoch,null,words.networkHint());
        } finally {
            if (call!=null) call.disconnect();
            pending=null;
        }
    }
    private void complete(int epoch,JSONObject shipment,String value) {
        runOnUiThread(()->{
            if (isDestroyed() || isFinishing() || generation!=epoch) return;
            search.setEnabled(true);
            search.setText(words.search());
            if (shipment==null) { feedback(value,true); return; }
            showResult(shipment,value);
        });
    }
    void showResult(JSONObject shipment,String number) {
        String key=shipment.optString("status","").trim().toLowerCase(java.util.Locale.ROOT);
        JSONObject dates=shipment.optJSONObject("step_dates");
        Object stamp=dates==null?null:dates.opt("delivered");
        boolean hasDeliveryDate=stamp instanceof String && !((String)stamp).trim().isEmpty();
        int step=TrackCode.progress(key,shipment.optInt("current_step_index",0),hasDeliveryDate);
        LinearLayout card=column();
        card.setBackground(panel(PANEL,BORDER,20));
        padding(card,18,16);
        stack(card,text(words.status(),14,MUTED,false),0);
        String[] stages={words.origin(),words.onWay(),words.arrived(),words.delivered()};
        String label=step==-1?words.cancelled():step<0?words.noUpdate():stages[step];
        if (step>=0 && step<3) {
            if (key.matches("pending|created|booked")) label=words.registered();
            else if (key.equals("customs")) label=words.customs();
            else if (key.matches("at_transit_hub|arrived_hub")) label=words.transitHub();
            else if (key.equals("out_for_delivery")) label=words.courier();
        }
        TextView status=text(label,24,step<0?0xffffce9d:MINT,true);
        status.setAccessibilityHeading(true);
        stack(card,status,4);
        if (step>=0) {
            LinearLayout rail=row();
            for (int i=0;i<4;i++) {
                View bar=new View(this);
                bar.setBackground(panel(i<=step?MINT:BORDER,0,3));
                LinearLayout.LayoutParams area=new LinearLayout.LayoutParams(0,dp(6),1);
                area.setMargins(dp(2),0,dp(2),0);
                rail.addView(bar,area);
            }
            stack(card,rail,10);
        }
        String eta=shipment.optString("eta","");
        String place=shipment.optString("current_location_label","");
        if (shipment.isNull("current_location_label") || place.trim().isEmpty()) place=words.unknown();
        stack(card,text(words.location()+" · "+place,16,LIGHT,false),14);
        if (step>=0 && step<3 && eta.matches("[0-9]{4}-[0-9]{2}-[0-9]{2}.*"))
            stack(card,text(words.eta()+" · \u2066"+eta.substring(0,10)+"\u2069",16,LIGHT,false),8);
        stack(card,button(words.share(),false,()->confirm(words.share(),words.verify(),words.share(),words.cancel(),
            ()->shareNumber(number))),14);
        results.removeAllViews();
        stack(results,card,0);
        status.announceForAccessibility(status.getText());
    }
    private void shareNumber(String number) {
        Intent i=new Intent(Intent.ACTION_SEND).setType("text/plain")
            .putExtra(Intent.EXTRA_TEXT,"Globall Cloud\n"+words.number()+" · "+number+"\n"+BASE+"/#track");
        try { startActivity(Intent.createChooser(i,words.share())); }
        catch (RuntimeException unavailable) { notifyUser(words.noOpen()); }
    }
    @Override protected void onDestroy() {
        cancelRead();
        io.shutdownNow();
        super.onDestroy();
    }
}

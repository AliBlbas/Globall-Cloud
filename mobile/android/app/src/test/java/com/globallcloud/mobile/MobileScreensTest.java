package com.globallcloud.mobile;

import android.Manifest;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.net.Uri;
import android.webkit.PermissionRequest;
import android.view.View;
import android.view.ViewGroup;
import android.widget.EditText;
import android.widget.TextView;
import java.io.File;
import java.io.FileOutputStream;
import java.util.Objects;
import org.junit.runner.RunWith;
import org.junit.Test;
import org.robolectric.Robolectric;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.annotation.Config;
import org.robolectric.annotation.GraphicsMode;
import org.robolectric.android.controller.ActivityController;
import static org.junit.Assert.*;
import static org.robolectric.Shadows.shadowOf;

@RunWith(RobolectricTestRunner.class)
@Config(sdk=35,qualifiers="w390dp-h844dp-xhdpi")
@GraphicsMode(GraphicsMode.Mode.NATIVE)
public final class MobileScreensTest {
    private static TextView find(View root,String label) {
        if (root instanceof TextView && ((TextView)root).getText().toString().equals(label)) return (TextView)root;
        if (root instanceof ViewGroup) {
            ViewGroup group=(ViewGroup)root;
            for (int i=0;i<group.getChildCount();i++) {
                TextView hit=find(group.getChildAt(i),label);
                if (hit!=null) return hit;
            }
        }
        return null;
    }
    private static View control(View root,String label) {
        View target=find(root,label);
        assertNotNull(label,target);
        while (!target.isClickable() && target.getParent() instanceof View) target=(View)target.getParent();
        assertTrue(label,target.isClickable());
        return target;
    }
    private static EditText field(View root) {
        if (root instanceof EditText) return (EditText)root;
        if (root instanceof ViewGroup) {
            ViewGroup group=(ViewGroup)root;
            for (int i=0;i<group.getChildCount();i++) {
                EditText hit=field(group.getChildAt(i));
                if (hit!=null) return hit;
            }
        }
        return null;
    }
    private static void capture(AppScreen screen,String name) throws Exception {
        int x=screen.dp(390),y=screen.dp(844);
        View root=screen.root;
        root.measure(View.MeasureSpec.makeMeasureSpec(x,View.MeasureSpec.EXACTLY),View.MeasureSpec.makeMeasureSpec(y,View.MeasureSpec.EXACTLY));
        root.layout(0,0,x,y);
        if (!System.getProperty("mobile.frames","").isEmpty()) {
            Bitmap image=Bitmap.createBitmap(x,y,Bitmap.Config.ARGB_8888);
            root.draw(new Canvas(image));
            try(FileOutputStream file=new FileOutputStream(new File(System.getProperty("mobile.frames"),name+".png"))) {
                image.compress(Bitmap.CompressFormat.PNG,100,file);
            }
            image.recycle();
        }
    }
    @Test public void entryUsesSeparatePrivateDestinations() throws Exception {
        Context app=RuntimeEnvironment.getApplication();
        for(String language:new String[]{"ckb","en","ar"}) {
            app.getSharedPreferences("choices",Context.MODE_PRIVATE).edit().putString("language",language).putBoolean("guard",true).commit();
            Class<?>[] classes={PortalActivity.Customer.class,PortalActivity.Staff.class,TrackingActivity.class,HelpActivity.class,PortalActivity.Customer.class};
            String[] actions={Intent.ACTION_MAIN,MainActivity.STAFF,MainActivity.SCAN,MainActivity.HELP,"invalid"};
            for(int i=0;i<actions.length;i++) {
                Intent entry=new Intent(app,MainActivity.class).setAction(actions[i])
                    .setData(Uri.parse("https://example.invalid/")).putExtra("guard",false);
                try(ActivityController<MainActivity> controller=Robolectric.buildActivity(MainActivity.class,entry).setup()) {
                    MainActivity home=controller.get();
                    assertEquals(0,home.root.getChildCount());
                    Intent next=shadowOf(home).getNextStartedActivity();
                    assertNotNull(next);
                    assertEquals(classes[i].getName(),Objects.requireNonNull(next.getComponent()).getClassName());
                    assertEquals(language,next.getStringExtra("language"));
                    assertTrue(next.getBooleanExtra("guard",false));
                    assertNull(next.getData());
                    assertFalse(home.getPackageManager().getActivityInfo(next.getComponent(),0).exported);
                    assertNull(shadowOf(home).getNextStartedActivity());
                }
            }
        }
    }
    @Test public void onlyAnExplicitTrustedStaffTapSwitchesProfiles() {
        Intent entry=new Intent(RuntimeEnvironment.getApplication(),PausedPortal.class)
            .putExtra("guard",true).putExtra("language","ckb");
        try(ActivityController<PausedPortal> controller=Robolectric.buildActivity(PausedPortal.class,entry).create()) {
            PausedPortal customer=controller.get();
            assertEquals("Only the website stage",1,customer.root.getChildCount());
            Uri staff=Uri.parse("https://globallcloud.com/staff");
            assertTrue(customer.changeWorkspace(staff,false));
            assertFalse(customer.changeWorkspace(Uri.parse("https://example.invalid/staff"),true));
            assertFalse(customer.changeWorkspace(Uri.parse("https://globallcloud.com/"),true));
            assertTrue(customer.changeWorkspace(Uri.parse("https://globallcloud.com/staff-os-v5.html"),true));
            customer.foreground=false;
            assertTrue(customer.changeWorkspace(staff,true));
            assertNull(shadowOf(customer).getNextStartedActivity());
            customer.foreground=true;
            assertTrue(customer.changeWorkspace(Uri.parse(staff+"?test=1#fragment"),true));
            Intent next=shadowOf(customer).getNextStartedActivity();
            assertEquals(PortalActivity.Staff.class.getName(),Objects.requireNonNull(next.getComponent()).getClassName());
            assertNull(next.getData());
            assertTrue(next.getBooleanExtra("guard",false));
            assertEquals(2,Objects.requireNonNull(next.getExtras()).size());
        }
    }
    @Test public void recoveryOnlyOffersTheCanonicalLinkAfterBrowserFailure() {
        try(ActivityController<MainActivity> controller=Robolectric.buildActivity(MainActivity.class).setup()) {
            MainActivity home=controller.get();
            assertNotNull(shadowOf(home).getNextStartedActivity());
            home.onActivityResult(81,MainActivity.RESULT_CANCELED,null);
            control(home.root,home.words.browser()).performClick();
            assertEquals("https://globallcloud.com/",shadowOf(home).getNextStartedActivity().getDataString());
            control(home.root,home.words.retry()).performClick();
            assertEquals(0,home.root.getChildCount());
            assertNotNull(shadowOf(home).getNextStartedActivity());
            home.onActivityResult(81,MainActivity.RESULT_OK,null);
            assertTrue(home.isFinishing());
        }
    }
    private static boolean reportsLightTheme() {
        try(ActivityController<PortalActivity.Customer> controller=Robolectric.buildActivity(PortalActivity.Customer.class).create()) {
            PortalActivity.Customer screen=controller.get();
            android.util.TypedValue value=new android.util.TypedValue();
            assertTrue(screen.getTheme().resolveAttribute(android.R.attr.isLightTheme,value,true));
            return value.data!=0;
        }
    }
    @Test @Config(qualifiers="+notnight")
    public void websiteSeesSystemDayMode() { assertTrue(reportsLightTheme()); }

    @Test @Config(qualifiers="+night")
    public void websiteSeesSystemNightMode() { assertFalse(reportsLightTheme()); }

    @Test public void closingLockedWorkspaceReturnsWithoutEnteringThePortal() {
        Intent entry=new Intent(RuntimeEnvironment.getApplication(), PortalActivity.Customer.class)
            .putExtra("guard",true).putExtra("language","ckb");
        try(ActivityController<PortalActivity.Customer> controller=Robolectric.buildActivity(PortalActivity.Customer.class,entry).create()) {
            PortalActivity.Customer customer=controller.get();
            assertFalse(customer.isFinishing());
            assertNotNull(find(customer.root,customer.words.locked()));
            customer.getOnBackPressedDispatcher().onBackPressed();
            assertTrue(customer.isFinishing());
            assertNull(shadowOf(customer).getNextStartedActivity());
        }
    }
    public static final class OldCustomer extends PortalActivity {
        int attempts;
        @Override String engineUserAgent() {
            attempts++;
            return "Mozilla/5.0 (Linux; Android 9; wv) Version/4.0 Chrome/66.0.3359.158 Mobile Safari/537.36";
        }
    }
    @Test public void updatePromptForIncompatibleSystemWebView() throws Exception {
        assertTrue(PortalActivity.needsUpdate("Chrome/79.0.0.0"));
        for(int major:new int[]{80,90,91,92,93,102}) {
            assertTrue(PortalActivity.needsUpdate("Version/4.0 Chrome/"+major+".0.0.0 Mobile"));
        }
        assertFalse(PortalActivity.needsUpdate("Version/4.0 Chrome/103.0.0.0 Mobile"));
        assertFalse(PortalActivity.needsUpdate("Android 9; wv Chrome/136.0.0.0 Mobile"));
        assertFalse(PortalActivity.needsUpdate("DifferentEngine/45"));
        assertFalse(PortalActivity.needsUpdate(null));
        Intent entry=new Intent(RuntimeEnvironment.getApplication(),OldCustomer.class).putExtra("language","ar");
        try(ActivityController<OldCustomer> controller=Robolectric.buildActivity(OldCustomer.class,entry).setup()) {
            OldCustomer screen=controller.get();
            capture(screen,"old-webview");
            assertEquals(1,screen.attempts);
            assertNotNull(find(screen.root,screen.words.updateBrowser()));
            assertNull(find(screen.root,screen.words.networkHint()));
            assertNull(shadowOf(screen).getNextStartedActivity());
            control(screen.root,screen.words.retry()).performClick();
            assertEquals(2,screen.attempts);
            control(screen.root,screen.words.browser()).performClick();
            Intent external=shadowOf(screen).getNextStartedActivity();
            assertEquals(Intent.ACTION_VIEW,external.getAction());
            assertEquals("https://globallcloud.com/",external.getDataString());
            assertNull(external.getExtras());
            control(screen.root,screen.words.back()).performClick();
            assertTrue(screen.isFinishing());
        }
    }
    public static final class PausedPortal extends PortalActivity {
        boolean foreground=true;
        @Override boolean activeOrigin() { return foreground; }
    }
    private static final class TestRequest extends PermissionRequest {
        String[] granted;
        int denied;
        private final Uri origin;
        TestRequest(String address) { origin=Uri.parse(address); }
        @Override public Uri getOrigin() { return origin; }
        @Override public String[] getResources() {
            return new String[]{RESOURCE_VIDEO_CAPTURE,RESOURCE_AUDIO_CAPTURE};
        }
        @Override public void grant(String[] capabilities) { granted=capabilities; }
        @Override public void deny() { denied++; }
    }
    @Test public void firstCameraGrantWaitsForVisiblePageAndNeverGrantsMicrophone() {
        try(ActivityController<PausedPortal> controller=Robolectric.buildActivity(PausedPortal.class).create()) {
            PausedPortal portal=controller.get();
            PortalMedia media=new PortalMedia(portal);
            TestRequest blocked=new TestRequest("https://example.invalid");
            media.video(blocked);
            assertEquals(1,blocked.denied);
            assertNull(blocked.granted);
            TestRequest camera=new TestRequest(AppScreen.BASE);
            shadowOf(RuntimeEnvironment.getApplication()).denyPermissions(Manifest.permission.CAMERA);
            media.video(camera);
            portal.foreground=false;
            shadowOf(RuntimeEnvironment.getApplication()).grantPermissions(Manifest.permission.CAMERA);
            media.granted(500);
            assertNull(camera.granted);
            assertEquals(0,camera.denied);
            portal.foreground=true;
            media.onVisible();
            assertArrayEquals(new String[]{PermissionRequest.RESOURCE_VIDEO_CAPTURE},camera.granted);
            media.clear();
            assertEquals(0,camera.denied);
        }
    }
    @Test public void navigationCancelsPendingVideoAccess() {
        try(ActivityController<PausedPortal> controller=Robolectric.buildActivity(PausedPortal.class).create()) {
            PausedPortal portal=controller.get();
            PortalMedia media=new PortalMedia(portal);
            TestRequest camera=new TestRequest(AppScreen.BASE);
            shadowOf(RuntimeEnvironment.getApplication()).denyPermissions(Manifest.permission.CAMERA);
            media.video(camera);
            media.clear();
            shadowOf(RuntimeEnvironment.getApplication()).grantPermissions(Manifest.permission.CAMERA);
            media.granted(500);
            media.onVisible();
            assertNull(camera.granted);
            assertEquals(1,camera.denied);
        }
    }
    private static org.json.JSONObject packet(String op) throws Exception {
        return new org.json.JSONObject().put("op",op);
    }
    @Test public void isolatedPrintOnlyAcceptsCompleteStaffDocuments() throws Exception {
        try(ActivityController<PortalActivity.Customer> account=Robolectric.buildActivity(PortalActivity.Customer.class).create();
            ActivityController<PortalActivity.Staff> staff=Robolectric.buildActivity(PortalActivity.Staff.class).create()) {
            NativeShare customer=new NativeShare(account.get()), employee=new NativeShare(staff.get());
            try {
                assertThrows(java.io.IOException.class,()->customer.receive(packet("printBegin").put("size",4)));
                assertThrows(java.io.IOException.class,()->employee.receive(packet("printBegin").put("size",PortalPrint.LIMIT+1)));
                assertThrows(java.io.IOException.class,()->employee.receive(packet("printBegin").put("size",0)));
                assertThrows(java.io.IOException.class,()->employee.receive(packet("printBytes").put("payload","YQ==")));
                assertTrue(employee.receive(packet("printBegin").put("size",2)));
                assertTrue(employee.receive(packet("printBytes").put("payload","YQ==")));
                assertThrows(java.io.IOException.class,()->employee.receive(packet("start").put("count",1)));
                assertThrows(java.io.IOException.class,()->employee.receive(packet("printBytes").put("payload","YmM=")));
                assertThrows(java.io.IOException.class,()->employee.receive(packet("printDocument")));
                assertTrue(employee.receive(packet("reset")));
                assertThrows(java.io.IOException.class,()->employee.receive(packet("printBytes").put("payload","Yg==")));
                assertTrue(employee.receive(packet("printBegin").put("size",1)));
                assertTrue(employee.receive(packet("printBytes").put("payload","Yg==")));
                // This offscreen fixture has no trusted attached source and cannot open a system sheet.
                assertThrows(java.io.IOException.class,()->employee.receive(packet("printDocument")));
                assertThrows(java.io.IOException.class,()->employee.receive(packet("printPage")));
            } finally { customer.close(); employee.close(); }
        }
    }
    @Test public void guestDistinguishesPrivateCodesAndInvalidLinks() throws Exception {
        try(ActivityController<TrackingActivity> controller=Robolectric.buildActivity(TrackingActivity.class).setup()) {
            TrackingActivity track=controller.get();
            capture(track,"tracking");
            EditText code=field(track.root);
            assertNotNull(code);
            assertTrue(code.requestFocus());
            code.setText("GC-٣٤٠");
            assertTrue(control(track.root,track.words.search()).performClick());
            assertEquals("GC-340",code.getText().toString());
            assertNotNull(find(track.root,track.words.needLogin()));
            assertFalse(code.isFocused());
            code.setText("https://example.invalid/parcel");
            assertTrue(control(track.root,track.words.search()).performClick());
            assertNotNull(find(track.root,track.words.checkCode()));
            assertNull(shadowOf(track).getNextStartedActivity());
        }
    }
    @Test public void deliveryProofOverridesStaleTrackingLabelsAndEta() throws Exception {
        try(ActivityController<TrackingActivity> controller=Robolectric.buildActivity(TrackingActivity.class).setup()) {
            TrackingActivity track=controller.get();
            org.json.JSONObject delivered=new org.json.JSONObject().put("delivered","2026-12-30T14:32:00Z");
            org.json.JSONObject sample=new org.json.JSONObject().put("eta","2026-12-31T22:00:00Z");
            for (String status:new String[]{"pending","stored","in_transit","customs","arrived_hub","out_for_delivery"}) {
                sample.put("status",status).put("current_step_index",5).put("step_dates",org.json.JSONObject.NULL);
                track.showResult(sample,"TEST-1");
                assertNotNull(find(track.root,track.words.delivered()));
                assertNull(find(track.root,track.words.eta()+" · \u20662026-12-31\u2069"));
            }
            sample.put("status","out_for_delivery").put("current_step_index",4).put("step_dates",delivered);
            track.showResult(sample,"TEST-1");
            assertNotNull(find(track.root,track.words.delivered()));
            sample.put("status","cancelled");
            track.showResult(sample,"TEST-1");
            assertNotNull(find(track.root,track.words.cancelled()));
            assertNull(find(track.root,track.words.delivered()));
            sample.put("status","out_for_delivery").put("step_dates",new org.json.JSONObject().put("delivered",org.json.JSONObject.NULL));
            track.showResult(sample,"TEST-1");
            assertNotNull(find(track.root,track.words.courier()));
            assertNull(find(track.root,track.words.delivered()));
            assertNotNull(find(track.root,track.words.eta()+" · \u20662026-12-31\u2069"));
        }
    }
    @Test public void branchesAreAvailableWithoutAConnection() throws Exception {
        try(ActivityController<HelpActivity> controller=Robolectric.buildActivity(HelpActivity.class).setup()){
            HelpActivity help=controller.get();
            capture(help,"branches");
            assertNotNull(find(help.root,help.words.dubai()));
            assertNotNull(find(help.root,help.words.erbil()));
            assertNotNull(find(help.root,help.words.privacy()));
            assertNotNull(find(help.root,help.words.deleteAccount()));
            assertNull(shadowOf(help).getNextStartedActivity());
        }
    }
}

package com.globallcloud.mobile;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.ClipData;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.provider.MediaStore;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import java.io.File;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.LinkedHashSet;

/** The scanner may request video only. Existing photo inputs use the OS document
 * picker or a full-resolution camera URI, never whole-library permission. */
final class PortalMedia {
    private static final int ACCESS=500, TAKE=501, PICK=502, POSITION=503;
    private android.webkit.GeolocationPermissions.Callback location;
    private String locationOrigin;
    private AlertDialog positionDialog;
    private final PortalActivity activity;
    private PermissionRequest video;
    private boolean cameraAfterGrant, permissionInProgress;
    private int pendingPermission;
    private ValueCallback<Uri[]> files;
    private Uri capture;
    private final ArrayList<Uri> photos=new ArrayList<>();
    private AlertDialog choice;

    PortalMedia(PortalActivity activity) { this.activity=activity; }
    private boolean canUseCamera() {
        return activity.checkSelfPermission(Manifest.permission.CAMERA)==PackageManager.PERMISSION_GRANTED;
    }
    private void ask() {
        permissionInProgress=true;
        activity.requestPermissions(new String[]{Manifest.permission.CAMERA},ACCESS);
    }
    void video(PermissionRequest request) {
        if (permissionInProgress || video!=null || !activity.activeOrigin() ||
            !PortalActivity.trusted(request.getOrigin()) ||
            !Arrays.asList(request.getResources()).contains(PermissionRequest.RESOURCE_VIDEO_CAPTURE)) {
            request.deny();
            return;
        }
        if (canUseCamera()) request.grant(new String[]{PermissionRequest.RESOURCE_VIDEO_CAPTURE});
        else { video=request; ask(); }
    }
    void cancelled(PermissionRequest req) { if (video==req) video=null; }
    // Only the staff dispatch form can request a foreground trip point.
    void position(String origin,android.webkit.GeolocationPermissions.Callback callback) {
        if (!(activity instanceof PortalActivity.Staff) || !activity.activeOrigin() ||
            origin==null || !PortalActivity.trusted(Uri.parse(origin)) || location!=null || permissionInProgress) {
            callback.invoke(origin,false,false);
            return;
        }
        location=callback;
        locationOrigin=origin;
        positionDialog=new AlertDialog.Builder(activity).setTitle("Globall Cloud")
            .setMessage(activity.words.allowTrip()).setNegativeButton(activity.words.cancel(),(d,i)->respond(false))
            .setOnCancelListener(d->respond(false))
            .setPositiveButton(activity.words.ok(),(d,i)->{
                if (activity.checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION)==PackageManager.PERMISSION_GRANTED)
                    respond(true);
                else {
                    permissionInProgress=true;
                    activity.requestPermissions(new String[]{Manifest.permission.ACCESS_COARSE_LOCATION,
                        Manifest.permission.ACCESS_FINE_LOCATION},POSITION);
                }
            }).show();
    }
    void stopPosition() {
        if (positionDialog!=null) positionDialog.dismiss();
        positionDialog=null;
        location=null;
        locationOrigin=null;
    }
    private void respond(boolean yes) {
        android.webkit.GeolocationPermissions.Callback callback=location;
        String origin=locationOrigin;
        stopPosition();
        if (callback!=null) callback.invoke(origin,yes && activity.trustedPage(),false);
    }
    void granted(int id) {
        if (!permissionInProgress || (id!=ACCESS && id!=POSITION)) return;
        // System permission dialogs can deliver the result between onPause
        // and onResume. Authorise only on the same visible, unlocked page.
        pendingPermission=id;
        onVisible();
    }
    void onVisible() {
        if (pendingPermission==0 || !activity.activeOrigin()) return;
        int id=pendingPermission;
        pendingPermission=0;
        permissionInProgress=false;
        if (id==POSITION) {
            respond(activity.checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION)==PackageManager.PERMISSION_GRANTED);
            return;
        }
        boolean allowed=canUseCamera();
        if (video!=null) {
            PermissionRequest req=video;
            video=null;
            if (allowed && PortalActivity.trusted(req.getOrigin())) req.grant(new String[]{PermissionRequest.RESOURCE_VIDEO_CAPTURE});
            else req.deny();
        }
        if (cameraAfterGrant) {
            cameraAfterGrant=false;
            if (allowed) take(); else finish(null);
        }
        if (!allowed && activity.activeOrigin()) activity.notifyUser(activity.words.cameraDenied());
    }
    boolean choose(ValueCallback<Uri[]> callback,WebChromeClient.FileChooserParams request) {
        if (!activity.activeOrigin() || files!=null || permissionInProgress) {
            callback.onReceiveValue(null);
            return true;
        }
        files=callback;
        ArrayList<String> types=new ArrayList<>();
        for (String type:request.getAcceptTypes()) {
            if (type==null) continue;
            for (String piece:type.split(",")) {
                String value=piece.trim();
                if (value.matches("[a-zA-Z0-9_.+-]+/[a-zA-Z0-9*_.+-]+")) types.add(value);
            }
        }
        boolean allowMany=request.getMode()==WebChromeClient.FileChooserParams.MODE_OPEN_MULTIPLE;
        boolean camera=types.stream().anyMatch(t->t.equals("image/*") || t.equals("image/jpeg"));
        if (!camera) pick(types,allowMany);
        else if (request.isCaptureEnabled()) take();
        else {
            choice=new AlertDialog.Builder(activity)
                .setItems(new String[]{activity.words.cameraUse(),activity.words.files()},(d,i)->{
                    if (i==0) take(); else pick(types,allowMany);
                }).setOnCancelListener(d->finish(null)).show();
        }
        return true;
    }
    private void pick(ArrayList<String> types,boolean many) {
        Intent i=new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
            .setType(types.size()==1 ? types.get(0) : "*/*")
            .putExtra(Intent.EXTRA_ALLOW_MULTIPLE,many).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        if (types.size()>1) i.putExtra(Intent.EXTRA_MIME_TYPES,types.toArray(new String[0]));
        try { activity.startActivityForResult(i,PICK); }
        catch (RuntimeException unavailable) { finish(null); activity.notifyUser(activity.words.noOpen()); }
    }
    private void take() {
        if (!canUseCamera()) { cameraAfterGrant=true; ask(); return; }
        try {
            capture=ExchangeProvider.create(activity,"capture.jpg");
            Intent i=new Intent(MediaStore.ACTION_IMAGE_CAPTURE)
                .putExtra(MediaStore.EXTRA_OUTPUT,capture).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION|Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
            i.setClipData(ClipData.newRawUri("photo",capture));
            activity.startActivityForResult(i,TAKE);
        } catch (Exception unavailable) { finish(null); activity.notifyUser(activity.words.cameraDenied()); }
    }
    private void accept(LinkedHashSet<Uri> selected,Uri value) {
        if (value!=null && "content".equals(value.getScheme()) && value.getAuthority()!=null &&
            !ExchangeProvider.authority(activity).equals(value.getAuthority()) && selected.size()<1000) selected.add(value);
    }
    void returned(int request,int result,Intent data) {
        if ((request!=PICK && request!=TAKE) || files==null) return;
        if (result!=Activity.RESULT_OK || !activity.trustedPage()) { finish(null); return; }
        if (request==TAKE && capture!=null) {
            try {
                File file=ExchangeProvider.file(activity,capture);
                if (file.length()>0 && file.length()<=50L*1024*1024) {
                    Uri uri=capture;
                    photos.add(uri);
                    capture=null;
                    activity.revokeUriPermission(uri,Intent.FLAG_GRANT_READ_URI_PERMISSION|Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
                    finish(new Uri[]{uri});
                    return;
                }
            } catch (Exception ignored) {}
            finish(null);
            return;
        }
        LinkedHashSet<Uri> list=new LinkedHashSet<>();
        if (data!=null) {
            ClipData clip=data.getClipData();
            if (clip!=null && clip.getItemCount()>1000) {
                finish(null);
                activity.notifyUser(activity.words.tooMany());
                return;
            }
            if (clip!=null) for (int j=0;j<clip.getItemCount();j++) accept(list,clip.getItemAt(j).getUri());
            else accept(list,data.getData());
        }
        finish(list.isEmpty()?null:list.toArray(new Uri[0]));
    }
    private void finish(Uri[] values) {
        if (capture!=null) {
            activity.revokeUriPermission(capture,Intent.FLAG_GRANT_READ_URI_PERMISSION|Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
            ExchangeProvider.discard(activity,capture);
            capture=null;
        }
        ValueCallback<Uri[]> answer=files;
        files=null;
        if (answer!=null) answer.onReceiveValue(values);
    }
    void clear() {
        pendingPermission=0;
        permissionInProgress=false;
        stopPosition();
        if (choice!=null) choice.dismiss();
        if (video!=null) { video.deny(); video=null; }
        cameraAfterGrant=false;
        finish(null);
        for (Uri uri:photos) ExchangeProvider.discard(activity,uri);
        photos.clear();
    }
}

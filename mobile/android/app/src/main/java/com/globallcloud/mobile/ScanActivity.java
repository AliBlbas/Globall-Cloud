package com.globallcloud.mobile;

import android.Manifest;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.graphics.ImageFormat;
import android.graphics.Matrix;
import android.graphics.SurfaceTexture;
import android.hardware.camera2.CameraCaptureSession;
import android.hardware.camera2.CameraCharacteristics;
import android.hardware.camera2.CameraDevice;
import android.hardware.camera2.CameraManager;
import android.hardware.camera2.CaptureRequest;
import android.hardware.camera2.params.StreamConfigurationMap;
import android.media.Image;
import android.media.ImageReader;
import android.os.Bundle;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.SystemClock;
import android.util.Size;
import android.view.Gravity;
import android.view.Surface;
import android.view.TextureView;
import android.view.View;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;
import java.util.Arrays;

public final class ScanActivity extends AppScreen implements TextureView.SurfaceTextureListener {
    private TextureView preview;
    private HandlerThread thread;
    private Handler worker;
    private CameraDevice device;
    private CameraCaptureSession session;
    private ImageReader reader;
    private Surface screen;
    private int sensor, generation;
    private Size size;
    private boolean active, opening;
    private volatile boolean answered;

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        toolbar(words.camera(),this::finish);
        FrameLayout box=new FrameLayout(this);
        root.addView(box,new LinearLayout.LayoutParams(FULL,0,1));
        preview=new TextureView(this);
        preview.setSurfaceTextureListener(this);
        box.addView(preview,FULL,FULL);
        View guide=new View(this);
        guide.setBackground(panel(0, MINT,18));
        FrameLayout.LayoutParams target=new FrameLayout.LayoutParams(FULL,dp(158),Gravity.CENTER);
        target.setMargins(dp(24),0,dp(24),0);
        box.addView(guide,target);
        TextView prompt=text(words.cameraHint(),16,LIGHT,true);
        prompt.setGravity(Gravity.CENTER);
        padding(prompt,18,18);
        root.addView(prompt,FULL,AUTO);
    }
    @Override protected void onResume() {
        super.onResume();
        active=true;
        if (preview.isAvailable()) start();
    }
    @Override protected void onPause() {
        active=false;
        stop();
        super.onPause();
    }
    @Override public void onSurfaceTextureAvailable(SurfaceTexture texture,int width,int height) { start(); }
    @Override public void onSurfaceTextureSizeChanged(SurfaceTexture texture,int width,int height) { fitPreview(); }
    @Override public boolean onSurfaceTextureDestroyed(SurfaceTexture texture) { stop(); return true; }
    @Override public void onSurfaceTextureUpdated(SurfaceTexture texture) {}
    @Override public void onConfigurationChanged(Configuration config) {
        super.onConfigurationChanged(config);
        preview.post(this::fitPreview);
    }

    private void stop() {
        generation++;
        opening=false;
        if (session!=null) { session.close(); session=null; }
        if (device!=null) { device.close(); device=null; }
        if (reader!=null) { reader.close(); reader=null; }
        if (screen!=null) { screen.release(); screen=null; }
        if (thread!=null) { thread.quitSafely(); thread=null; }
    }
    private void fail(int epoch) {
        if (generation!=epoch || !active || answered || isFinishing()) return;
        notifyUser(words.cameraDenied());
        finish();
    }

    private Size commonSize(StreamConfigurationMap map) {
        if (map==null) return null;
        Size chosen=null;
        long score=Long.MAX_VALUE;
        for (Size frame:map.getOutputSizes(ImageFormat.YUV_420_888)) {
            if (!Arrays.asList(map.getOutputSizes(SurfaceTexture.class)).contains(frame)) continue;
            long delta=Math.abs((long)frame.getHeight()*frame.getWidth()-1280*720);
            if (delta<score && frame.getWidth()<=1920 && frame.getHeight()<=1440) {
                chosen=frame;
                score=delta;
            }
        }
        return chosen;
    }
    private void start() {
        if (!active || opening || device!=null || answered) return;
        final int epoch=++generation;
        opening=true;
        try {
            CameraManager cameras=getSystemService(CameraManager.class);
            String selected=null;
            for (String id:cameras.getCameraIdList()) {
                CameraCharacteristics c=cameras.getCameraCharacteristics(id);
                Integer lens=c.get(CameraCharacteristics.LENS_FACING);
                if (lens==null || lens!=CameraCharacteristics.LENS_FACING_BACK) continue;
                size=commonSize(c.get(CameraCharacteristics.SCALER_STREAM_CONFIGURATION_MAP));
                if (size==null) continue;
                selected=id;
                Integer orientation=c.get(CameraCharacteristics.SENSOR_ORIENTATION);
                sensor=orientation==null?90:orientation;
                break;
            }
            if (selected==null || checkSelfPermission(Manifest.permission.CAMERA)!=PackageManager.PERMISSION_GRANTED) {
                fail(epoch);
                return;
            }
            thread=new HandlerThread("label-reader");
            thread.start();
            worker=new Handler(thread.getLooper());
            cameras.openCamera(selected,new CameraDevice.StateCallback(){
                @Override public void onOpened(CameraDevice opened){
                    if (!active || generation!=epoch) { opened.close(); return; }
                    device=opened;
                    connect(epoch);
                }
                @Override public void onDisconnected(CameraDevice d){d.close(); fail(epoch);}
                @Override public void onError(CameraDevice d,int reason){d.close(); fail(epoch);}
            },null);
        } catch (Exception unavailable) { fail(epoch); }
    }
    private void fitPreview() {
        if (size==null || preview.getWidth()==0 || preview.getHeight()==0) return;
        float w=preview.getWidth(),h=preview.getHeight();
        int angle=(getWindowManager().getDefaultDisplay().getRotation()*90)%360;
        int relative=(sensor-angle+360)%360;
        boolean transpose=relative==90 || relative==270;
        float bw=transpose?size.getHeight():size.getWidth(),bh=transpose?size.getWidth():size.getHeight();
        float scale=Math.max(w/bw,h/bh);
        Matrix m=new Matrix();
        boolean sideways=angle%180==90;
        m.setScale((sideways?bh:bw)*scale/w,(sideways?bw:bh)*scale/h,w/2,h/2);
        m.postRotate(-angle,w/2,h/2);
        preview.setTransform(m);
    }
    private void connect(int epoch) {
        try {
            SurfaceTexture texture=preview.getSurfaceTexture();
            texture.setDefaultBufferSize(size.getWidth(),size.getHeight());
            fitPreview();
            screen=new Surface(texture);
            reader=ImageReader.newInstance(size.getWidth(),size.getHeight(),ImageFormat.YUV_420_888,3);
            BarcodeReader scanner=new BarcodeReader();
            reader.setOnImageAvailableListener(new ImageReader.OnImageAvailableListener(){
                long last;
                @Override public void onImageAvailable(ImageReader source) {
                    try (Image image=source.acquireLatestImage()) {
                        if (image==null || answered || SystemClock.elapsedRealtime()-last<130) return;
                        last=SystemClock.elapsedRealtime();
                        Image.Plane lum=image.getPlanes()[0];
                        if (lum.getPixelStride()!=1) return;
                        java.nio.ByteBuffer bytes=lum.getBuffer();
                        byte[] data=new byte[bytes.remaining()];
                        bytes.get(data);
                        String raw=scanner.read(data,image.getWidth(),image.getHeight(),lum.getRowStride());
                        if (raw==null) return;
                        String result=TrackCode.read(raw);
                        if (result.isEmpty()) return;
                        runOnUiThread(()->{
                            if (epoch!=generation || !active || answered) return;
                            answered=true;
                            setResult(RESULT_OK,new Intent().putExtra("number",result));
                            finish();
                        });
                    } catch (IllegalStateException closed) { /* camera was just closed */ }
                }
            },worker);
            CaptureRequest.Builder shot=device.createCaptureRequest(CameraDevice.TEMPLATE_PREVIEW);
            shot.addTarget(screen);
            shot.addTarget(reader.getSurface());
            shot.set(CaptureRequest.CONTROL_AF_MODE,CaptureRequest.CONTROL_AF_MODE_CONTINUOUS_PICTURE);
            device.createCaptureSession(Arrays.asList(screen,reader.getSurface()),new CameraCaptureSession.StateCallback(){
                @Override public void onConfigured(CameraCaptureSession live) {
                    if (epoch!=generation || !active) { live.close(); return; }
                    session=live;
                    try { live.setRepeatingRequest(shot.build(),null,worker); }
                    catch (Exception error) { fail(epoch); }
                }
                @Override public void onConfigureFailed(CameraCaptureSession live) { fail(epoch); }
            },null);
        } catch (Exception error) { fail(epoch); }
    }
}

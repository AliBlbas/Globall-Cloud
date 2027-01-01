package com.globallcloud.mobile;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;
import android.webkit.MimeTypeMap;
import java.io.File;
import java.io.FileNotFoundException;
import java.io.IOException;
import java.util.List;
import java.util.Locale;
import java.util.UUID;

/** Only explicitly granted, single, random cache files may cross the app boundary. */
public final class ExchangeProvider extends ContentProvider {
    private static final long MAX_AGE=6L*3600*1000;
    private static File folder(Context ctx) { return new File(ctx.getCacheDir(),"outgoing"); }
    static String authority(Context ctx) { return ctx.getPackageName()+".exchange"; }

    static Uri create(Context ctx, String name) throws IOException {
        if (!name.matches("[a-zA-Z0-9_-]{1,90}\\.(jpg|png|webp|pdf)")) throw new IOException("File name invalid");
        String id=UUID.randomUUID().toString();
        File dir=folder(ctx);
        if (!dir.isDirectory() && !dir.mkdirs()) throw new IOException("No cache directory");
        File file=new File(dir,id);
        if (!file.createNewFile()) throw new IOException("Could not create temporary attachment");
        return new Uri.Builder().scheme("content").authority(authority(ctx)).appendPath(id).appendPath(name).build();
    }
    static File file(Context ctx, Uri uri) throws FileNotFoundException {
        List<String> parts=uri.getPathSegments();
        if (!"content".equals(uri.getScheme()) || !authority(ctx).equals(uri.getAuthority()) ||
            parts.size()!=2 || !parts.get(0).matches("[a-f0-9-]{36}") ||
            !parts.get(1).matches("[a-zA-Z0-9_-]{1,90}\\.(jpg|png|webp|pdf)"))
            throw new FileNotFoundException("Unsupported content");
        File f=new File(folder(ctx),parts.get(0));
        if (!f.isFile() || System.currentTimeMillis()-f.lastModified()>MAX_AGE)
            throw new FileNotFoundException("Attachment expired");
        return f;
    }
    static void discard(Context ctx,Uri uri) {
        if (uri==null) return;
        try { file(ctx,uri).delete(); } catch (FileNotFoundException ignored) {}
    }
    static void prune(Context ctx) {
        File[] old=folder(ctx).listFiles();
        if (old==null) return;
        long expired=System.currentTimeMillis()-MAX_AGE;
        for (File candidate:old)
            if (candidate.isFile() && candidate.lastModified()<expired) candidate.delete();
    }
    @Override public boolean onCreate() { return true; }
    @Override public String getType(Uri uri) {
        try { file(getContext(),uri); }
        catch (FileNotFoundException missing) { return null; }
        String name=uri.getLastPathSegment();
        return MimeTypeMap.getSingleton().getMimeTypeFromExtension(name.substring(name.lastIndexOf('.')+1).toLowerCase(Locale.ROOT));
    }
    @Override public ParcelFileDescriptor openFile(Uri uri, String mode) throws FileNotFoundException {
        File f=file(getContext(),uri);
        boolean capture="capture.jpg".equals(uri.getLastPathSegment());
        if ("r".equals(mode)) return ParcelFileDescriptor.open(f, ParcelFileDescriptor.MODE_READ_ONLY);
        if (capture && ("w".equals(mode) || "wt".equals(mode) || "rw".equals(mode) || "rwt".equals(mode)))
            return ParcelFileDescriptor.open(f, ParcelFileDescriptor.MODE_READ_WRITE | ParcelFileDescriptor.MODE_TRUNCATE);
        throw new FileNotFoundException("Read only");
    }
    @Override public Cursor query(Uri uri,String[] columns,String where,String[] args,String sort) {
        try {
            File f=file(getContext(),uri);
            String[] projection=columns==null ? new String[]{OpenableColumns.DISPLAY_NAME,OpenableColumns.SIZE} : columns;
            MatrixCursor rows=new MatrixCursor(projection);
            MatrixCursor.RowBuilder row=rows.newRow();
            for (String key:projection) {
                if (OpenableColumns.DISPLAY_NAME.equals(key)) row.add(uri.getLastPathSegment());
                else if (OpenableColumns.SIZE.equals(key)) row.add(f.length());
                else row.add(null);
            }
            return rows;
        } catch (FileNotFoundException missing) { return null; }
    }
    @Override public Uri insert(Uri u, ContentValues c) { throw new UnsupportedOperationException(); }
    @Override public int delete(Uri u, String s, String[] a) { throw new UnsupportedOperationException(); }
    @Override public int update(Uri u, ContentValues c, String s, String[] a) { throw new UnsupportedOperationException(); }
}

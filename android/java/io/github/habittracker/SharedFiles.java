package io.github.habittracker;

import android.content.ClipData;
import android.content.ContentProvider;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;

import java.io.File;
import java.io.FileNotFoundException;
import java.io.IOException;
import java.nio.file.Files;

/**
 * The file being sent to another app. Only the app the user picks can read it, and only the last one is kept: the
 * next takes its place.
 */
public final class SharedFiles extends ContentProvider {
    private static File folder(Context context) {
        return new File(context.getCacheDir(), "sent");
    }

    /** The way to choose the app that receives the file. */
    static Intent send(Context context, String name, String type, byte[] content) throws IOException {
        if (!name.matches("[\\w.-]+")) throw new IllegalArgumentException(name);
        File folder = folder(context);
        File[] old = folder.listFiles();
        if (old != null) for (File file : old) Files.delete(file.toPath());
        Files.createDirectories(folder.toPath());
        Files.write(new File(folder, name).toPath(), content);
        Uri uri = new Uri.Builder().scheme("content").authority(context.getPackageName() + ".sent").appendPath(name).build();
        Intent send = new Intent(Intent.ACTION_SEND).setType(type).putExtra(Intent.EXTRA_STREAM, uri)
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        send.setClipData(ClipData.newRawUri(name, uri)); // the preview may read it too
        return Intent.createChooser(send, null);
    }

    private File file(Uri uri) throws FileNotFoundException {
        String name = String.valueOf(uri.getLastPathSegment());
        File file = new File(folder(getContext()), name);
        if (!name.matches("[\\w.-]+") || !file.isFile()) throw new FileNotFoundException(name);
        return file;
    }

    @Override
    public boolean onCreate() {
        return true;
    }

    @Override
    public ParcelFileDescriptor openFile(Uri uri, String mode) throws FileNotFoundException {
        return ParcelFileDescriptor.open(file(uri), ParcelFileDescriptor.MODE_READ_ONLY);
    }

    @Override
    public Cursor query(Uri uri, String[] columns, String where, String[] args, String order) {
        String[] asked = columns != null ? columns : new String[] {OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE};
        MatrixCursor out = new MatrixCursor(asked);
        try {
            File file = file(uri);
            Object[] row = new Object[asked.length];
            for (int i = 0; i < asked.length; i++) {
                row[i] = asked[i].equals(OpenableColumns.DISPLAY_NAME) ? file.getName() : asked[i].equals(OpenableColumns.SIZE) ? file.length() : null;
            }
            out.addRow(row);
        } catch (FileNotFoundException e) {
            // no rows
        }
        return out;
    }

    @Override
    public String getType(Uri uri) {
        String name = String.valueOf(uri.getLastPathSegment());
        return name.endsWith(".png") ? "image/png" : name.endsWith(".csv") ? "text/csv"
            : name.endsWith(".xlsx") ? "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" : "application/octet-stream";
    }

    @Override
    public Uri insert(Uri uri, ContentValues values) {
        throw new UnsupportedOperationException();
    }

    @Override
    public int delete(Uri uri, String where, String[] args) {
        throw new UnsupportedOperationException();
    }

    @Override
    public int update(Uri uri, ContentValues values, String where, String[] args) {
        throw new UnsupportedOperationException();
    }
}

package app.kobosync.web;

import android.Manifest;
import android.app.DownloadManager;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.ContentValues;
import android.content.Context;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.URLUtil;
import android.webkit.WebView;
import android.widget.Toast;

import com.getcapacitor.BridgeActivity;

import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;

public class MainActivity extends BridgeActivity {

    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        WebView web = getBridge().getWebView();
        web.addJavascriptInterface(new Saver(this), "KoboAndroid");
        // O próximo episódio de um audiobook tem de arrancar sozinho, sem novo toque.
        web.getSettings().setMediaPlaybackRequiresUserGesture(false);

        // Descarregamentos normais do site (por exemplo a exportação do Excel pelo administrador).
        web.setDownloadListener((url, userAgent, contentDisposition, mimeType, contentLength) -> {
            if (url == null || !url.startsWith("http")) return;
            try {
                DownloadManager.Request req = new DownloadManager.Request(Uri.parse(url));
                String cookies = CookieManager.getInstance().getCookie(url);
                if (cookies != null) req.addRequestHeader("Cookie", cookies);
                req.addRequestHeader("User-Agent", userAgent);
                req.setMimeType(mimeType);
                req.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
                req.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS,
                        URLUtil.guessFileName(url, contentDisposition, mimeType));
                ((DownloadManager) getSystemService(Context.DOWNLOAD_SERVICE)).enqueue(req);
                Toast.makeText(this, "A descarregar para Transferências…", Toast.LENGTH_SHORT).show();
            } catch (Exception e) {
                Toast.makeText(this, "Não foi possível descarregar o ficheiro.", Toast.LENGTH_LONG).show();
            }
        });
    }

    /** Ponte usada pelo site para guardar ficheiros gerados no telemóvel (blobs não passam pelo descarregador). */
    public static class Saver {
        private final Context ctx;
        Saver(Context ctx) { this.ctx = ctx; }

        /** O site avisa quando um audiobook começa a tocar: serviço em primeiro plano para o som não parar com o ecrã bloqueado. */
        @JavascriptInterface
        public void audioPlaying(String title) {
            try {
                if (Build.VERSION.SDK_INT >= 33 && ctx instanceof android.app.Activity
                        && ctx.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
                    ((android.app.Activity) ctx).requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, 7);
                }
                Intent i = new Intent(ctx, AudioKeepAliveService.class).putExtra(AudioKeepAliveService.EXTRA_TITLE, title);
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) ctx.startForegroundService(i); else ctx.startService(i);
            } catch (Exception ignored) { /* sem serviço, o som continua enquanto o sistema deixar */ }
        }

        @JavascriptInterface
        public void audioStopped() {
            try { ctx.stopService(new Intent(ctx, AudioKeepAliveService.class)); } catch (Exception ignored) { }
        }

        @JavascriptInterface
        public boolean save(String base64, String name, String mime) {
            try {
                byte[] data = Base64.decode(base64, Base64.DEFAULT);
                String safe = name.replaceAll("[\\\\/:*?\"<>|]", "_");
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    ContentValues v = new ContentValues();
                    v.put(MediaStore.Downloads.DISPLAY_NAME, safe);
                    v.put(MediaStore.Downloads.MIME_TYPE, mime == null || mime.isEmpty() ? "application/octet-stream" : mime);
                    v.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
                    Uri uri = ctx.getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, v);
                    if (uri == null) return false;
                    try (OutputStream out = ctx.getContentResolver().openOutputStream(uri)) {
                        if (out == null) return false;
                        out.write(data);
                    }
                } else {
                    File dir = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS);
                    //noinspection ResultOfMethodCallIgnored
                    dir.mkdirs();
                    try (FileOutputStream out = new FileOutputStream(new File(dir, safe))) {
                        out.write(data);
                    }
                }
                return true;
            } catch (Exception e) {
                return false;
            }
        }
    }
}

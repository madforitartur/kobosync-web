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

        // ── Leitor de audiobooks nativo (continua a tocar com o ecrã bloqueado) ──
        @JavascriptInterface
        public boolean audioAvailable() { return true; }

        /** json: { items: [{id,title,artist,image,url,startMs}], index, startMs } */
        @JavascriptInterface
        public void audioLoad(String json) {
            if (Build.VERSION.SDK_INT >= 33 && ctx instanceof android.app.Activity
                    && ctx.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
                ((android.app.Activity) ctx).requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, 7);
            }
            AudioEngine.post(() -> {
                try { ctx.startService(new Intent(ctx, AudioPlayerService.class)); } catch (Exception ignored) { }
                AudioEngine.load(ctx, json);
            });
        }

        @JavascriptInterface public void audioToggle() { AudioEngine.post(() -> { androidx.media3.exoplayer.ExoPlayer p = AudioEngine.player(ctx); if (p.isPlaying()) p.pause(); else { if (p.getPlaybackState() == androidx.media3.common.Player.STATE_IDLE) p.prepare(); p.play(); } }); }
        @JavascriptInterface public void audioPause() { AudioEngine.post(() -> AudioEngine.player(ctx).pause()); }
        @JavascriptInterface public void audioSeekTo(long ms) { AudioEngine.post(() -> AudioEngine.player(ctx).seekTo(Math.max(0, ms))); }
        @JavascriptInterface public void audioSeekBy(long ms) { AudioEngine.post(() -> { androidx.media3.exoplayer.ExoPlayer p = AudioEngine.player(ctx); p.seekTo(Math.max(0, p.getCurrentPosition() + ms)); }); }
        @JavascriptInterface public void audioNext() { AudioEngine.post(() -> AudioEngine.player(ctx).seekToNextMediaItem()); }
        @JavascriptInterface public void audioPrev() { AudioEngine.post(() -> AudioEngine.player(ctx).seekToPreviousMediaItem()); }
        @JavascriptInterface public void audioSetSpeed(float s) { AudioEngine.post(() -> AudioEngine.player(ctx).setPlaybackSpeed(s)); }
        @JavascriptInterface public String audioState() { return AudioEngine.state(); }
        @JavascriptInterface public String audioSavedPositions() { AudioEngine.ensurePrefs(ctx); return AudioEngine.savedPositions(); }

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

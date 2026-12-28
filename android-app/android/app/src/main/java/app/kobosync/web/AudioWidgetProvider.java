package app.kobosync.web;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.os.Build;
import android.widget.RemoteViews;

import androidx.media3.exoplayer.ExoPlayer;

/** Widget do ecrã inicial: título do audiobook e botões anterior / tocar-pausar / seguinte. */
public class AudioWidgetProvider extends AppWidgetProvider {
    static final String ACTION_TOGGLE = "app.kobosync.web.widget.TOGGLE";
    static final String ACTION_NEXT = "app.kobosync.web.widget.NEXT";
    static final String ACTION_PREV = "app.kobosync.web.widget.PREV";

    @Override
    public void onUpdate(Context context, AppWidgetManager manager, int[] ids) { update(context); }

    @Override
    public void onReceive(Context context, Intent intent) {
        super.onReceive(context, intent);
        String a = intent.getAction();
        if (!ACTION_TOGGLE.equals(a) && !ACTION_NEXT.equals(a) && !ACTION_PREV.equals(a)) return;
        final Context app = context.getApplicationContext();
        AudioEngine.post(() -> {
            ExoPlayer p = AudioEngine.player(app);
            if (p.getMediaItemCount() == 0) {
                // A app foi fechada: retoma a última audição guardada; sem nenhuma, abre a app.
                if (!ACTION_TOGGLE.equals(a) || !AudioEngine.restoreLast(app)) {
                    app.startActivity(new Intent(app, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
                    return;
                }
                try { app.startService(new Intent(app, AudioPlayerService.class)); } catch (Exception ignored) { }
                update(app);
                return;
            }
            try { app.startService(new Intent(app, AudioPlayerService.class)); } catch (Exception ignored) { }
            if (ACTION_NEXT.equals(a)) p.seekToNextMediaItem();
            else if (ACTION_PREV.equals(a)) p.seekToPreviousMediaItem();
            else if (p.isPlaying()) p.pause();
            else { if (p.getPlaybackState() == ExoPlayer.STATE_IDLE) p.prepare(); p.play(); }
        });
    }

    private static PendingIntent broadcast(Context c, String action) {
        Intent i = new Intent(c, AudioWidgetProvider.class).setAction(action);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M ? PendingIntent.FLAG_IMMUTABLE : 0);
        return PendingIntent.getBroadcast(c, action.hashCode(), i, flags);
    }

    private static final java.util.Map<String, Bitmap> COVERS = new java.util.concurrent.ConcurrentHashMap<>();
    private static final java.util.Set<String> LOADING = new java.util.HashSet<>();

    /** Descarrega a capa (pequena, para caber no limite dos widgets) e redesenha. */
    private static void fetchCover(final Context c, final String url) {
        synchronized (LOADING) { if (!LOADING.add(url)) return; }
        new Thread(() -> {
            try {
                java.net.HttpURLConnection con = (java.net.HttpURLConnection) new java.net.URL(url).openConnection();
                con.setConnectTimeout(8000); con.setReadTimeout(8000);
                Bitmap full = BitmapFactory.decodeStream(con.getInputStream());
                if (full != null) {
                    int max = 240, w = full.getWidth(), h = full.getHeight();
                    float k = Math.min(1f, (float) max / Math.max(w, h));
                    Bitmap small = k < 1f ? Bitmap.createScaledBitmap(full, Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k)), true) : full;
                    synchronized (COVERS) { COVERS.put(url, small); }
                    AudioEngine.post(() -> update(c));
                }
            } catch (Exception ignored) {
            } finally { synchronized (LOADING) { LOADING.remove(url); } }
        }).start();
    }

    /** Redesenha todos os widgets com o estado atual do leitor. */
    static void update(Context ctx) {
        try {
            Context c = ctx.getApplicationContext();
            AppWidgetManager mgr = AppWidgetManager.getInstance(c);
            int[] ids = mgr.getAppWidgetIds(new ComponentName(c, AudioWidgetProvider.class));
            if (ids == null || ids.length == 0) return;
            RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.widget_audio);
            String[] info = AudioEngine.nowInfo(c);
            boolean has = info != null;
            v.setTextViewText(R.id.widget_title, has && !info[0].isEmpty() ? info[0] : "Audiobooks");
            v.setTextViewText(R.id.widget_sub, has ? (AudioEngine.isPlaying() ? "A reproduzir" : "Em pausa · toca para continuar") : "Abre a app e escolhe um audiobook");
            v.setImageViewResource(R.id.widget_play, AudioEngine.isPlaying() ? R.drawable.ic_w_pause : R.drawable.ic_w_play);
            String img = has ? info[1] : "";
            Bitmap bmp = img.isEmpty() ? null : COVERS.get(img);
            if (bmp != null) v.setImageViewBitmap(R.id.widget_cover, bmp);
            else { v.setImageViewResource(R.id.widget_cover, R.mipmap.ic_launcher); if (!img.isEmpty()) fetchCover(c, img); }
            v.setOnClickPendingIntent(R.id.widget_play, broadcast(c, ACTION_TOGGLE));
            v.setOnClickPendingIntent(R.id.widget_next, broadcast(c, ACTION_NEXT));
            v.setOnClickPendingIntent(R.id.widget_prev, broadcast(c, ACTION_PREV));
            Intent open = new Intent(c, MainActivity.class).setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
            int flags = Build.VERSION.SDK_INT >= Build.VERSION_CODES.M ? PendingIntent.FLAG_IMMUTABLE : 0;
            v.setOnClickPendingIntent(R.id.widget_info, PendingIntent.getActivity(c, 1, open, flags));
            mgr.updateAppWidget(ids, v);
        } catch (Exception ignored) { }
    }
}

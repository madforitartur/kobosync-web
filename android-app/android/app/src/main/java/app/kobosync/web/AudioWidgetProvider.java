package app.kobosync.web;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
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
            if (p.getMediaItemCount() == 0) return; // nada carregado: abre a app e escolhe um audiobook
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

    /** Redesenha todos os widgets com o estado atual do leitor. */
    static void update(Context ctx) {
        try {
            Context c = ctx.getApplicationContext();
            AppWidgetManager mgr = AppWidgetManager.getInstance(c);
            int[] ids = mgr.getAppWidgetIds(new ComponentName(c, AudioWidgetProvider.class));
            if (ids == null || ids.length == 0) return;
            RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.widget_audio);
            String title = AudioEngine.currentTitle();
            boolean has = AudioEngine.hasMedia();
            v.setTextViewText(R.id.widget_title, has && !title.isEmpty() ? title : "Audiobooks");
            v.setTextViewText(R.id.widget_sub, has ? (AudioEngine.isPlaying() ? "A reproduzir" : "Em pausa") : "Abre a app e escolhe um audiobook");
            v.setImageViewResource(R.id.widget_play, AudioEngine.isPlaying() ? android.R.drawable.ic_media_pause : android.R.drawable.ic_media_play);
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

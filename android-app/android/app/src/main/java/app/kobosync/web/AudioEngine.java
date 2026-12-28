package app.kobosync.web;

import android.content.Context;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;

import androidx.annotation.Nullable;
import androidx.media3.common.AudioAttributes;
import androidx.media3.common.C;
import androidx.media3.common.MediaItem;
import androidx.media3.common.MediaMetadata;
import androidx.media3.common.Player;
import androidx.media3.exoplayer.ExoPlayer;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.HashMap;
import java.util.Map;

/**
 * Leitor de audiobooks nativo (ExoPlayer). Vive fora da página, por isso continua a tocar com o ecrã bloqueado.
 * O site comanda-o pela ponte "KoboAndroid" e lê o estado (cópia atualizada a cada 500 ms) com audioState().
 * As posições ouvidas são também guardadas aqui, para não se perderem se a app for fechada com o som a tocar.
 */
public final class AudioEngine {
    private AudioEngine() {}

    private static final Handler MAIN = new Handler(Looper.getMainLooper());
    private static ExoPlayer player;
    private static Context app;
    private static SharedPreferences prefs;
    private static volatile String stateJson = "{\"empty\":true}";
    private static final Map<String, Long> resume = new HashMap<>();
    private static String lastId;
    private static long lastPos, lastDur;
    private static int ticks;

    static void post(Runnable r) { MAIN.post(r); }

    /** Só na thread principal. */
    static ExoPlayer player(Context ctx) {
        if (player != null) return player;
        app = ctx.getApplicationContext();
        prefs = app.getSharedPreferences("audiobooks", Context.MODE_PRIVATE);
        player = new ExoPlayer.Builder(app)
                .setAudioAttributes(new AudioAttributes.Builder().setUsage(C.USAGE_MEDIA).setContentType(C.AUDIO_CONTENT_TYPE_SPEECH).build(), true)
                .setHandleAudioBecomingNoisy(true)
                .setWakeMode(C.WAKE_MODE_NETWORK)
                .setSeekBackIncrementMs(15_000)
                .setSeekForwardIncrementMs(30_000)
                .build();
        player.addListener(new Player.Listener() {
            @Override public void onIsPlayingChanged(boolean playing) {
                if (!playing) saveCurrent(false);
                publish();
                AudioWidgetProvider.update(app);
            }
            @Override public void onMediaItemTransition(@Nullable MediaItem item, int reason) {
                if (reason == Player.MEDIA_ITEM_TRANSITION_REASON_AUTO && lastId != null) savePos(lastId, lastDur, lastDur, true);
                if (item != null && reason == Player.MEDIA_ITEM_TRANSITION_REASON_AUTO) {
                    Long r = resume.get(item.mediaId);
                    if (r != null && r > 5_000) player.seekTo(r);
                }
                lastId = item != null ? item.mediaId : null;
                if (item != null && prefs != null) prefs.edit().putString("lastId", item.mediaId).apply();
                publish();
                AudioWidgetProvider.update(app);
            }
            @Override public void onPlaybackStateChanged(int state) { publish(); }
        });
        tick.run();
        return player;
    }

    private static final Runnable tick = new Runnable() {
        @Override public void run() {
            if (player != null) {
                publish();
                if (player.isPlaying() && ++ticks % 10 == 0) saveCurrent(false);
            }
            MAIN.postDelayed(this, 500);
        }
    };

    private static void publish() {
        try {
            ExoPlayer p = player;
            JSONObject o = new JSONObject();
            MediaItem cur = p.getCurrentMediaItem();
            long dur = p.getDuration() == C.TIME_UNSET ? 0 : p.getDuration();
            if (cur != null) {
                lastId = cur.mediaId;
                lastPos = p.getCurrentPosition();
                lastDur = dur;
            }
            o.put("empty", cur == null);
            o.put("id", cur != null ? cur.mediaId : "");
            o.put("title", cur != null && cur.mediaMetadata.title != null ? cur.mediaMetadata.title.toString() : "");
            o.put("playing", p.isPlaying());
            o.put("buffering", p.getPlaybackState() == Player.STATE_BUFFERING);
            o.put("ended", p.getPlaybackState() == Player.STATE_ENDED);
            o.put("pos", p.getCurrentPosition());
            o.put("dur", dur);
            o.put("index", p.getCurrentMediaItemIndex());
            o.put("count", p.getMediaItemCount());
            o.put("speed", p.getPlaybackParameters().speed);
            stateJson = o.toString();
        } catch (Exception ignored) { }
    }

    static String state() { return stateJson; }

    static boolean hasMedia() { return player != null && player.getMediaItemCount() > 0; }

    static String currentTitle() {
        if (player == null || player.getCurrentMediaItem() == null || player.getCurrentMediaItem().mediaMetadata.title == null) return "";
        return player.getCurrentMediaItem().mediaMetadata.title.toString();
    }

    /** Título e capa a mostrar no widget: do leitor, ou da última audição guardada (se a app foi fechada). {title, image} ou null. */
    static String[] nowInfo(Context ctx) {
        try {
            if (player != null && player.getCurrentMediaItem() != null) {
                MediaItem m = player.getCurrentMediaItem();
                return new String[]{ m.mediaMetadata.title != null ? m.mediaMetadata.title.toString() : "", m.mediaMetadata.artworkUri != null ? m.mediaMetadata.artworkUri.toString() : "" };
            }
            ensurePrefs(ctx);
            String last = prefs.getString("last", null), id = prefs.getString("lastId", "");
            if (last == null) return null;
            JSONArray items = new JSONObject(last).getJSONArray("items");
            for (int i = 0; i < items.length(); i++) {
                JSONObject it = items.getJSONObject(i);
                if (it.optString("id").equals(id)) return new String[]{ it.optString("title"), it.optString("image", "") };
            }
        } catch (Exception ignored) { }
        return null;
    }

    /** Volta a carregar a última lista (a app foi fechada) a partir do episódio e posição em que ficou. */
    static boolean restoreLast(Context ctx) {
        try {
            ensurePrefs(ctx);
            String last = prefs.getString("last", null), id = prefs.getString("lastId", "");
            if (last == null) return false;
            JSONObject root = new JSONObject(last);
            JSONArray items = root.getJSONArray("items");
            int idx = 0;
            for (int i = 0; i < items.length(); i++) if (items.getJSONObject(i).optString("id").equals(id)) idx = i;
            long pos = 0;
            JSONObject saved = new JSONObject(prefs.getString("pos", "{}")).optJSONObject(id);
            if (saved != null && !saved.optBoolean("done") && saved.optLong("pos") > 5000) pos = saved.optLong("pos");
            root.put("index", idx);
            root.put("startMs", pos);
            load(ctx, root.toString());
            return true;
        } catch (Exception e) { return false; }
    }

    static boolean isPlaying() { return player != null && player.isPlaying(); }

    /** items: [{id,title,artist,image,url,startMs}] ; começa em index/startMs. */
    static void load(Context ctx, String json) {
        try {
            JSONObject root = new JSONObject(json);
            JSONArray items = root.getJSONArray("items");
            int index = root.optInt("index", 0);
            long startMs = root.optLong("startMs", 0);
            ExoPlayer p = player(ctx);
            saveCurrent(false);
            resume.clear();
            java.util.List<MediaItem> list = new java.util.ArrayList<>();
            for (int i = 0; i < items.length(); i++) {
                JSONObject it = items.getJSONObject(i);
                MediaMetadata.Builder md = new MediaMetadata.Builder().setTitle(it.optString("title")).setArtist(it.optString("artist"));
                String img = it.optString("image", "");
                if (!img.isEmpty()) md.setArtworkUri(Uri.parse(img));
                list.add(new MediaItem.Builder().setMediaId(it.getString("id")).setUri(it.getString("url")).setMediaMetadata(md.build()).build());
                long s = it.optLong("startMs", 0);
                if (s > 0) resume.put(it.getString("id"), s);
            }
            prefs.edit().putString("last", json).putString("lastId", index < items.length() ? items.getJSONObject(index).getString("id") : "").apply();
            p.setMediaItems(list, index, startMs);
            p.prepare();
            p.play();
        } catch (Exception ignored) { }
    }

    /** Posições guardadas no aparelho: { id: {pos, dur, ts, done} }. */
    static String savedPositions() { return prefs != null ? prefs.getString("pos", "{}") : "{}"; }

    static void ensurePrefs(Context ctx) {
        if (prefs == null) prefs = ctx.getApplicationContext().getSharedPreferences("audiobooks", Context.MODE_PRIVATE);
    }

    private static void saveCurrent(boolean done) {
        if (player == null || player.getCurrentMediaItem() == null) return;
        long dur = player.getDuration() == C.TIME_UNSET ? 0 : player.getDuration();
        savePos(player.getCurrentMediaItem().mediaId, player.getCurrentPosition(), dur, done);
    }

    private static synchronized void savePos(String id, long pos, long dur, boolean done) {
        if (prefs == null || id == null) return;
        try {
            JSONObject all = new JSONObject(prefs.getString("pos", "{}"));
            JSONObject o = new JSONObject();
            o.put("pos", pos);
            o.put("dur", dur);
            o.put("ts", System.currentTimeMillis());
            o.put("done", done);
            all.put(id, o);
            prefs.edit().putString("pos", all.toString()).apply();
        } catch (Exception ignored) { }
    }
}

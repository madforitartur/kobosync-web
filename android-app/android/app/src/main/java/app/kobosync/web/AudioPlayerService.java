package app.kobosync.web;

import android.app.PendingIntent;
import android.content.Intent;
import android.os.Build;

import androidx.annotation.Nullable;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.session.MediaSession;
import androidx.media3.session.MediaSessionService;

/** Serviço em primeiro plano do leitor: dá o leitor na barra de notificações e no ecrã bloqueado, e mantém o som vivo. */
public class AudioPlayerService extends MediaSessionService {
    private MediaSession session;

    @Override
    public void onCreate() {
        super.onCreate();
        ExoPlayer player = AudioEngine.player(this);
        Intent open = new Intent(this, MainActivity.class).setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        int flags = Build.VERSION.SDK_INT >= Build.VERSION_CODES.M ? PendingIntent.FLAG_IMMUTABLE : 0;
        session = new MediaSession.Builder(this, player).setSessionActivity(PendingIntent.getActivity(this, 0, open, flags)).build();
    }

    @Nullable
    @Override
    public MediaSession onGetSession(MediaSession.ControllerInfo controllerInfo) { return session; }

    @Override
    public void onTaskRemoved(@Nullable Intent rootIntent) {
        // Se a app for fechada sem nada a tocar, o serviço pára; a tocar, continua.
        if (!AudioEngine.isPlaying()) stopSelf();
    }

    @Override
    public void onDestroy() {
        if (session != null) { session.release(); session = null; }
        super.onDestroy();
    }
}

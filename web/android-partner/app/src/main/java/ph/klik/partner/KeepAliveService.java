package ph.klik.partner;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;
import androidx.core.app.NotificationCompat;

/**
 * "LazeePH is on" ongoing notification. While it shows, Android keeps the app running in the background, so ride
 * requests and order updates still reach the phone after the user switches apps (the app's own inbox check and live
 * updates keep working). Started only while it matters: a driver or rider online or on a job, a store open, or a
 * passenger with an active ride or order. Swiping the app away from Recents ends it.
 */
public class KeepAliveService extends Service {
    static final String CHANNEL = "keepalive";
    static final int ID = 7341;

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String title = intent != null && intent.getStringExtra("title") != null ? intent.getStringExtra("title") : getString(R.string.app_name);
        String text = intent != null && intent.getStringExtra("text") != null ? intent.getStringExtra("text") : "";
        NotificationManager nm = getSystemService(NotificationManager.class);
        if (Build.VERSION.SDK_INT >= 26 && nm.getNotificationChannel(CHANNEL) == null) {
            NotificationChannel ch = new NotificationChannel(CHANNEL, "App running in the background", NotificationManager.IMPORTANCE_LOW);
            ch.setDescription("Shown while you are online or have a ride or order in progress, so updates still reach you.");
            ch.setShowBadge(false);
            nm.createNotificationChannel(ch);
        }
        Intent open = new Intent(this, MainActivity.class).setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent tap = PendingIntent.getActivity(this, 0, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        Notification n = new NotificationCompat.Builder(this, CHANNEL)
            .setSmallIcon(R.drawable.ic_stat_lazee).setColor(0xFFEE6A12)
            .setContentTitle(title).setContentText(text).setContentIntent(tap)
            .setOngoing(true).setOnlyAlertOnce(true).setSilent(true)
            .setPriority(NotificationCompat.PRIORITY_LOW).setCategory(NotificationCompat.CATEGORY_SERVICE)
            .build();
        if (Build.VERSION.SDK_INT >= 34) startForeground(ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE);
        else startForeground(ID, n);
        return START_NOT_STICKY;   // if Android ends the app anyway, don't come back without it
    }

    @Override
    public void onTaskRemoved(Intent rootIntent) {
        stopForeground(STOP_FOREGROUND_REMOVE);
        stopSelf();
    }

    @Override
    public IBinder onBind(Intent intent) { return null; }
}

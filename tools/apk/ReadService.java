package io.github.harisonbd.labelcheck;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;
import androidx.core.app.NotificationCompat;
import androidx.core.app.ServiceCompat;

// v2.77 (app 1.0.8; user 3 Dec: "make it work also if I close the phone screen; I tried and it stopped the process"):
// while a label is read, this foreground service keeps the phone's processor awake (a partial wake lock), so the reading
// goes on with the screen off. Android shows the notice "Reading the label…" meanwhile. MainActivity (LCNative.readStart /
// readStop) starts and stops it; the page calls those when a read begins and ends.
public class ReadService extends Service {
    static final String CHANNEL = "reading", CHANNEL_DONE = "read_done";
    static final int ID = 7101, ID_DONE = 7102;
    private PowerManager.WakeLock lock;

    static void channels(Context c) {
        if (Build.VERSION.SDK_INT < 26) return;
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        if (nm == null) return;
        if (nm.getNotificationChannel(CHANNEL) == null)
            nm.createNotificationChannel(new NotificationChannel(CHANNEL, "Reading a label", NotificationManager.IMPORTANCE_LOW));
        if (nm.getNotificationChannel(CHANNEL_DONE) == null)
            nm.createNotificationChannel(new NotificationChannel(CHANNEL_DONE, "Label read", NotificationManager.IMPORTANCE_DEFAULT));
    }

    // A tap on a notice opens the app where it was (the result).
    static PendingIntent openApp(Context c) {
        Intent i = new Intent(c, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_REORDER_TO_FRONT);
        return PendingIntent.getActivity(c, 0, i, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    // "The label is read" when the reading ended while the app was not on the screen.
    static void notifyDone(Context c, String text) {
        try {
            channels(c);
            Notification n = new NotificationCompat.Builder(c, CHANNEL_DONE)
                .setSmallIcon(android.R.drawable.ic_menu_search)
                .setContentTitle("Label Check").setContentText(text).setAutoCancel(true)
                .setContentIntent(openApp(c)).build();
            NotificationManager nm = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) nm.notify(ID_DONE, n);
        } catch (Exception e) {
            // no permission for notices: the result waits in the app
        }
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        channels(this);
        String text = intent == null ? null : intent.getStringExtra("text");
        if (text == null || text.isEmpty()) text = "Reading the label…";
        Notification n = new NotificationCompat.Builder(this, CHANNEL)
            .setSmallIcon(android.R.drawable.ic_menu_search)
            .setContentTitle("Label Check").setContentText(text)
            .setOngoing(true).setOnlyAlertOnce(true).setPriority(NotificationCompat.PRIORITY_LOW)
            .setContentIntent(openApp(this)).build();
        try {
            ServiceCompat.startForeground(this, ID, n, Build.VERSION.SDK_INT >= 29 ? ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC : 0);
        } catch (Exception e) {
            stopSelf();
            return START_NOT_STICKY;
        }
        if (lock == null) {
            PowerManager pm = (PowerManager) getSystemService(POWER_SERVICE);
            if (pm != null) {
                lock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "LabelCheck:read");
                lock.acquire(15 * 60 * 1000L);   // at most 15 minutes, also if the page never says "done"
            }
        }
        return START_NOT_STICKY;
    }

    @Override
    public void onTimeout(int startId, int fgsType) {   // Android 15+: the time limit for this kind of service
        stopSelf();
    }

    @Override
    public void onDestroy() {
        if (lock != null && lock.isHeld()) lock.release();
        lock = null;
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}

package uk.losman.ember;

// Drop-in replacement for android/app/src/main/java/uk/losman/ember/EmberMessagingService.java
// Fixes: no sound / vibration / heads-up pop-up, no unread count on the home-screen icon,
// and uses the Ember logo (logo.png) in the notification and the status bar.

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.media.AudioAttributes;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;
import android.util.Base64;

import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;

import com.google.firebase.messaging.FirebaseMessagingService;
import com.google.firebase.messaging.RemoteMessage;

import org.json.JSONObject;

import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Map;

import javax.crypto.Cipher;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;

public class EmberMessagingService extends FirebaseMessagingService {

    // New channel ids. Android never lets an app change a channel's sound, vibration or
    // importance after it is first created, so the old "messages" / "updates" channels
    // (created quiet on some phones) are replaced rather than edited.
    public static final String CH_MESSAGES = "ember_chat";
    public static final String CH_UPDATES = "ember_news";
    private static final long[] VIBRATE = {0, 250, 150, 250};
    private static final String UNREAD = "emberUnreadCount";

    static void channels(Context ctx) {
        if (Build.VERSION.SDK_INT < 26) return;
        NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;
        Uri sound = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION);
        AudioAttributes audio = new AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_NOTIFICATION_COMMUNICATION_INSTANT)
                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                .build();

        NotificationChannel msgs = new NotificationChannel(CH_MESSAGES, "Messages", NotificationManager.IMPORTANCE_HIGH);
        msgs.setDescription("Messages from your partner");
        msgs.setSound(sound, audio);
        msgs.enableVibration(true);
        msgs.setVibrationPattern(VIBRATE);
        msgs.enableLights(true);
        msgs.setLightColor(0xFFC2410C);
        msgs.setShowBadge(true);
        msgs.setLockscreenVisibility(android.app.Notification.VISIBILITY_PUBLIC);
        nm.createNotificationChannel(msgs);

        NotificationChannel upd = new NotificationChannel(CH_UPDATES, "Tasks, savings and stories", NotificationManager.IMPORTANCE_HIGH);
        upd.setSound(sound, audio);
        upd.enableVibration(true);
        upd.setVibrationPattern(VIBRATE);
        upd.setShowBadge(true);
        upd.enableLights(true);
        upd.setLightColor(0xFFC2410C);
        upd.setLockscreenVisibility(android.app.Notification.VISIBILITY_PUBLIC);
        nm.createNotificationChannel(upd);

        // Remove the old quiet channels so they do not linger in Settings.
        for (String old : new String[]{"messages", "updates", "chat_msg", "ember_updates"}) {
            try { nm.deleteNotificationChannel(old); } catch (Exception ignored) { }
        }
    }

    private SharedPreferences prefs() {
        return getSharedPreferences("CapacitorStorage", MODE_PRIVATE);
    }

    /** Called from MainActivity.onResume: the app is open, so nothing is unread on the icon. */
    static void clearUnread(Context ctx) {
        ctx.getSharedPreferences("CapacitorStorage", MODE_PRIVATE).edit().putInt(UNREAD, 0).apply();
        try { NotificationManagerCompat.from(ctx).cancelAll(); } catch (Exception ignored) { }
    }

    private void receipt(String messageId) {
        if (messageId == null) return;
        try {
            String raw = prefs().getString("receipt", null);
            if (raw == null) return;
            JSONObject r = new JSONObject(raw);
            HttpURLConnection c = (HttpURLConnection) new URL(r.getString("url")).openConnection();
            c.setRequestMethod("POST");
            c.setConnectTimeout(8000);
            c.setReadTimeout(8000);
            c.setRequestProperty("Content-Type", "application/json");
            c.setRequestProperty("apikey", r.getString("anon"));
            c.setDoOutput(true);
            JSONObject body = new JSONObject();
            body.put("target", r.getString("target"));
            body.put("secret", r.getString("secret"));
            body.put("message_id", messageId);
            try (OutputStream os = c.getOutputStream()) {
                os.write(body.toString().getBytes(StandardCharsets.UTF_8));
            }
            c.getResponseCode();
            c.disconnect();
        } catch (Exception ignored) { }
    }

    private String unlock(String preview, String nonce) {
        try {
            String key = prefs().getString("previewKey", null);
            if (key == null || preview == null || preview.isEmpty() || nonce == null) return null;
            Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
            c.init(Cipher.DECRYPT_MODE, new SecretKeySpec(Base64.decode(key, Base64.DEFAULT), "AES"),
                    new GCMParameterSpec(128, Base64.decode(nonce, Base64.DEFAULT)));
            return new String(c.doFinal(Base64.decode(preview, Base64.DEFAULT)), StandardCharsets.UTF_8);
        } catch (Exception e) {
            return null;
        }
    }

    @Override
    public void onMessageReceived(RemoteMessage msg) {
        Map<String, String> d = msg.getData();
        // If the server also sent a "notification" block, use it when there is no data.
        RemoteMessage.Notification n = msg.getNotification();
        boolean isMessage = "message".equals(d.get("kind"));
        if (isMessage) receipt(d.get("id"));
        if (isMessage && MainActivity.onScreen && "chat".equals(prefs().getString("emberTab", null))) return; // chat on screen updates live

        String text = unlock(d.get("preview"), d.get("preview_nonce"));
        if (text == null) text = d.get("fallback") != null ? d.get("fallback") : (n != null && n.getBody() != null ? n.getBody() : "New message");
        String title = d.get("title") != null ? d.get("title") : (n != null && n.getTitle() != null ? n.getTitle() : "Ember");

        show(this, d.get("kind"), title, text, d.get("tag") != null ? d.get("tag") : d.get("id"), d.get("url"), true);
    }

    /** Shows a normal phone notification (sound, vibration, pop-up). Also used for your own changes. */
    static void show(Context ctx, String kind, String title, String text, String tagIn, String url, boolean countUnread) {
        boolean isMessage = "message".equals(kind);
        channels(ctx);
        SharedPreferences prefs = ctx.getSharedPreferences("CapacitorStorage", MODE_PRIVATE);

        Intent open = new Intent(ctx, MainActivity.class);
        open.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        if (url != null) open.putExtra("emberUrl", url);
        PendingIntent pi = PendingIntent.getActivity(ctx, (int) System.currentTimeMillis(), open,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);

        String tag = tagIn != null ? tagIn : "ember-" + System.currentTimeMillis();

        int unread = prefs.getInt(UNREAD, 0);
        if (countUnread) { unread++; prefs.edit().putInt(UNREAD, unread).apply(); }

        Bitmap logo = null;
        try (java.io.InputStream in = ctx.getAssets().open("public/logo.png")) { logo = BitmapFactory.decodeStream(in); } catch (Exception ignored) { }
        int small = ctx.getResources().getIdentifier("ic_stat_ember", "drawable", ctx.getPackageName());

        NotificationCompat.Builder b = new NotificationCompat.Builder(ctx, isMessage ? CH_MESSAGES : CH_UPDATES)
                .setSmallIcon(small)
                .setLargeIcon(logo)
                .setColor(0xFFC2410C)
                .setContentTitle(title)
                .setContentText(text)
                .setStyle(new NotificationCompat.BigTextStyle().bigText(text))
                .setAutoCancel(true)
                .setContentIntent(pi)
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setDefaults(NotificationCompat.DEFAULT_ALL)
                .setVibrate(VIBRATE)
                .setSound(RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION))
                .setBadgeIconType(NotificationCompat.BADGE_ICON_SMALL)
                .setOnlyAlertOnce(false)
                .setWhen(System.currentTimeMillis())
                .setShowWhen(true)
                .setCategory(isMessage ? NotificationCompat.CATEGORY_MESSAGE : NotificationCompat.CATEGORY_SOCIAL)
                .setVisibility(NotificationCompat.VISIBILITY_PUBLIC);
        if (countUnread) b.setNumber(unread);

        try {
            NotificationManagerCompat.from(ctx).notify(tag, 1, b.build());
        } catch (Exception ignored) {
            // SecurityException when notifications are turned off for Ember.
        }
    }

    @Override
    public void onNewToken(String token) {
        prefs().edit().putString("fcmTokenChanged", "1").apply();
    }
}

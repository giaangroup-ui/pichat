package com.giaangroup.pichat;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.media.AudioAttributes;
import android.media.RingtoneManager;
import android.os.Build;
import androidx.core.app.NotificationCompat;

public final class NotificationHelper {
    public static final String CH_MESSAGES = "pichat_messages";
    public static final String CH_CALLS = "pichat_calls";
    public static final String CH_MISSED = "pichat_missed";

    private NotificationHelper() {}

    public static void ensureChannels(Context ctx) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager nm = ctx.getSystemService(NotificationManager.class);
        if (nm == null) return;

        NotificationChannel msg = new NotificationChannel(CH_MESSAGES, "Tin nhắn PiChat", NotificationManager.IMPORTANCE_HIGH);
        msg.setDescription("Thông báo tin nhắn mới ưu tiên cao");
        msg.enableVibration(true);
        msg.setVibrationPattern(new long[]{0, 180, 100, 180});
        msg.setShowBadge(true);
        nm.createNotificationChannel(msg);

        NotificationChannel call = new NotificationChannel(CH_CALLS, "Cuộc gọi đến PiChat", NotificationManager.IMPORTANCE_HIGH);
        call.setDescription("Màn hình cuộc gọi đến và chuông lặp");
        call.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        call.setSound(null, null); // CallRingService tự phát chuông lặp tới khi nghe/huỷ/hết 60 giây
        call.enableVibration(false);
        nm.createNotificationChannel(call);

        NotificationChannel missed = new NotificationChannel(CH_MISSED, "Cuộc gọi nhỡ PiChat", NotificationManager.IMPORTANCE_HIGH);
        missed.setDescription("Thông báo khi có cuộc gọi nhỡ");
        missed.enableVibration(true);
        missed.setShowBadge(true);
        AudioAttributes aa = new AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_NOTIFICATION)
                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                .build();
        missed.setSound(RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION), aa);
        nm.createNotificationChannel(missed);
    }

    public static int notifIdForTag(String tag) {
        return tag == null ? 1001 : Math.abs(tag.hashCode() % 100000) + 1000;
    }

    public static void showMessage(Context ctx, String title, String body, String conv, String tag, boolean sound) {
        ensureChannels(ctx);
        Intent intent = new Intent(ctx, MainActivity.class);
        intent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        if (conv != null) intent.putExtra("conv", conv);
        int id = notifIdForTag(tag != null ? tag : ("c-" + conv));
        PendingIntent pi = PendingIntent.getActivity(ctx, id, intent, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);

        NotificationCompat.Builder b = new NotificationCompat.Builder(ctx, CH_MESSAGES)
                .setSmallIcon(R.drawable.ic_stat_pichat)
                .setColor(0xFF0444FC)
                .setContentTitle(title != null ? title : "PiChat")
                .setContentText(body != null ? body : "Bạn có tin nhắn mới")
                .setStyle(new NotificationCompat.BigTextStyle().bigText(body != null ? body : "Bạn có tin nhắn mới"))
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setCategory(NotificationCompat.CATEGORY_MESSAGE)
                .setAutoCancel(true)
                .setContentIntent(pi);
        if (!sound) b.setSilent(true);

        NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm != null) nm.notify(id, b.build());
    }

    public static void showMissed(Context ctx, String title, String body, String callId, String conv) {
        ensureChannels(ctx);
        cancelCallNotification(ctx, callId);
        Intent intent = new Intent(ctx, MainActivity.class);
        intent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        if (conv != null) intent.putExtra("conv", conv);
        if (callId != null) intent.putExtra("callId", callId);
        intent.putExtra("callAction", "open");
        int id = notifIdForTag("missed-" + callId);
        PendingIntent pi = PendingIntent.getActivity(ctx, id, intent, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);

        Notification n = new NotificationCompat.Builder(ctx, CH_MISSED)
                .setSmallIcon(R.drawable.ic_stat_pichat)
                .setColor(0xFFDC2626)
                .setContentTitle(title != null ? title : "Cuộc gọi nhỡ")
                .setContentText(body != null ? body : "Chạm để mở PiChat")
                .setStyle(new NotificationCompat.BigTextStyle().bigText(body != null ? body : "Chạm để mở PiChat"))
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setCategory(NotificationCompat.CATEGORY_MISSED_CALL)
                .setAutoCancel(true)
                .setContentIntent(pi)
                .build();
        NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm != null) nm.notify(id, n);
    }

    public static Notification buildIncomingCallNotification(Context ctx, String callId, String conv, String callerName, String callKind) {
        ensureChannels(ctx);
        Intent fsIntent = new Intent(ctx, IncomingCallActivity.class);
        fsIntent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_NO_USER_ACTION | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        fsIntent.putExtra("callId", callId);
        fsIntent.putExtra("conv", conv);
        fsIntent.putExtra("callerName", callerName);
        fsIntent.putExtra("callKind", callKind);
        int reqBase = notifIdForTag("call-" + callId);
        PendingIntent fullScreenPi = PendingIntent.getActivity(ctx, reqBase, fsIntent, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);

        Intent acceptIntent = new Intent(ctx, CallActionReceiver.class);
        acceptIntent.setAction(CallActionReceiver.ACTION_ACCEPT);
        acceptIntent.putExtra("callId", callId);
        acceptIntent.putExtra("conv", conv);
        PendingIntent acceptPi = PendingIntent.getBroadcast(ctx, reqBase + 1, acceptIntent, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);

        Intent declineIntent = new Intent(ctx, CallActionReceiver.class);
        declineIntent.setAction(CallActionReceiver.ACTION_DECLINE);
        declineIntent.putExtra("callId", callId);
        declineIntent.putExtra("conv", conv);
        PendingIntent declinePi = PendingIntent.getBroadcast(ctx, reqBase + 2, declineIntent, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);

        String kindVi = "video".equals(callKind) ? "video" : "thoại";
        String who = (callerName != null && !callerName.isEmpty()) ? callerName : "Ai đó";
        return new NotificationCompat.Builder(ctx, CH_CALLS)
                .setSmallIcon(R.drawable.ic_stat_pichat)
                .setColor(0xFF0444FC)
                .setContentTitle("📞 " + who + " đang gọi " + kindVi)
                .setContentText("Chạm để trả lời hoặc từ chối cuộc gọi")
                .setPriority(NotificationCompat.PRIORITY_MAX)
                .setCategory(NotificationCompat.CATEGORY_CALL)
                .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
                .setOngoing(true)
                .setAutoCancel(false)
                .setFullScreenIntent(fullScreenPi, true)
                .setContentIntent(fullScreenPi)
                .addAction(0, "Từ chối", declinePi)
                .addAction(0, "Trả lời", acceptPi)
                .build();
    }

    public static void cancelCallNotification(Context ctx, String callId) {
        NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm != null && callId != null) nm.cancel(notifIdForTag("call-" + callId));
    }
}

package com.giaangroup.pichat;

import android.app.Notification;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.media.AudioAttributes;
import android.media.MediaPlayer;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.os.VibratorManager;
import android.util.Log;

public class CallRingService extends Service {
    public static final String ACTION_START = "com.giaangroup.pichat.CALL_RING_START";
    public static final String ACTION_STOP = "com.giaangroup.pichat.CALL_RING_STOP";
    public static final String ACTION_DISMISS_UI = "com.giaangroup.pichat.CALL_DISMISS_UI";
    private static final long MAX_RING_MS = 60_000L;

    private MediaPlayer player;
    private Vibrator vibrator;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private String activeCallId;
    private final Runnable timeoutTask = this::stopRingingAndSelf;

    public static void start(Context ctx, String callId, String conv, String callerName, String callKind) {
        Intent i = new Intent(ctx, CallRingService.class);
        i.setAction(ACTION_START);
        i.putExtra("callId", callId);
        i.putExtra("conv", conv);
        i.putExtra("callerName", callerName);
        i.putExtra("callKind", callKind);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) ctx.startForegroundService(i);
        else ctx.startService(i);
    }

    public static void stop(Context ctx, String callId) {
        Intent i = new Intent(ctx, CallRingService.class);
        i.setAction(ACTION_STOP);
        if (callId != null) i.putExtra("callId", callId);
        try { ctx.startService(i); } catch (Exception ignored) {}
        Intent dismiss = new Intent(ACTION_DISMISS_UI);
        dismiss.setPackage(ctx.getPackageName());
        if (callId != null) dismiss.putExtra("callId", callId);
        ctx.sendBroadcast(dismiss);
        if (callId != null) NotificationHelper.cancelCallNotification(ctx, callId);
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent == null) return START_NOT_STICKY;
        String action = intent.getAction();
        if (ACTION_STOP.equals(action)) {
            String target = intent.getStringExtra("callId");
            if (target == null || target.isEmpty() || target.equals(activeCallId)) {
                stopRingingAndSelf();
            }
            return START_NOT_STICKY;
        }
        String callId = intent.getStringExtra("callId");
        String conv = intent.getStringExtra("conv");
        String callerName = intent.getStringExtra("callerName");
        String callKind = intent.getStringExtra("callKind");
        activeCallId = callId;

        Notification notif = NotificationHelper.buildIncomingCallNotification(this, callId, conv, callerName, callKind);
        int notifId = NotificationHelper.notifIdForTag("call-" + callId);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(notifId, notif, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
        } else {
            startForeground(notifId, notif);
        }
        Log.i("PiChatCall", "CallRingService startForeground callId=" + callId);
        startRingtoneAndVibrate();
        handler.removeCallbacks(timeoutTask);
        handler.postDelayed(timeoutTask, MAX_RING_MS);
        return START_NOT_STICKY;
    }

    private void startRingtoneAndVibrate() {
        stopAudio();
        try {
            Uri uri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE);
            if (uri == null) uri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION);
            if (uri != null) {
                player = new MediaPlayer();
                player.setAudioAttributes(new AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE)
                        .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                        .build());
                player.setDataSource(this, uri);
                player.setLooping(true);
                player.prepare();
                player.start();
                Log.i("PiChatCall", "Ringtone started playing=" + player.isPlaying());
            }
        } catch (Exception e) { Log.w("PiChatCall", "Ringtone error: " + e.getMessage()); }

        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                VibratorManager vm = (VibratorManager) getSystemService(Context.VIBRATOR_MANAGER_SERVICE);
                vibrator = vm != null ? vm.getDefaultVibrator() : null;
            } else {
                vibrator = (Vibrator) getSystemService(Context.VIBRATOR_SERVICE);
            }
            if (vibrator != null && vibrator.hasVibrator()) {
                long[] pattern = new long[]{0, 600, 400, 600, 1000};
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    vibrator.vibrate(VibrationEffect.createWaveform(pattern, 0));
                } else {
                    vibrator.vibrate(pattern, 0);
                }
            }
        } catch (Exception ignored) {}
    }

    private void stopAudio() {
        try { if (player != null) { if (player.isPlaying()) player.stop(); player.release(); } } catch (Exception ignored) {}
        player = null;
        try { if (vibrator != null) vibrator.cancel(); } catch (Exception ignored) {}
    }

    private void stopRingingAndSelf() {
        handler.removeCallbacks(timeoutTask);
        stopAudio();
        if (activeCallId != null) {
            Intent dismiss = new Intent(ACTION_DISMISS_UI);
            dismiss.setPackage(getPackageName());
            dismiss.putExtra("callId", activeCallId);
            sendBroadcast(dismiss);
        }
        activeCallId = null;
        stopForeground(STOP_FOREGROUND_REMOVE);
        stopSelf();
    }

    @Override
    public void onDestroy() {
        handler.removeCallbacks(timeoutTask);
        stopAudio();
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) { return null; }
}

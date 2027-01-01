package com.giaangroup.pichat;

import android.content.SharedPreferences;
import android.util.Log;
import androidx.annotation.NonNull;
import com.google.firebase.messaging.FirebaseMessagingService;
import com.google.firebase.messaging.RemoteMessage;
import java.util.Map;

public class PiChatMessagingService extends FirebaseMessagingService {
    public static final String PREFS = "pichat_native";
    public static final String KEY_FCM_TOKEN = "fcm_token";

    @Override
    public void onNewToken(@NonNull String token) {
        super.onNewToken(token);
        SharedPreferences sp = getSharedPreferences(PREFS, MODE_PRIVATE);
        sp.edit().putString(KEY_FCM_TOKEN, token).apply();
        PiChatNativePlugin.notifyToken(token);
    }

    @Override
    public void onMessageReceived(@NonNull RemoteMessage remoteMessage) {
        super.onMessageReceived(remoteMessage);
        Map<String, String> d = remoteMessage.getData();
        if (d == null || d.isEmpty()) {
            if (remoteMessage.getNotification() != null) {
                NotificationHelper.showMessage(this,
                        remoteMessage.getNotification().getTitle(),
                        remoteMessage.getNotification().getBody(),
                        null, "pichat", true);
            }
            return;
        }
        String kind = d.get("kind");
        Log.i("PiChatFCM", "onMessageReceived kind=" + kind + " callId=" + d.get("callId"));
        if ("call".equals(kind)) {
            String callId = d.get("callId");
            String conv = d.get("conv");
            String callerName = d.get("callerName");
            String callKind = d.get("callKind");
            CallRingService.start(this, callId, conv, callerName, callKind);
            return;
        }
        if ("missed".equals(kind)) {
            String callId = d.get("callId");
            String conv = d.get("conv");
            CallRingService.stop(this, callId);
            NotificationHelper.showMissed(this, d.get("title"), d.get("body"), callId, conv);
            return;
        }
        if ("call_end".equals(kind)) {
            CallRingService.stop(this, d.get("callId"));
            return;
        }
        boolean sound = !"0".equals(d.get("sound"));
        NotificationHelper.showMessage(this, d.get("title"), d.get("body"), d.get("conv"), d.get("tag"), sound);
    }
}

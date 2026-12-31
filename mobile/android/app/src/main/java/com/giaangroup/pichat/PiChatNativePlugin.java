package com.giaangroup.pichat;

import android.Manifest;
import android.app.NotificationManager;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.PowerManager;
import android.provider.Settings;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.firebase.FirebaseApp;
import com.google.firebase.messaging.FirebaseMessaging;
import java.util.ArrayList;
import java.util.List;

@CapacitorPlugin(name = "PiChatNative")
public class PiChatNativePlugin extends Plugin {
    private static volatile PiChatNativePlugin instance;
    private static volatile JSObject pendingAction;

    @Override
    public void load() {
        super.load();
        instance = this;
        NotificationHelper.ensureChannels(getContext());
    }

    public static void dispatchIntentAction(Intent intent) {
        if (intent == null) return;
        String conv = intent.getStringExtra("conv");
        String callId = intent.getStringExtra("callId");
        String callAction = intent.getStringExtra("callAction");
        if (conv == null && callId == null) return;
        JSObject obj = new JSObject();
        if (conv != null) obj.put("conv", conv);
        if (callId != null) obj.put("callId", callId);
        if (callAction != null) obj.put("action", callAction);
        pendingAction = obj;
        PiChatNativePlugin p = instance;
        if (p != null) {
            p.notifyListeners("nativeAction", obj);
        }
    }

    public static void notifyToken(String token) {
        PiChatNativePlugin p = instance;
        if (p != null && token != null) {
            JSObject obj = new JSObject();
            obj.put("token", token);
            obj.put("deviceName", Build.MANUFACTURER + " " + Build.MODEL);
            p.notifyListeners("fcmToken", obj);
        }
    }

    private boolean isFirebaseConfigured() {
        try {
            return !FirebaseApp.getApps(getContext()).isEmpty();
        } catch (Throwable t) {
            return false;
        }
    }

    @PluginMethod
    public void getLaunchAction(PluginCall call) {
        JSObject out = pendingAction != null ? pendingAction : new JSObject();
        pendingAction = null;
        call.resolve(out);
    }

    @PluginMethod
    public void getFcmToken(PluginCall call) {
        JSObject out = new JSObject();
        out.put("deviceName", Build.MANUFACTURER + " " + Build.MODEL);
        if (!isFirebaseConfigured()) {
            out.put("configured", false);
            out.put("token", JSObject.NULL);
            call.resolve(out);
            return;
        }
        out.put("configured", true);
        try {
            FirebaseMessaging.getInstance().getToken()
                    .addOnSuccessListener(tok -> {
                        if (tok != null) {
                            getContext().getSharedPreferences(PiChatMessagingService.PREFS, Context.MODE_PRIVATE)
                                    .edit().putString(PiChatMessagingService.KEY_FCM_TOKEN, tok).apply();
                        }
                        out.put("token", tok);
                        call.resolve(out);
                    })
                    .addOnFailureListener(e -> {
                        String cached = getContext().getSharedPreferences(PiChatMessagingService.PREFS, Context.MODE_PRIVATE)
                                .getString(PiChatMessagingService.KEY_FCM_TOKEN, null);
                        out.put("token", cached);
                        call.resolve(out);
                    });
        } catch (Throwable t) {
            out.put("token", JSObject.NULL);
            call.resolve(out);
        }
    }

    @PluginMethod
    public void getPermissionStatus(PluginCall call) {
        Context ctx = getContext();
        boolean notifOk = Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU
                || ContextCompat.checkSelfPermission(ctx, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED;
        boolean fsiOk = true;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
            fsiOk = nm == null || nm.canUseFullScreenIntent();
        }
        boolean batteryOpt = false;
        PowerManager pm = (PowerManager) ctx.getSystemService(Context.POWER_SERVICE);
        if (pm != null) batteryOpt = !pm.isIgnoringBatteryOptimizations(ctx.getPackageName());

        JSObject out = new JSObject();
        out.put("notifications", notifOk);
        out.put("fullScreenIntent", fsiOk);
        out.put("batteryOptimized", batteryOpt);
        out.put("firebaseConfigured", isFirebaseConfigured());
        call.resolve(out);
    }

    @PluginMethod
    public void requestCallPermissions(PluginCall call) {
        List<String> need = new ArrayList<>();
        Context ctx = getContext();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
                && ContextCompat.checkSelfPermission(ctx, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            need.add(Manifest.permission.POST_NOTIFICATIONS);
        }
        if (ContextCompat.checkSelfPermission(ctx, Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            need.add(Manifest.permission.RECORD_AUDIO);
        }
        if (ContextCompat.checkSelfPermission(ctx, Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
            need.add(Manifest.permission.CAMERA);
        }
        if (!need.isEmpty() && getActivity() != null) {
            ActivityCompat.requestPermissions(getActivity(), need.toArray(new String[0]), 9001);
        }
        boolean notifOk = Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU
                || ContextCompat.checkSelfPermission(ctx, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED;
        JSObject out = new JSObject();
        out.put("notifications", notifOk);
        call.resolve(out);
    }

    @PluginMethod
    public void stopRinging(PluginCall call) {
        CallRingService.stop(getContext(), call.getString("callId", ""));
        call.resolve();
    }

    @PluginMethod
    public void openBatterySettings(PluginCall call) {
        try {
            Intent i = new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS);
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(i);
        } catch (Exception ignored) {}
        call.resolve();
    }

    @PluginMethod
    public void openFullScreenIntentSettings(PluginCall call) {
        try {
            Intent i;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
                i = new Intent(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT, Uri.parse("package:" + getContext().getPackageName()));
            } else {
                i = new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, getContext().getPackageName());
            }
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(i);
        } catch (Exception ignored) {}
        call.resolve();
    }

    @PluginMethod
    public void openNotificationSettings(PluginCall call) {
        try {
            Intent i = new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS)
                    .putExtra(Settings.EXTRA_APP_PACKAGE, getContext().getPackageName());
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(i);
        } catch (Exception ignored) {}
        call.resolve();
    }

    @PluginMethod
    public void simulateIncomingCall(PluginCall call) {
        CallRingService.start(
                getContext(),
                call.getString("callId", "sim-1"),
                call.getString("conv", ""),
                call.getString("callerName", "PiChat"),
                call.getString("callKind", "voice")
        );
        call.resolve();
    }
}

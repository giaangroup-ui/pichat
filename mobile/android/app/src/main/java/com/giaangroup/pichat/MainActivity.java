package com.giaangroup.pichat;

import android.Manifest;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.Bundle;
import android.webkit.PermissionRequest;
import android.webkit.WebChromeClient;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebChromeClient;
import java.util.ArrayList;
import java.util.List;

public class MainActivity extends BridgeActivity {
    private PermissionRequest pendingWebPerm;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(PiChatNativePlugin.class);
        super.onCreate(savedInstanceState);
        NotificationHelper.ensureChannels(this);
        PiChatNativePlugin.dispatchIntentAction(getIntent());

        // Cấp quyền micro/camera cho WebRTC bên trong WebView
        if (getBridge() != null && getBridge().getWebView() != null) {
            getBridge().getWebView().setWebChromeClient(new BridgeWebChromeClient(getBridge()) {
                @Override
                public void onPermissionRequest(final PermissionRequest request) {
                    runOnUiThread(() -> {
                        List<String> androidPerms = new ArrayList<>();
                        for (String r : request.getResources()) {
                            if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(r)
                                    && ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
                                androidPerms.add(Manifest.permission.RECORD_AUDIO);
                            }
                            if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(r)
                                    && ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
                                androidPerms.add(Manifest.permission.CAMERA);
                            }
                        }
                        if (androidPerms.isEmpty()) {
                            request.grant(request.getResources());
                        } else {
                            pendingWebPerm = request;
                            ActivityCompat.requestPermissions(MainActivity.this, androidPerms.toArray(new String[0]), 9002);
                        }
                    });
                }
            });
        }

        // Xin quyền thông báo trên Android 13+ ngay lần mở đầu
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
                && ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            ActivityCompat.requestPermissions(this, new String[]{Manifest.permission.POST_NOTIFICATIONS}, 9003);
        }
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        PiChatNativePlugin.dispatchIntentAction(intent);
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == 9002 && pendingWebPerm != null) {
            try { pendingWebPerm.grant(pendingWebPerm.getResources()); } catch (Exception ignored) {}
            pendingWebPerm = null;
        }
    }
}

package com.giaangroup.pichat;

import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertTrue;

import android.content.Context;
import android.content.Intent;
import android.os.Bundle;
import android.util.Log;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import androidx.test.uiautomator.By;
import androidx.test.uiautomator.UiDevice;
import androidx.test.uiautomator.UiObject2;
import androidx.test.uiautomator.Until;
import java.io.File;
import java.util.List;
import org.junit.Test;
import org.junit.runner.RunWith;

@RunWith(AndroidJUnit4.class)
public class PiChatRealDeviceTest {
    private static final String TAG = "PiChatRealTest";
    private static final String PKG = "com.giaangroup.pichat";
    private static final File SHOT_DIR = new File("/sdcard/Download/pichat-qa");

    private void shot(UiDevice device, String name) {
        try {
            if (!SHOT_DIR.exists()) SHOT_DIR.mkdirs();
            File f = new File(SHOT_DIR, name);
            boolean ok = device.takeScreenshot(f);
            Log.i(TAG, "Screenshot " + name + " ok=" + ok + " bytes=" + f.length());
        } catch (Exception e) {
            Log.w(TAG, "Screenshot failed " + name + ": " + e.getMessage());
        }
    }

    private void dismissPermDialogs(UiDevice device) {
        String[] labels = new String[]{"Allow", "ALLOW", "While using the app", "Cho phép", "Trong khi dùng ứng dụng"};
        for (int round = 0; round < 3; round++) {
            boolean clicked = false;
            for (String l : labels) {
                UiObject2 btn = device.findObject(By.text(l));
                if (btn != null && btn.isClickable()) {
                    btn.click();
                    clicked = true;
                    try { Thread.sleep(600); } catch (InterruptedException ignored) {}
                    break;
                }
            }
            if (!clicked) break;
        }
    }

    @Test
    public void loginFcmMessageAndIncomingCallOnLockScreen() throws Exception {
        Bundle args = InstrumentationRegistry.getArguments();
        String email = args.getString("pichat_email");
        String password = args.getString("pichat_password");
        assertNotNull("pichat_email arg required", email);
        assertNotNull("pichat_password arg required", password);

        UiDevice device = UiDevice.getInstance(InstrumentationRegistry.getInstrumentation());
        Context ctx = InstrumentationRegistry.getInstrumentation().getTargetContext();

        // Grant runtime permissions up front (Android 13/14)
        for (String perm : new String[]{
                "android.permission.POST_NOTIFICATIONS",
                "android.permission.RECORD_AUDIO",
                "android.permission.CAMERA"
        }) {
            try {
                device.executeShellCommand("pm grant " + PKG + " " + perm);
            } catch (Exception e) {
                Log.w(TAG, "pm grant " + perm + ": " + e.getMessage());
            }
        }
        // Allow full-screen intent on Android 14+ if appop exists
        try {
            device.executeShellCommand("appops set " + PKG + " USE_FULL_SCREEN_INTENT allow");
        } catch (Exception e) {
            Log.w(TAG, "appops USE_FULL_SCREEN_INTENT: " + e.getMessage());
        }

        // Launch PiChat MainActivity
        device.wakeUp();
        Intent launch = ctx.getPackageManager().getLaunchIntentForPackage(PKG);
        assertNotNull("Launch intent missing", launch);
        launch.addFlags(Intent.FLAG_ACTIVITY_CLEAR_TASK | Intent.FLAG_ACTIVITY_NEW_TASK);
        ctx.startActivity(launch);
        assertTrue("App did not open", device.wait(Until.hasObject(By.pkg(PKG).depth(0)), 20_000));
        Thread.sleep(3000);
        dismissPermDialogs(device);

        // Wait for WebView login inputs
        boolean foundInputs = false;
        for (int i = 0; i < 20; i++) {
            List<UiObject2> edits = device.findObjects(By.clazz("android.widget.EditText"));
            if (edits != null && edits.size() >= 2) {
                foundInputs = true;
                break;
            }
            dismissPermDialogs(device);
            Thread.sleep(1000);
        }
        shot(device, "01-login-screen.png");
        assertTrue("Login EditText inputs not found in WebView", foundInputs);

        List<UiObject2> edits = device.findObjects(By.clazz("android.widget.EditText"));
        edits.get(0).click();
        edits.get(0).setText(email);
        Thread.sleep(400);
        edits.get(1).click();
        edits.get(1).setText(password);
        Thread.sleep(400);
        device.pressBack(); // hide keyboard if open
        Thread.sleep(400);

        // Click submit button "Đăng nhập" (bottom-most matching Button)
        List<UiObject2> loginBtns = device.findObjects(By.text("Đăng nhập"));
        assertTrue("Login button not found", loginBtns != null && !loginBtns.isEmpty());
        UiObject2 submitBtn = loginBtns.get(0);
        for (UiObject2 b : loginBtns) {
            if (b.getVisibleBounds().bottom > submitBtn.getVisibleBounds().bottom) {
                submitBtn = b;
            }
        }
        submitBtn.click();
        Log.i(TAG, "Clicked login submit button");

        // Wait for main app screen after login
        boolean loggedIn = false;
        for (int i = 0; i < 30; i++) {
            dismissPermDialogs(device);
            if (device.hasObject(By.text("Tin nhắn")) || device.hasObject(By.text("Cá nhân")) || device.hasObject(By.text("Danh bạ"))) {
                loggedIn = true;
                break;
            }
            Thread.sleep(1000);
        }
        assertTrue("Did not reach main chat UI after login", loggedIn);
        Thread.sleep(3000);
        shot(device, "02-logged-in.png");
        Log.i(TAG, "PICHAT_TEST: LOGIN_OK");

        // Give native FCM token registration 12s to finish and sync to Supabase
        Thread.sleep(12_000);

        // Put app in background
        device.pressHome();
        Thread.sleep(2000);
        shot(device, "03-background-home.png");
        Log.i(TAG, "PICHAT_TEST: APP_IN_BACKGROUND");

        // Wait for FCM message notification from User B (sent by box)
        boolean msgNotifOk = false;
        for (int i = 0; i < 20; i++) {
            String dump = device.executeShellCommand("dumpsys notification --noredact");
            if (dump != null && dump.contains("com.giaangroup.pichat") && dump.contains("Test Lab")) {
                msgNotifOk = true;
                break;
            }
            Thread.sleep(2500);
        }
        device.openNotification();
        Thread.sleep(2000);
        if (!msgNotifOk) {
            msgNotifOk = device.hasObject(By.textContains("Test Lab")) || device.hasObject(By.textContains("PiChat"));
        }
        shot(device, "04-message-notification.png");
        Log.i(TAG, "PICHAT_TEST: MESSAGE_NOTIF=" + msgNotifOk);
        device.pressHome();
        Thread.sleep(1500);

        // Turn screen off and wait for incoming call FCM (full-screen IncomingCallActivity + CallRingService)
        Log.i(TAG, "PICHAT_TEST: SCREEN_OFF_WAITING_CALL");
        device.sleep();
        Thread.sleep(2000);

        boolean callUiOk = false;
        boolean ringSvcOk = false;
        for (int i = 0; i < 40; i++) {
            String svcs = device.executeShellCommand("dumpsys activity services " + PKG);
            if (svcs != null && svcs.contains("CallRingService")) {
                ringSvcOk = true;
            }
            String win = device.executeShellCommand("dumpsys window windows");
            boolean hasAct = win != null && win.contains("IncomingCallActivity");
            boolean hasBtns = device.hasObject(By.text("Trả lời")) || device.hasObject(By.text("Từ chối"));
            if (hasAct || hasBtns) {
                callUiOk = true;
                break;
            }
            Thread.sleep(1500);
        }
        Thread.sleep(1500);
        shot(device, "05-incoming-call.png");
        Log.i(TAG, "PICHAT_TEST: INCOMING_CALL_UI=" + callUiOk + " RING_SVC=" + ringSvcOk + " SCREEN_ON=" + device.isScreenOn());

        // Decline call if visible, verify dismissal
        UiObject2 declineBtn = device.findObject(By.text("Từ chối"));
        if (declineBtn != null) {
            declineBtn.click();
            Thread.sleep(2500);
            shot(device, "06-after-decline.png");
            boolean stillRingingUi = device.hasObject(By.textContains("Cuộc gọi thoại đến"));
            Log.i(TAG, "PICHAT_TEST: DECLINED_CALL stillRingingUi=" + stillRingingUi);
            assertTrue("WebView incoming call overlay still visible after native decline", !stillRingingUi);
        }

        assertTrue("Message notification did not appear", msgNotifOk);
        assertTrue("IncomingCallActivity did not appear", callUiOk);
        assertTrue("CallRingService did not run", ringSvcOk);
    }
}

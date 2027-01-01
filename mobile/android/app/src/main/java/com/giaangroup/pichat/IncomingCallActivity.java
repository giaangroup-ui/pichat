package com.giaangroup.pichat;

import android.app.KeyguardManager;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.os.Bundle;
import android.util.Log;
import android.view.Gravity;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;
import androidx.appcompat.app.AppCompatActivity;
import androidx.core.content.ContextCompat;

public class IncomingCallActivity extends AppCompatActivity {
    private String callId;
    private String conv;

    private final BroadcastReceiver dismissReceiver = new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
            String target = intent.getStringExtra("callId");
            if (target == null || target.isEmpty() || target.equals(callId)) {
                finish();
            }
        }
    };

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
            setShowWhenLocked(true);
            setTurnScreenOn(true);
        }
        getWindow().addFlags(
                WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON
                        | WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED
                        | WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON
        );

        callId = getIntent().getStringExtra("callId");
        conv = getIntent().getStringExtra("conv");
        String callerName = getIntent().getStringExtra("callerName");
        String callKind = getIntent().getStringExtra("callKind");
        String kindVi = "video".equals(callKind) ? "Cuộc gọi video đến…" : "Cuộc gọi thoại đến…";
        String who = (callerName != null && !callerName.isEmpty()) ? callerName : "PiChat";

        float dp = getResources().getDisplayMetrics().density;
        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setGravity(Gravity.CENTER_HORIZONTAL);
        root.setBackgroundColor(Color.parseColor("#0B1426"));
        root.setPadding((int) (28 * dp), (int) (72 * dp), (int) (28 * dp), (int) (56 * dp));

        TextView brand = new TextView(this);
        brand.setText("PiChat");
        brand.setTextColor(Color.parseColor("#93C5FD"));
        brand.setTextSize(15);
        brand.setTypeface(Typeface.DEFAULT_BOLD);
        root.addView(brand);

        ImageView icon = new ImageView(this);
        icon.setImageResource(R.mipmap.ic_launcher_round);
        LinearLayout.LayoutParams iconLp = new LinearLayout.LayoutParams((int) (108 * dp), (int) (108 * dp));
        iconLp.topMargin = (int) (36 * dp);
        iconLp.bottomMargin = (int) (24 * dp);
        root.addView(icon, iconLp);

        TextView nameTv = new TextView(this);
        nameTv.setText(who);
        nameTv.setTextColor(Color.WHITE);
        nameTv.setTextSize(28);
        nameTv.setTypeface(Typeface.DEFAULT_BOLD);
        nameTv.setGravity(Gravity.CENTER);
        root.addView(nameTv);

        TextView subTv = new TextView(this);
        subTv.setText(kindVi);
        subTv.setTextColor(Color.parseColor("#CBD5E1"));
        subTv.setTextSize(16);
        subTv.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams subLp = new LinearLayout.LayoutParams(LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        subLp.topMargin = (int) (10 * dp);
        root.addView(subTv, subLp);

        LinearLayout spacer = new LinearLayout(this);
        root.addView(spacer, new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, 0, 1f));

        LinearLayout btnRow = new LinearLayout(this);
        btnRow.setOrientation(LinearLayout.HORIZONTAL);
        btnRow.setGravity(Gravity.CENTER);

        Button btnDecline = makeCircleBtn("Từ chối", "#DC2626", dp);
        btnDecline.setOnClickListener(v -> finishWithAction("decline"));
        LinearLayout.LayoutParams dlp = new LinearLayout.LayoutParams((int) (136 * dp), (int) (56 * dp));
        dlp.rightMargin = (int) (20 * dp);
        btnRow.addView(btnDecline, dlp);

        Button btnAccept = makeCircleBtn("Trả lời", "#16A34A", dp);
        btnAccept.setOnClickListener(v -> finishWithAction("accept"));
        LinearLayout.LayoutParams alp = new LinearLayout.LayoutParams((int) (136 * dp), (int) (56 * dp));
        btnRow.addView(btnAccept, alp);

        root.addView(btnRow);
        setContentView(root);
        Log.i("PiChatCall", "IncomingCallActivity shown callId=" + callId + " caller=" + callerName);

        ContextCompat.registerReceiver(this, dismissReceiver, new IntentFilter(CallRingService.ACTION_DISMISS_UI), ContextCompat.RECEIVER_NOT_EXPORTED);
    }

    private Button makeCircleBtn(String label, String hex, float dp) {
        Button b = new Button(this);
        b.setText(label);
        b.setTextColor(Color.WHITE);
        b.setTextSize(16);
        b.setTypeface(Typeface.DEFAULT_BOLD);
        b.setAllCaps(false);
        GradientDrawable bg = new GradientDrawable();
        bg.setColor(Color.parseColor(hex));
        bg.setCornerRadius(28 * dp);
        b.setBackground(bg);
        return b;
    }

    private void finishWithAction(String action) {
        CallRingService.stop(this, callId);
        if ("accept".equals(action) && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            KeyguardManager km = (KeyguardManager) getSystemService(Context.KEYGUARD_SERVICE);
            if (km != null && km.isKeyguardLocked()) {
                km.requestDismissKeyguard(this, null);
            }
        }
        Intent open = new Intent(this, MainActivity.class);
        open.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        if (callId != null) open.putExtra("callId", callId);
        if (conv != null) open.putExtra("conv", conv);
        open.putExtra("callAction", action);
        startActivity(open);
        finish();
    }

    @Override
    protected void onDestroy() {
        try { unregisterReceiver(dismissReceiver); } catch (Exception ignored) {}
        super.onDestroy();
    }
}

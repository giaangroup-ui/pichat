package com.giaangroup.pichat;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

public class CallActionReceiver extends BroadcastReceiver {
    public static final String ACTION_ACCEPT = "com.giaangroup.pichat.CALL_ACCEPT";
    public static final String ACTION_DECLINE = "com.giaangroup.pichat.CALL_DECLINE";

    @Override
    public void onReceive(Context ctx, Intent intent) {
        if (intent == null) return;
        String callId = intent.getStringExtra("callId");
        String conv = intent.getStringExtra("conv");
        String act = ACTION_ACCEPT.equals(intent.getAction()) ? "accept" : "decline";
        CallRingService.stop(ctx, callId);

        Intent open = new Intent(ctx, MainActivity.class);
        open.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        if (callId != null) open.putExtra("callId", callId);
        if (conv != null) open.putExtra("conv", conv);
        open.putExtra("callAction", act);
        ctx.startActivity(open);
    }
}

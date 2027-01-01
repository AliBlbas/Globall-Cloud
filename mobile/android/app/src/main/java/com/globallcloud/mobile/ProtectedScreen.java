package com.globallcloud.mobile;

import android.app.KeyguardManager;
import android.content.Intent;
import android.hardware.biometrics.BiometricPrompt;
import android.os.Build;
import android.os.CancellationSignal;

/** OS confirmation protects a local view. It never supplies a site credential. */
abstract class ProtectedScreen extends AppScreen {
    private static final int UNLOCK = 200;
    private Runnable approved;
    private CancellationSignal prompt;

    final boolean verifying() { return approved != null; }

    final void verifyDevice(Runnable onSuccess) {
        if (verifying() || isFinishing()) return;
        KeyguardManager manager = getSystemService(KeyguardManager.class);
        if (manager == null || !manager.isDeviceSecure()) {
            notifyUser(words.noLock());
            return;
        }
        approved = onSuccess;
        try {
            if (Build.VERSION.SDK_INT >= 29) {
                prompt = new CancellationSignal();
                BiometricPrompt dialog = new BiometricPrompt.Builder(this)
                    .setTitle("Globall Cloud").setSubtitle(words.unlock())
                    .setDeviceCredentialAllowed(true).build();
                dialog.authenticate(prompt, getMainExecutor(), new BiometricPrompt.AuthenticationCallback(){
                    @Override public void onAuthenticationError(int code, CharSequence text) {
                        finishConfirmation(false);
                    }
                    @Override public void onAuthenticationSucceeded(BiometricPrompt.AuthenticationResult result) {
                        finishConfirmation(true);
                    }
                });
            } else {
                Intent check = manager.createConfirmDeviceCredentialIntent("Globall Cloud",words.unlock());
                if (check != null) startActivityForResult(check, UNLOCK);
                else finishConfirmation(false);
            }
        } catch (RuntimeException unavailable) {
            finishConfirmation(false);
            notifyUser(words.noLock());
        }
    }

    private void finishConfirmation(boolean success) {
        Runnable next = approved;
        approved = null;
        prompt = null;
        if (success && next != null && !isDestroyed() && !isFinishing()) next.run();
    }

    @Override protected void onActivityResult(int code, int result, Intent data) {
        super.onActivityResult(code,result,data);
        if (code == UNLOCK) finishConfirmation(result == RESULT_OK);
    }

    @Override protected void onDestroy() {
        approved = null;
        if (prompt != null) prompt.cancel();
        super.onDestroy();
    }
}

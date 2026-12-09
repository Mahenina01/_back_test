package com.smartincubator.couveuse;

import android.os.Bundle;
import androidx.activity.EdgeToEdge;
import androidx.core.splashscreen.SplashScreen;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        // Écran de lancement (caneton) : avant super.onCreate, comme l'exige core-splashscreen.
        SplashScreen.installSplashScreen(this);
        registerPlugin(LocalNetworkPlugin.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
    }
}

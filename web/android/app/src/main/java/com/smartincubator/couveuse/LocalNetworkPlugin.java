package com.smartincubator.couveuse;

import android.Manifest;
import android.os.Build;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

/**
 * Autorisation « appareils du réseau local » (Android 17+, ACCESS_LOCAL_NETWORK) :
 * nécessaire pour joindre le MASTER ESP32 (192.168.4.1 ou Wi-Fi de l'exploitation).
 * Avant Android 17, l'accès au réseau local ne demande aucune autorisation.
 */
@CapacitorPlugin(
    name = "LocalNetwork",
    permissions = { @Permission(alias = "localNetwork", strings = { "android.permission.ACCESS_LOCAL_NETWORK" }) }
)
public class LocalNetworkPlugin extends Plugin {

    private boolean required() {
        return Build.VERSION.SDK_INT >= 37;
    }

    private void resolve(PluginCall call) {
        JSObject result = new JSObject();
        result.put("state", required() ? getPermissionState("localNetwork").toString() : "granted");
        call.resolve(result);
    }

    @PluginMethod
    public void check(PluginCall call) {
        resolve(call);
    }

    @PluginMethod
    public void request(PluginCall call) {
        if (!required() || getPermissionState("localNetwork") == PermissionState.GRANTED) {
            resolve(call);
            return;
        }
        requestPermissionForAlias("localNetwork", call, "onPermission");
    }

    @PermissionCallback
    private void onPermission(PluginCall call) {
        resolve(call);
    }
}

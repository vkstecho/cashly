package com.vkstech.cashly

import android.Manifest
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.getcapacitor.annotation.Permission
import com.getcapacitor.annotation.PermissionCallback

@CapacitorPlugin(name = "SmsInbox", permissions = [
    Permission(strings = [Manifest.permission.READ_SMS, Manifest.permission.RECEIVE_SMS], alias = "tracking")
])
class SmsInboxPlugin : Plugin() {
    private fun withOwner(call: PluginCall, action: (String) -> Unit) {
        val owner = call.getString("owner")
        if (!SmsTrackingStore.validOwner(owner)) { call.reject("Authenticated owner required"); return }
        try { action(owner!!) }
        catch (_: SecurityException) { call.reject("SMS permission unavailable") }
        catch (_: Exception) { call.reject("SMS tracking operation unavailable") }
    }

    @PluginMethod fun status(call: PluginCall) = withOwner(call) {
        call.resolve(SmsTrackingStore.status(context, it))
    }
    @PluginMethod fun requestPermission(call: PluginCall) {
        if (SmsTrackingStore.allowed(context)) permissionResult(call)
        else requestPermissionForAlias("tracking", call, "permissionResult")
    }
    @PermissionCallback private fun permissionResult(call: PluginCall) {
        call.resolve(JSObject().put("status", if (SmsTrackingStore.allowed(context)) "granted" else "denied"))
    }
    @PluginMethod fun enable(call: PluginCall) = withOwner(call) {
        SmsTrackingStore.enable(context, it)
        SmsScanWorker.schedule(context)
        SmsScanWorker.now(context)
        call.resolve()
    }
    @PluginMethod fun pause(call: PluginCall) = withOwner(call) {
        if (SmsTrackingStore.pause(context, it)) SmsScanWorker.stop(context)
        call.resolve()
    }
    @PluginMethod fun reconcile(call: PluginCall) = withOwner(call) {
        if (SmsTrackingStore.status(context,it).optBoolean("enabled") && SmsTrackingStore.allowed(context)) SmsScanWorker.now(context)
        call.resolve()
    }
    @PluginMethod fun rescan(call: PluginCall) = withOwner(call) {
        val days = call.getInt("days") ?: 0
        if (days != 0) SmsTrackingStore.resetRange(context, it, days)
        SmsScanWorker.now(context, replace = days != 0)
        call.resolve()
    }
    @PluginMethod fun pending(call: PluginCall) = withOwner(call) {
        call.resolve(JSObject().put("messages", SmsTrackingStore.pending(context, it)))
    }
    @PluginMethod fun acknowledge(call: PluginCall) = withOwner(call) { owner ->
        val array = call.getArray("ids") ?: return@withOwner call.reject("SMS event IDs required")
        val ids = (0 until minOf(40, array.length())).mapNotNull { array.optString(it).takeIf { id -> id.matches(Regex("[0-9a-f]{64}")) } }
        SmsTrackingStore.acknowledge(context, owner, ids)
        call.resolve()
    }
}

package com.vkstech.cashly

import android.graphics.Color
import android.os.Build
import android.view.WindowManager
import androidx.core.view.WindowInsetsControllerCompat
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin

@CapacitorPlugin(name = "CashlySystemBars")
class CashlySystemBarsPlugin : Plugin() {
    @PluginMethod fun setAppearance(call: PluginCall) {
        val dark = call.getBoolean("dark") ?: false
        activity.runOnUiThread {
            val window = activity.window
            window.addFlags(WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS)
            window.statusBarColor = Color.parseColor(if (dark) "#141D23" else "#F3F6F4")
            window.navigationBarColor = Color.parseColor(if (dark || Build.VERSION.SDK_INT < 26) "#141D23" else "#F3F6F4")
            if (Build.VERSION.SDK_INT >= 29) window.isNavigationBarContrastEnforced = false
            val system = WindowInsetsControllerCompat(window, window.decorView)
            system.isAppearanceLightStatusBars = !dark
            system.isAppearanceLightNavigationBars = !dark
            call.resolve()
        }
    }
}

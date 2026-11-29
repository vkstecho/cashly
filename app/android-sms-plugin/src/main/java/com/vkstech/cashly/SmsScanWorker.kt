package com.vkstech.cashly

import android.content.Context
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.ExistingWorkPolicy
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.Worker
import androidx.work.WorkerParameters
import java.util.concurrent.TimeUnit

class SmsScanWorker(context: Context, parameters: WorkerParameters) : Worker(context, parameters) {
    override fun doWork(): Result = try {
        var more = true
        repeat(8) {
            if (more && !isStopped) more = SmsTrackingStore.scanPage(applicationContext)
        }
        if (more && !isStopped) Result.retry() else Result.success()
    } catch (_: SecurityException) {
        Result.success()
    } catch (_: Exception) {
        Result.retry()
    }

    companion object {
        internal fun schedule(context: Context) {
            WorkManager.getInstance(context).enqueueUniquePeriodicWork("cashly-sms-hourly",
                ExistingPeriodicWorkPolicy.KEEP, PeriodicWorkRequestBuilder<SmsScanWorker>(1, TimeUnit.HOURS).build())
        }
        internal fun now(context: Context, replace: Boolean = false) {
            WorkManager.getInstance(context).enqueueUniqueWork("cashly-sms-reconcile",
                if (replace) ExistingWorkPolicy.REPLACE else ExistingWorkPolicy.KEEP,
                OneTimeWorkRequestBuilder<SmsScanWorker>().build())
        }
        internal fun stop(context: Context) {
            val manager = WorkManager.getInstance(context)
            manager.cancelUniqueWork("cashly-sms-reconcile")
            manager.cancelUniqueWork("cashly-sms-hourly")
        }
    }
}

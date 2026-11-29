package com.vkstech.cashly

import android.Manifest
import android.content.ContentValues
import android.content.Context
import android.content.pm.PackageManager
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteOpenHelper
import android.provider.Telephony
import androidx.core.content.ContextCompat
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import java.security.MessageDigest
import java.util.UUID

internal object SmsTrackingStore {
    private const val overlap = 120_000L
    private const val pageSize = 250
    private const val day = 86_400_000L
    private val financial = Regex("""(?:₹|\bINR\b|\bRs\.?\s*\d|\bUPI\b|\bNEFT\b|\bIMPS\b|\bRTGS\b|\bATM\b)""", RegexOption.IGNORE_CASE)
    private val movement = Regex("""\b(?:debited|credited|spent|paid|payment|withdrawn|received|deposited|sent|purchase|refund|reversal|reversed|transferred|salary)\b""", RegexOption.IGNORE_CASE)
    private val excluded = Regex("""\b(?:OTP|verification code|one.time password|failed|declined|unsuccessful|payment request|loan offer)\b""", RegexOption.IGNORE_CASE)
    private val ownerPattern = Regex("[A-Za-z0-9_-]{1,128}")
    @Volatile private var dbHelper: SmsDb? = null

    private class SmsDb(context: Context) : SQLiteOpenHelper(context, "cashly_sms.db", null, 1) {
        override fun onConfigure(db: SQLiteDatabase) {
            db.rawQuery("PRAGMA secure_delete=ON", null).use { it.moveToFirst() }
        }
        override fun onCreate(db: SQLiteDatabase) {
            db.execSQL("""CREATE TABLE pending (owner TEXT NOT NULL, event TEXT NOT NULL,
                sender TEXT, body TEXT, stamp INTEGER NOT NULL, PRIMARY KEY(owner,event))""")
            db.execSQL("CREATE INDEX pending_scan ON pending(owner, stamp)")
        }
        override fun onUpgrade(db: SQLiteDatabase, oldVersion: Int, newVersion: Int) =
            error("Unsupported Cashly SMS database migration")
    }
    @Synchronized private fun db(context: Context): SQLiteDatabase {
        return (dbHelper ?: SmsDb(context.applicationContext).also { dbHelper = it }).writableDatabase
    }
    private fun prefs(context: Context) = context.getSharedPreferences("cashly_sms_tracking", Context.MODE_PRIVATE)
    fun validOwner(owner: String?) = owner != null && ownerPattern.matches(owner)
    private fun has(context: Context, permission: String) =
        ContextCompat.checkSelfPermission(context, permission) == PackageManager.PERMISSION_GRANTED
    fun allowed(context: Context) = has(context, Manifest.permission.READ_SMS) && has(context, Manifest.permission.RECEIVE_SMS)
    private fun activeOwner(context: Context) = prefs(context).getString("owner", null)
    private fun activeFor(context: Context, owner: String) = activeOwner(context) == owner && allowed(context)

    @Synchronized fun enable(context: Context, owner: String) {
        check(validOwner(owner) && allowed(context))
        val state = prefs(context)
        if (activeOwner(context) == owner) return
        val now = System.currentTimeMillis()
        val previousCutover = state.getLong("cutover_$owner", now)
        check(state.edit().putString("owner", owner).putString("generation", UUID.randomUUID().toString())
            .putLong("cutover_$owner", previousCutover).putLong("cursor_$owner", state.getLong("cursor_$owner", now - overlap))
            .putLong("cursorId_$owner", state.getLong("cursorId_$owner", 0)).commit())
    }

    @Synchronized fun pause(context: Context, owner: String): Boolean {
        if (activeOwner(context) != owner) return false
        check(prefs(context).edit().remove("owner").putString("generation", UUID.randomUUID().toString()).commit())
        return true
    }

    @Synchronized fun resetRange(context: Context, owner: String, days: Int) {
        check(activeFor(context, owner) && days in setOf(0, 30, 90, 365, -1))
        val state = prefs(context)
        val from = when (days) {
            -1 -> 0L
            0 -> state.getLong("cutover_$owner", System.currentTimeMillis()) - overlap
            else -> System.currentTimeMillis() - days * day
        }
        check(state.edit().putLong("cursor_$owner", from.coerceAtLeast(0)).putLong("cursorId_$owner", 0)
            .putString("generation", UUID.randomUUID().toString()).commit())
    }

    data class Capture(val owner: String, val generation: String?)
    @Synchronized fun capture(context: Context): Capture? {
        val owner = activeOwner(context) ?: return null
        if (!activeFor(context,owner)) return null
        return Capture(owner,prefs(context).getString("generation",null))
    }
    @Synchronized fun enqueueIfActive(context: Context, delivery: Capture, body: String, sender: String, date: Long) {
        if (capture(context) != delivery) return
        enqueue(db(context), delivery.owner, body, sender, date)
    }

    private fun enqueue(db: SQLiteDatabase, owner: String, body: String, sender: String, date: Long) {
        if (date <= 0 || body.length > 4096 || !financial.containsMatchIn(body) ||
            !movement.containsMatchIn(body) || excluded.containsMatchIn(body)) return
        val address = sender.trim().take(48).uppercase(java.util.Locale.ROOT)
        val text = body.trim().replace(Regex("\\s+"), " ")
        val key = MessageDigest.getInstance("SHA-256").digest("$address|$date|$text".toByteArray(Charsets.UTF_8))
            .joinToString("") { "%02x".format(it) }
        db.insertWithOnConflict("pending", null, ContentValues().apply {
            put("owner", owner); put("event", key); put("sender", address); put("body", text); put("stamp", date)
        }, SQLiteDatabase.CONFLICT_IGNORE)
    }

    private data class CursorState(val owner: String, val generation: String?, val date: Long, val id: Long)
    private data class InboxRow(val id: Long, val received: Long, val sent: Long, val sender: String, val body: String)

    /** Catch-up window is durable. Each query advances by (receive date, provider ID). */
    fun scanPage(context: Context): Boolean {
        val state = prefs(context)
        val scan = synchronized(this) {
            val owner = activeOwner(context) ?: return false
            if (!activeFor(context, owner)) return false
            CursorState(owner, state.getString("generation", null), state.getLong("cursor_$owner", 0),
                state.getLong("cursorId_$owner", 0))
        }
        val cols = arrayOf("_id", Telephony.Sms.DATE, Telephony.Sms.DATE_SENT, Telephony.Sms.ADDRESS, Telephony.Sms.BODY)
        val started = System.currentTimeMillis()
        val page: List<InboxRow> = context.contentResolver.query(Telephony.Sms.Inbox.CONTENT_URI, cols,
            "(date > ? OR (date = ? AND _id > ?)) AND date <= ?",
            arrayOf(scan.date.toString(), scan.date.toString(), scan.id.toString(), started.toString()),
            "date ASC, _id ASC")?.use { cursor ->
            buildList<InboxRow> {
                while (size < pageSize + 1 && cursor.moveToNext()) add(InboxRow(cursor.getLong(0),
                    cursor.getLong(1),cursor.getLong(2),cursor.getString(3).orEmpty(),cursor.getString(4).orEmpty()))
            }
        } ?: error("Inbox unavailable")
        return synchronized(this) {
            if (!activeFor(context, scan.owner) || state.getString("generation", null) != scan.generation) return@synchronized false
            val batch = page.take(pageSize)
            val storage = db(context)
            storage.beginTransaction()
            try {
                for (row in batch) enqueue(storage, scan.owner, row.body, row.sender,
                    if (row.sent > 0) row.sent else row.received)
                storage.setTransactionSuccessful()
            } finally { storage.endTransaction() }
            val more = page.size > pageSize
            val progress = state.edit()
            if (more) {
                progress.putLong("cursor_${scan.owner}", batch.last().received)
                    .putLong("cursorId_${scan.owner}", batch.last().id)
            } else {
                progress.putLong("cursor_${scan.owner}", (started - overlap).coerceAtLeast(0))
                    .putLong("cursorId_${scan.owner}", 0).putLong("last_${scan.owner}", started)
            }
            check(progress.commit())
            more
        }
    }

    @Synchronized fun status(context: Context, owner: String): JSObject {
        val count = db(context).rawQuery("SELECT COUNT(*) FROM pending WHERE owner=? AND body IS NOT NULL", arrayOf(owner))
            .use { if (it.moveToFirst()) it.getInt(0) else 0 }
        return JSObject().apply {
            put("supported", true)
            put("enabled", activeOwner(context) == owner)
            put("permission", if (allowed(context)) "granted" else "denied")
            put("lastScan", prefs(context).getLong("last_$owner", 0))
            put("pending", count)
        }
    }
    @Synchronized fun pending(context: Context, owner: String): JSArray {
        val output = JSArray()
        if (!activeFor(context,owner)) return output
        val cutover = prefs(context).getLong("cutover_$owner", Long.MAX_VALUE)
        db(context).rawQuery("SELECT event,sender,body,stamp FROM pending WHERE owner=? AND body IS NOT NULL ORDER BY stamp,event LIMIT 40",
            arrayOf(owner)).use { cursor ->
            while (cursor.moveToNext()) output.put(JSObject().apply {
                put("eventId",cursor.getString(0)); put("address",cursor.getString(1)); put("body",cursor.getString(2))
                put("date",cursor.getLong(3)); put("historical",cursor.getLong(3) < cutover)
            })
        }
        return output
    }
    @Synchronized fun acknowledge(context: Context, owner: String, ids: List<String>) {
        if (!activeFor(context,owner)) return
        val storage = db(context)
        storage.beginTransaction()
        try {
            ids.forEach { id ->
                storage.update("pending", ContentValues().apply { putNull("body"); putNull("sender") },
                    "owner=? AND event=?", arrayOf(owner,id))
            }
            storage.setTransactionSuccessful()
        } finally { storage.endTransaction() }
    }
}

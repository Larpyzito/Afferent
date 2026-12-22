package com.pocketpalai.sandbox

import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.ServiceConnection
import android.os.DeadObjectException
import android.os.IBinder
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.modules.core.DeviceEventManagerModule
import org.json.JSONObject
import java.util.concurrent.ArrayBlockingQueue
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger

/**
 * The app's end of the code sandbox. Starts the isolated process, hands it the code,
 * and passes each request the code makes to JavaScript, which checks and runs it
 * exactly as the matching experiment step would.
 */
class SandboxModule(private val context: ReactApplicationContext) :
    ReactContextBaseJavaModule(context) {

    override fun getName() = "AfferentSandbox"

    private val worker = Executors.newSingleThreadExecutor()
    private val nextId = AtomicInteger()
    private val waiting = ConcurrentHashMap<Int, ArrayBlockingQueue<Pair<Boolean, String>>>()

    @Volatile
    private var sandbox: ISandbox? = null
    private var connection: ServiceConnection? = null

    private fun connect(): ISandbox {
        sandbox?.let { if (it.asBinder().isBinderAlive) return it }
        disconnect()
        val ready = CountDownLatch(1)
        val conn = object : ServiceConnection {
            override fun onServiceConnected(name: ComponentName, binder: IBinder) {
                sandbox = ISandbox.Stub.asInterface(binder)
                ready.countDown()
            }

            override fun onServiceDisconnected(name: ComponentName) {
                sandbox = null
                failWaiting("The sandbox stopped")
            }
        }
        connection = conn
        val ok = context.bindService(
            Intent(context, SandboxService::class.java),
            conn,
            Context.BIND_AUTO_CREATE,
        )
        if (!ok || !ready.await(15, TimeUnit.SECONDS)) {
            disconnect()
            throw IllegalStateException("The sandbox could not be started")
        }
        return sandbox ?: throw IllegalStateException("The sandbox could not be started")
    }

    private fun disconnect() {
        connection?.let { runCatching { context.unbindService(it) } }
        connection = null
        sandbox = null
    }

    private fun failWaiting(message: String) {
        for (q in waiting.values) q.offer(false to message)
        waiting.clear()
    }

    /** Sends a request to JavaScript and waits for its answer. */
    private fun askJs(name: String, args: String): String {
        val id = nextId.incrementAndGet()
        val answer = ArrayBlockingQueue<Pair<Boolean, String>>(1)
        waiting[id] = answer
        val event = Arguments.createMap().apply {
            putInt("id", id)
            putString("name", name)
            putString("args", args)
        }
        context
            .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
            .emit("AfferentSandboxCall", event)
        val (ok, value) = answer.take()
        return if (ok) value else "\u0000" + value
    }

    @ReactMethod
    fun run(source: String, vars: String, timeMs: Int, memoryMb: Int, promise: Promise) {
        worker.execute {
            val result = StringBuilder()
            val host = object : ISandboxHost.Stub() {
                override fun call(name: String, args: String): String? =
                    when (name) {
                        // Variables and results travel in pieces: one binder call carries
                        // at most about 1 MB.
                        "__vars" -> {
                            val start = (args.toIntOrNull() ?: 0) * CHUNK
                            if (start >= vars.length) null
                            else vars.substring(start, minOf(vars.length, start + CHUNK))
                        }
                        "__result" -> {
                            result.append(args)
                            ""
                        }
                        else -> askJs(name, args)
                    }
            }
            val out = JSONObject()
            try {
                val problem = connect().run(source, timeMs, memoryMb, host)
                if (problem.isEmpty()) {
                    promise.resolve("{\"vars\":$result}")
                    return@execute
                }
                out.put("error", problem)
            } catch (e: DeadObjectException) {
                disconnect()
                out.put(
                    "error",
                    "The sandbox stopped in the middle of the code, most likely out of memory or stopped. It starts fresh next time.",
                )
            } catch (e: Exception) {
                disconnect()
                out.put("error", e.message ?: "The sandbox failed")
            } finally {
                failWaiting("The code has ended")
            }
            promise.resolve(out.toString())
        }
    }

    @ReactMethod
    fun reply(id: Int, value: String, isError: Boolean) {
        waiting.remove(id)?.offer(!isError to value)
    }

    /** Ends running code at once: the whole sandbox process goes. */
    @ReactMethod
    fun abort() {
        runCatching { sandbox?.quit() }
        failWaiting("Stopped")
    }

    @ReactMethod
    fun addListener(eventName: String) {}

    @ReactMethod
    fun removeListeners(count: Int) {}

    override fun invalidate() {
        abort()
        disconnect()
        super.invalidate()
    }

    companion object {
        private const val CHUNK = 200_000
    }
}

package com.pocketpalai.sandbox

import android.app.Service
import android.content.Intent
import android.os.IBinder
import android.os.Process

/**
 * Runs experiment code in a process of its own that Android marks as isolated: it has
 * no permissions, no file storage and no system services, and it shares nothing with
 * the app but the one connection the app hands it. See AndroidManifest.xml.
 */
class SandboxService : Service() {
    private val binder = object : ISandbox.Stub() {
        override fun run(source: String, timeMs: Int, memoryMb: Int, host: ISandboxHost): String =
            try {
                SandboxEngine.nativeRun(source, timeMs, memoryMb, HostBridge(host))
            } catch (t: Throwable) {
                t.message ?: t.javaClass.simpleName
            }

        override fun quit() {
            Process.killProcess(Process.myPid())
        }
    }

    override fun onBind(intent: Intent): IBinder = binder
}

/** The JavaScript engine, in native code (src/main/jni/src/sandbox.cpp). */
object SandboxEngine {
    init {
        System.loadLibrary("afferentsandbox")
    }

    @JvmStatic
    external fun nativeRun(source: String, timeMs: Int, memoryMb: Int, host: HostBridge): String
}

/** Called from native code for each request the code makes. */
class HostBridge(private val host: ISandboxHost) {
    fun call(name: String, args: String): String? =
        try {
            host.call(name, args)
        } catch (e: Exception) {
            "\u0000" + (e.message ?: "The app did not answer")
        }
}

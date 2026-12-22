package com.pocketpalai.sandbox;

import com.pocketpalai.sandbox.ISandboxHost;

/** The sandbox process. */
interface ISandbox {
    /** Runs code to the end. Returns "" when it finished, or what went wrong. */
    String run(String source, int timeMs, int memoryMb, ISandboxHost host);

    /** Ends the sandbox process at once, even in the middle of a run. */
    oneway void quit();
}

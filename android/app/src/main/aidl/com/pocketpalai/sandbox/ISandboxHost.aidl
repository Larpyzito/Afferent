package com.pocketpalai.sandbox;

/** The app's side: the only thing code in the sandbox can talk to. */
interface ISandboxHost {
    /** Returns the answer; an answer starting with U+0000 is an error message. */
    String call(String name, String args);
}

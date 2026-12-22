// The code sandbox's JavaScript engine: a fresh Hermes runtime per Code step, inside
// the isolated sandbox process (SandboxService.kt).
//
// The runtime holds only the standard JavaScript built-ins plus the functions defined
// in PRELUDE below, every one of which goes through __host: a single function that
// sends a named request to the app and returns its answer. There is no file, network,
// module or system access in a Hermes runtime to begin with, and the process itself is
// isolated by Android on top of that.
//
// Limits: a time limit that counts only the code's own time (paused while the app
// answers a request), and a heap limit. Code that hits either is stopped with a message.

#include <jni.h>

#include <chrono>
#include <memory>
#include <string>

#include <hermes/hermes.h>
#include <hermes/Public/GCConfig.h>
#include <hermes/Public/JSOutOfMemoryError.h>
#include <hermes/Public/RuntimeConfig.h>
#include <jsi/jsi.h>

namespace jsi = facebook::jsi;

namespace {

// The API code sees. Requests are synchronous here; `await` on them works as well.
const char *PRELUDE = R"JS(
var vars = (function () {
  var text = '';
  for (var i = 0; ; i++) {
    var part = __host('__vars', String(i));
    if (part === null || part === undefined) break;
    text += part;
  }
  return JSON.parse(text);
})();
function __call(name, arg) {
  var r = __host(name, JSON.stringify(arg === undefined ? null : arg));
  return r === null || r === undefined || r === '' ? null : JSON.parse(r);
}
function generate(o) { return __call('generate', o); }
function choose(o) { return __call('choose', o); }
function setDials(o) { return __call('setDials', o); }
function setLoras(o) { return __call('setLoras', o); }
function readDials(o) { return __call('readDials', o); }
function random(stream) { return __call('random', stream === undefined ? null : stream); }
function record(row) { return __call('record', row); }
function log() {
  var parts = [];
  for (var i = 0; i < arguments.length; i++) {
    var x = arguments[i];
    parts.push(typeof x === 'string' ? x : JSON.stringify(x));
  }
  return __call('log', parts.join(' '));
}
var console = {log: log, warn: log, error: log, info: log};
var __finished = false, __failure = null;
)JS";

const char *EPILOGUE = R"JS(
function __send() {
  var text = JSON.stringify(vars === undefined ? {} : vars);
  for (var i = 0; i < text.length; i += 200000) __host('__result', text.slice(i, i + 200000));
}
)JS";

struct Clock {
  using clock = std::chrono::steady_clock;
  uint32_t limitMs;
  uint64_t usedMs = 0;
  clock::time_point since = clock::now();

  uint32_t remaining() const {
    return usedMs >= limitMs ? 1 : static_cast<uint32_t>(limitMs - usedMs);
  }
  void pause() {
    usedMs += std::chrono::duration_cast<std::chrono::milliseconds>(clock::now() - since).count();
  }
  void resume() { since = clock::now(); }
};

// Java strings are UTF-16 and JNI's own UTF-8 is not standard UTF-8 (it mangles emoji),
// so text crosses here by hand.
std::string fromJava(JNIEnv *env, jstring s) {
  if (!s) return std::string();
  const jsize n = env->GetStringLength(s);
  const jchar *c = env->GetStringChars(s, nullptr);
  std::string out;
  out.reserve(n);
  for (jsize i = 0; i < n; i++) {
    uint32_t cp = c[i];
    if (cp >= 0xD800 && cp <= 0xDBFF && i + 1 < n && c[i + 1] >= 0xDC00 && c[i + 1] <= 0xDFFF) {
      cp = 0x10000 + ((cp - 0xD800) << 10) + (c[i + 1] - 0xDC00);
      i++;
    }
    if (cp < 0x80) {
      out += static_cast<char>(cp);
    } else if (cp < 0x800) {
      out += static_cast<char>(0xC0 | (cp >> 6));
      out += static_cast<char>(0x80 | (cp & 0x3F));
    } else if (cp < 0x10000) {
      out += static_cast<char>(0xE0 | (cp >> 12));
      out += static_cast<char>(0x80 | ((cp >> 6) & 0x3F));
      out += static_cast<char>(0x80 | (cp & 0x3F));
    } else {
      out += static_cast<char>(0xF0 | (cp >> 18));
      out += static_cast<char>(0x80 | ((cp >> 12) & 0x3F));
      out += static_cast<char>(0x80 | ((cp >> 6) & 0x3F));
      out += static_cast<char>(0x80 | (cp & 0x3F));
    }
  }
  env->ReleaseStringChars(s, c);
  return out;
}

jstring toJava(JNIEnv *env, const std::string &s) {
  std::u16string out;
  out.reserve(s.size());
  for (size_t i = 0; i < s.size();) {
    const auto b = static_cast<unsigned char>(s[i]);
    uint32_t cp;
    size_t len;
    if (b < 0x80) {
      cp = b;
      len = 1;
    } else if ((b >> 5) == 0x6) {
      cp = b & 0x1F;
      len = 2;
    } else if ((b >> 4) == 0xE) {
      cp = b & 0x0F;
      len = 3;
    } else if ((b >> 3) == 0x1E) {
      cp = b & 0x07;
      len = 4;
    } else {
      cp = 0xFFFD;
      len = 1;
    }
    if (len > 1) {
      if (i + len > s.size()) {
        cp = 0xFFFD;
        len = 1;
      } else {
        for (size_t k = 1; k < len; k++) cp = (cp << 6) | (static_cast<unsigned char>(s[i + k]) & 0x3F);
      }
    }
    if (cp >= 0x10000) {
      cp -= 0x10000;
      out += static_cast<char16_t>(0xD800 + (cp >> 10));
      out += static_cast<char16_t>(0xDC00 + (cp & 0x3FF));
    } else {
      out += static_cast<char16_t>(cp);
    }
    i += len;
  }
  return env->NewString(reinterpret_cast<const jchar *>(out.data()), static_cast<jsize>(out.size()));
}

std::string run(JNIEnv *env, const std::string &source, int timeMs, int memoryMb, jobject host) {
  jclass bridge = env->GetObjectClass(host);
  jmethodID call = env->GetMethodID(bridge, "call", "(Ljava/lang/String;Ljava/lang/String;)Ljava/lang/String;");
  if (!call) return "The sandbox could not reach the app";

  const uint32_t heap = static_cast<uint32_t>(memoryMb > 4 ? memoryMb : 4) << 20;
  auto config = ::hermes::vm::RuntimeConfig::Builder()
                    .withGCConfig(::hermes::vm::GCConfig::Builder()
                                      .withInitHeapSize(std::min<uint32_t>(heap, 8u << 20))
                                      .withMaxHeapSize(heap)
                                      .build())
                    .withES6Class(true)
                    .withES6Promise(true)
                    .withMicrotaskQueue(true)
                    .withEnableHermesInternal(false)
                    .withIntl(false)
                    .build();
  std::unique_ptr<facebook::hermes::HermesRuntime> rt = facebook::hermes::makeHermesRuntime(config);
  Clock clock{static_cast<uint32_t>(timeMs > 0 ? timeMs : 10000)};
  std::string hostError;

  auto hostFn = jsi::Function::createFromHostFunction(
      *rt, jsi::PropNameID::forAscii(*rt, "__host"), 2,
      [&](jsi::Runtime &r, const jsi::Value &, const jsi::Value *args, size_t count) -> jsi::Value {
        if (count < 2 || !args[0].isString() || !args[1].isString()) {
          throw jsi::JSError(r, "__host needs a name and a text");
        }
        const std::string name = args[0].getString(r).utf8(r);
        const std::string arg = args[1].getString(r).utf8(r);
        // The app's time does not count against the code's limit.
        rt->unwatchTimeLimit();
        clock.pause();
        jstring jn = toJava(env, name);
        jstring ja = toJava(env, arg);
        auto reply = static_cast<jstring>(env->CallObjectMethod(host, call, jn, ja));
        env->DeleteLocalRef(jn);
        env->DeleteLocalRef(ja);
        std::string text;
        bool isNull = reply == nullptr;
        if (env->ExceptionCheck()) {
          env->ExceptionClear();
          text = std::string("\0The app did not answer", 23);
        } else if (reply) {
          text = fromJava(env, reply);
          env->DeleteLocalRef(reply);
        }
        clock.resume();
        rt->watchTimeLimit(clock.remaining());
        if (!text.empty() && text[0] == '\0') {
          throw jsi::JSError(r, text.substr(1));
        }
        if (isNull) return jsi::Value::null();
        return jsi::String::createFromUtf8(r, text);
      });
  rt->global().setProperty(*rt, "__host", hostFn);

  // The code runs as the body of an async function, so `await` works anywhere in it.
  const std::string wrapped = std::string(PRELUDE) + EPILOGUE +
      "(async function () {\n" + source +
      "\n})().then(function () { __finished = true; }, function (e) {"
      " __failure = e && e.stack ? String(e.stack) : String(e); });\n";

  try {
    rt->watchTimeLimit(clock.remaining());
    rt->evaluateJavaScript(std::make_shared<jsi::StringBuffer>(wrapped), "experiment-code.js");
    // Every request answers at once, so the code finishes while its promises settle.
    while (!rt->drainMicrotasks()) {
    }
    rt->unwatchTimeLimit();
    jsi::Value failure = rt->global().getProperty(*rt, "__failure");
    if (failure.isString()) {
      return failure.getString(*rt).utf8(*rt);
    }
    if (!rt->global().getProperty(*rt, "__finished").getBool()) {
      return "The code waited for something that never came (a promise that never settles)";
    }
    rt->watchTimeLimit(clock.remaining());
    rt->global().getPropertyAsFunction(*rt, "__send").call(*rt);
    rt->unwatchTimeLimit();
    return "";
  } catch (const ::hermes::vm::JSOutOfMemoryError &) {
    return "The code ran out of memory (its limit is " + std::to_string(memoryMb) + " MB)";
  } catch (const jsi::JSError &e) {
    return e.getMessage().empty() ? std::string(e.what()) : e.getStack().empty() ? e.getMessage() : e.getMessage() + "\n" + e.getStack();
  } catch (const jsi::JSIException &e) {
    const std::string what = e.what();
    if (what.find("timed out") != std::string::npos) {
      return "The code ran past its time limit of " + std::to_string(timeMs / 1000) + " s (time spent on the model does not count)";
    }
    return what;
  } catch (const std::exception &e) {
    return e.what();
  }
}

}  // namespace

extern "C" JNIEXPORT jstring JNICALL
Java_com_pocketpalai_sandbox_SandboxEngine_nativeRun(JNIEnv *env, jclass, jstring source, jint timeMs, jint memoryMb, jobject host) {
  const std::string out = run(env, fromJava(env, source), timeMs, memoryMb, host);
  return toJava(env, out);
}

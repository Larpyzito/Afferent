// afferent-engine: the model and steering engine for Afferent on PC.
// Afferent is made by Larpyzito.
//
// The app starts this program and talks to it one JSON object per line.
//   request:  {"id": 7, "op": "completion", "p": {...}}
//   replies:  {"id": 7, "result": {...}}  or  {"id": 7, "error": "..."}
//   while it works: {"id": 7, "progress": [done, total]}  and  {"id": 7, "token": "text"}
//   {"op": "stop"} at any time interrupts the request that is running.
//
// Replies are produced exactly as the phone's engine produces them (llama.rn's JSI
// completion loop and parameter handling), so an experiment gives the same rows on both.
// The steering operations are the same code the phone runs (Steering.cpp).

#include "Steering.h"
#include "rn-completion.h"
#include "rn-llama.h"

#include <atomic>
#include <condition_variable>
#include <cstdio>
#include <cstdlib>
#ifdef _WIN32
#include <io.h>
#else
#include <unistd.h>
#endif
#include <deque>
#include <iostream>
#include <memory>
#include <mutex>
#include <string>
#include <thread>


using namespace rnllama_steering;

namespace {

std::mutex out_mutex;
// Replies go to a copy of standard output made at start; standard output itself is then
// pointed at standard error, so log lines printed by the engine never mix into replies.
FILE *replies = stdout;

void send(const json &j) {
    const std::string line = j.dump(-1, ' ', false, json::error_handler_t::replace);
    std::lock_guard<std::mutex> lock(out_mutex);
    fwrite(line.data(), 1, line.size(), replies);
    fputc('\n', replies);
    fflush(replies);
}

struct Engine {
    std::unique_ptr<rnllama::llama_rn_context> ctx;
    std::shared_ptr<State> steering;
    std::atomic<bool> busy{false};
} eng;

rnllama::llama_rn_context &need() {
    if (!eng.ctx) throw std::runtime_error("No model is loaded");
    return *eng.ctx;
}

template <typename T> T get(const json &p, const char *k, T fallback) {
    auto it = p.find(k);
    return it == p.end() || it->is_null() ? fallback : it->get<T>();
}

json load(const json &p) {
    if (eng.ctx) {
        removeState(1);
        eng.ctx.reset();
    }
    common_params cp;
    cp.fit_params = false;
    cp.model.path = p.at("model").get<std::string>();
    cp.n_ctx = get(p, "n_ctx", 2048);
    cp.n_batch = get(p, "n_batch", 512);
    cp.n_ubatch = get(p, "n_ubatch", 512);
    cp.n_parallel = 1;
    cp.cpuparams.n_threads = get(p, "n_threads", (int) std::max(1u, std::thread::hardware_concurrency() / 2));
    cp.n_gpu_layers = get(p, "n_gpu_layers", 0);
    // Graphics devices: the one named, or else every dedicated card (not the chip built
    // into the processor, which shares the CPU's memory and slows a split model down).
    if (cp.n_gpu_layers != 0) {
        const std::string want = get<std::string>(p, "device", "");
        for (size_t i = 0; i < lm_ggml_backend_dev_count(); i++) {
            lm_ggml_backend_dev_t d = lm_ggml_backend_dev_get(i);
            const auto type = lm_ggml_backend_dev_type(d);
            if (type == LM_GGML_BACKEND_DEVICE_TYPE_CPU) continue;
            const std::string name = lm_ggml_backend_dev_name(d), desc = lm_ggml_backend_dev_description(d);
            const bool chosen = want.empty() ? type == LM_GGML_BACKEND_DEVICE_TYPE_GPU
                                             : name == want || desc.find(want) != std::string::npos;
            if (chosen) cp.devices.push_back(d);
        }
        if (cp.devices.empty()) {
            throw std::runtime_error(want.empty() ? "No graphics card found; load with n_gpu_layers 0 to use the CPU"
                                                  : "No graphics device matches \"" + want + "\"");
        }
        cp.devices.push_back(nullptr);
    }
    cp.use_mmap = get(p, "use_mmap", true);
    cp.use_mlock = get(p, "use_mlock", false);
    cp.warmup = false;
    // true / false as the phone app sends it, or "auto"; not given: the engine's default.
    if (p.contains("flash_attn") && !p.at("flash_attn").is_null()) {
        const json &fa = p.at("flash_attn");
        cp.flash_attn_type = fa.is_boolean()
            ? (fa.get<bool>() ? LLAMA_FLASH_ATTN_TYPE_ENABLED : LLAMA_FLASH_ATTN_TYPE_DISABLED)
            : fa.get<std::string>() == "on"  ? LLAMA_FLASH_ATTN_TYPE_ENABLED
            : fa.get<std::string>() == "off" ? LLAMA_FLASH_ATTN_TYPE_DISABLED
                                             : LLAMA_FLASH_ATTN_TYPE_AUTO;
    }
    const std::string ck = get<std::string>(p, "cache_type_k", "f16");
    const std::string cv = get<std::string>(p, "cache_type_v", "f16");
    auto cache = [](const std::string &s) {
        if (s == "q8_0") return LM_GGML_TYPE_Q8_0;
        if (s == "q4_0") return LM_GGML_TYPE_Q4_0;
        if (s == "f32") return LM_GGML_TYPE_F32;
        return LM_GGML_TYPE_F16;
    };
    cp.cache_type_k = cache(ck);
    cp.cache_type_v = cache(cv);
    if (cp.cache_type_v != LM_GGML_TYPE_F16 && cp.flash_attn_type != LLAMA_FLASH_ATTN_TYPE_ENABLED) {
        throw std::runtime_error("A compressed V cache needs flash attention on");
    }
    // The steering engine watches every layer's output; it must be installed before the
    // context exists.
    eng.steering = createState(1);
    // AFFERENT_NO_STEERING=1 loads without it: tests compare against such a reference.
    if (!getenv("AFFERENT_NO_STEERING")) {
        cp.cb_eval = State::evalCallback;
        cp.cb_eval_user_data = eng.steering.get();
    }

    auto c = std::make_unique<rnllama::llama_rn_context>();
    if (!c->loadModel(cp)) {
        removeState(1);
        throw std::runtime_error("The model could not be loaded");
    }
    eng.ctx = std::move(c);
    const llama_model *m = eng.ctx->model;
    char desc[256] = {0};
    llama_model_desc(m, desc, sizeof(desc));
    return {
        {"description", desc},
        {"n_layer", llama_model_n_layer(m)},
        {"n_embd", llama_model_n_embd(m)},
        {"n_ctx", llama_n_ctx(eng.ctx->ctx)},
        {"n_params", (double) llama_model_n_params(m)},
        {"size", (double) llama_model_size(m)},
        {"has_chat_template", eng.ctx->validateModelChatTemplate(true, nullptr)},
    };
}

json format(const json &p) {
    auto &c = need();
    auto r = c.getFormattedChatWithJinja(
        p.at("messages").dump(), get<std::string>(p, "chat_template", ""), "", "", false, "",
        get(p, "enable_thinking", false), get<std::string>(p, "reasoning_format", "none"),
        get(p, "add_generation_prompt", true));
    json stops = json::array();
    for (auto &s : r.additional_stops) stops.push_back(s);
    return {
        {"prompt", r.prompt},
        {"chat_format", (int) r.format},
        {"generation_prompt", r.generation_prompt},
        {"grammar", r.grammar},
        {"additional_stops", stops},
    };
}

// As llama.rn's parseCompletionParams: anything not given keeps its last value.
void completionParams(rnllama::llama_rn_context &c, const json &p) {
    c.params.prompt = get<std::string>(p, "prompt", "");
    auto &s = c.params.sampling;
    s.seed = get(p, "seed", -1);
    c.params.n_predict = get(p, "n_predict", c.params.n_predict);
    s.ignore_eos = get(p, "ignore_eos", s.ignore_eos);
    s.temp = get(p, "temperature", s.temp);
    s.n_probs = get(p, "n_probs", s.n_probs);
    s.penalty_last_n = get(p, "penalty_last_n", s.penalty_last_n);
    s.penalty_repeat = get(p, "penalty_repeat", s.penalty_repeat);
    s.penalty_freq = get(p, "penalty_freq", s.penalty_freq);
    s.penalty_present = get(p, "penalty_present", s.penalty_present);
    s.mirostat = get(p, "mirostat", s.mirostat);
    s.mirostat_tau = get(p, "mirostat_tau", s.mirostat_tau);
    s.mirostat_eta = get(p, "mirostat_eta", s.mirostat_eta);
    s.top_k = get(p, "top_k", s.top_k);
    s.top_p = get(p, "top_p", s.top_p);
    s.min_p = get(p, "min_p", s.min_p);
    s.xtc_threshold = get(p, "xtc_threshold", s.xtc_threshold);
    s.xtc_probability = get(p, "xtc_probability", s.xtc_probability);
    s.typ_p = get(p, "typical_p", s.typ_p);
    s.dry_multiplier = get(p, "dry_multiplier", s.dry_multiplier);
    s.dry_base = get(p, "dry_base", s.dry_base);
    s.dry_allowed_length = get(p, "dry_allowed_length", s.dry_allowed_length);
    s.dry_penalty_last_n = get(p, "dry_penalty_last_n", s.dry_penalty_last_n);
    s.top_n_sigma = get(p, "top_n_sigma", s.top_n_sigma);
    s.grammar = {};
    s.generation_prompt.clear();
    s.grammar_triggers.clear();
    s.preserved_tokens.clear();
    s.reasoning_budget_tokens = -1;
    s.reasoning_budget_activate_immediately = false;
    s.reasoning_budget_start.clear();
    s.reasoning_budget_end.clear();
    s.reasoning_budget_forced.clear();
    const std::string grammar = get<std::string>(p, "grammar", "");
    if (!grammar.empty()) s.grammar = {COMMON_GRAMMAR_TYPE_USER, grammar};
    s.generation_prompt = get<std::string>(p, "generation_prompt", "");
    s.grammar_lazy = false;
    s.logit_bias.clear();
    if (s.ignore_eos) s.logit_bias[llama_vocab_eos(llama_model_get_vocab(c.model))].bias = -INFINITY;
    c.params.antiprompt.clear();
    if (p.contains("stop")) {
        for (auto &w : p.at("stop")) c.params.antiprompt.push_back(w.get<std::string>());
    }
}

json completion(int id, json p) {
    auto &c = need();
    // Messages are put in the model's chat format first, as llama.rn's completion() does.
    if (p.contains("messages")) {
        json f = format({{"messages", p.at("messages")},
                         {"enable_thinking", get(p, "enable_thinking", false)},
                         {"reasoning_format", get<std::string>(p, "reasoning_format", "none")},
                         {"add_generation_prompt", get(p, "add_generation_prompt", true)}});
        p["prompt"] = f["prompt"];
        p["chat_format"] = f["chat_format"];
        if (!f["grammar"].get<std::string>().empty()) p["grammar"] = f["grammar"];
        p["generation_prompt"] = f["generation_prompt"];
        if (!p.contains("stop")) p["stop"] = json::array();
        for (auto &s : f["additional_stops"]) p["stop"].push_back(s);
    }
    auto *k = c.completion;
    k->rewind();
    completionParams(c, p);
    const bool stream = get(p, "emit_partial_completion", false);
    if (!k->initSampling()) throw std::runtime_error("Failed to initialize sampling");
    k->prefill_text = "";
    k->beginCompletion(get(p, "chat_format", 0),
                       common_reasoning_format_from_name(get<std::string>(p, "reasoning_format", "none")),
                       get<std::string>(p, "generation_prompt", ""), "");

    std::unique_ptr<GenerationScope> steering;
    try {
        steering = std::make_unique<GenerationScope>(getState(1), &c);
        k->loadPrompt({});
        steering->promptLoaded((int) k->n_past, (int) k->embd.size());
    } catch (...) {
        k->endCompletion();
        throw;
    }
    if (k->context_full) {
        k->endCompletion();
        throw std::runtime_error("Context is full");
    }

    // The same loop as the phone, including its guard against waiting forever on a
    // character that never finishes.
    size_t sent = 0;
    const int32_t n_predict = c.params.n_predict;
    int32_t steps = 0, empty = 0;
    while (k->has_next_token && !k->is_interrupted) {
        const auto tok = k->doCompletion();
        ++steps;
        empty = tok.tok == -1 ? empty + 1 : 0;
        if (empty > 64 || (tok.tok == -1 && k->context_full)) break;
        if (n_predict >= 0 && steps > n_predict + 8) break;
        try {
            steering->promptDone();
        } catch (...) {
            k->endCompletion();
            throw;
        }
        if (tok.tok == -1 || k->incomplete) continue;
        const std::string piece = common_token_to_piece(c.ctx, tok.tok);
        size_t pos = std::min(sent, k->generated_text.size());
        const std::string test = k->generated_text.substr(pos);
        bool full = false;
        size_t stop = k->findStoppingStrings(test, piece.size(), rnllama::STOP_FULL);
        if (stop != std::string::npos) {
            full = true;
            k->generated_text.erase(k->generated_text.begin() + pos + stop, k->generated_text.end());
            pos = std::min(sent, k->generated_text.size());
        } else {
            stop = k->findStoppingStrings(test, piece.size(), rnllama::STOP_PARTIAL);
        }
        if (stop == std::string::npos || (!k->has_next_token && !full && stop > 0)) {
            const std::string out = k->generated_text.substr(pos);
            sent += out.size();
            if (stream && !out.empty()) send({{"id", id}, {"token", out}});
        }
    }
    k->endCompletion();
    return {
        {"text", k->generated_text},
        {"tokens_predicted", (double) k->num_tokens_predicted},
        {"tokens_evaluated", (double) k->num_prompt_tokens},
        {"truncated", k->truncated},
        {"context_full", k->context_full},
        {"interrupted", k->is_interrupted},
        {"stopped_eos", k->stopped_eos},
        {"stopped_word", k->stopped_word},
        {"stopped_limit", k->stopped_limit},
        {"stopping_word", k->stopping_word},
    };
}

json lora(const json &p) {
    auto &c = need();
    std::vector<common_adapter_lora_info> list;
    for (auto &x : p.value("list", json::array())) {
        common_adapter_lora_info a;
        a.path = x.at("path").get<std::string>();
        a.scale = x.value("scaled", x.value("scale", 1.0f));
        list.push_back(a);
    }
    if (list.empty()) c.removeLoraAdapters();
    else c.applyLoraAdapters(list);
    c.clearCache(false);
    return {{"ok", true}};
}

json handle(int id, const std::string &op, const json &p) {
    if (op == "load") return load(p);
    if (op == "unload") {
        if (eng.ctx) {
            removeState(1);
            eng.ctx.reset();
        }
        return {{"ok", true}};
    }
    if (op == "format") return format(p);
    if (op == "completion") return completion(id, p);
    if (op == "clear") {
        need().clearCache(false);
        return {{"ok", true}};
    }
    if (op == "lora") return lora(p);
    if (op == "devices") {
        json list = json::array();
        for (size_t i = 0; i < lm_ggml_backend_dev_count(); i++) {
            lm_ggml_backend_dev_t d = lm_ggml_backend_dev_get(i);
            size_t free = 0, total = 0;
            lm_ggml_backend_dev_memory(d, &free, &total);
            const auto type = lm_ggml_backend_dev_type(d);
            list.push_back({{"name", lm_ggml_backend_dev_name(d)},
                            {"description", lm_ggml_backend_dev_description(d)},
                            {"type", type == LM_GGML_BACKEND_DEVICE_TYPE_CPU ? "cpu" : type == LM_GGML_BACKEND_DEVICE_TYPE_GPU ? "gpu" : type == LM_GGML_BACKEND_DEVICE_TYPE_IGPU ? "integrated" : "other"},
                            {"memory_free", (double) free},
                            {"memory_total", (double) total}});
        }
        return {{"devices", list}};
    }
    if (op == "ping") return {{"ok", true}, {"loaded", (bool) eng.ctx}};
    // Everything else is a steering operation, run by the same code as on the phone.
    auto &c = need();
    const std::string out = getState(1)->run(&c, op, p.dump(), [id](int done, int total) {
        send({{"id", id}, {"progress", {done, total}}});
    });
    return json::parse(out);
}

std::mutex queue_mutex;
std::condition_variable queue_cv;
std::deque<json> queue;
bool closing = false;

void worker() {
    for (;;) {
        json req;
        {
            std::unique_lock<std::mutex> lock(queue_mutex);
            queue_cv.wait(lock, [] { return closing || !queue.empty(); });
            if (queue.empty()) return;
            req = std::move(queue.front());
            queue.pop_front();
        }
        const int id = req.value("id", 0);
        eng.busy = true;
        try {
            json result = handle(id, req.at("op").get<std::string>(), req.value("p", json::object()));
            send({{"id", id}, {"result", result}});
        } catch (const std::exception &e) {
            send({{"id", id}, {"error", e.what()}});
        }
        eng.busy = false;
    }
}

}  // namespace

int main() {
#ifdef _WIN32
    replies = _fdopen(_dup(_fileno(stdout)), "wb");
    _dup2(_fileno(stderr), _fileno(stdout));
#else
    replies = fdopen(dup(fileno(stdout)), "w");
    dup2(fileno(stderr), fileno(stdout));
#endif
    llama_backend_init();
    llama_log_set([](lm_ggml_log_level level, const char *text, void *) {
        if (level >= LM_GGML_LOG_LEVEL_WARN) fputs(text, stderr);
    }, nullptr);
    std::thread work(worker);
    send({{"ready", true}, {"engine", "afferent-engine 1"}, {"by", "Larpyzito"}});
    std::string line;
    while (std::getline(std::cin, line)) {
        if (line.empty()) continue;
        json req;
        try {
            req = json::parse(line);
        } catch (const std::exception &e) {
            send({{"error", std::string("Not JSON: ") + e.what()}});
            continue;
        }
        if (req.value("op", "") == "stop") {
            // Interrupts whatever runs now: a reply, or a measurement.
            if (eng.ctx && eng.ctx->completion) eng.ctx->completion->is_interrupted = true;
            if (auto s = getState(1)) s->cancel();
            continue;
        }
        {
            std::lock_guard<std::mutex> lock(queue_mutex);
            queue.push_back(std::move(req));
        }
        queue_cv.notify_one();
    }
    {
        std::lock_guard<std::mutex> lock(queue_mutex);
        closing = true;
    }
    queue_cv.notify_one();
    work.join();
    if (eng.ctx) {
        removeState(1);
        eng.ctx.reset();
    }
    llama_backend_free();
    return 0;
}

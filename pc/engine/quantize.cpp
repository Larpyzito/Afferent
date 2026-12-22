// afferent-quantize: makes a smaller copy of a model, e.g. BF16 -> Q4_K_M, with the same
// llama.cpp code the engine runs. Usage: afferent-quantize <in.gguf> <out.gguf> [type]
// Types: Q4_K_M (default), Q5_K_M, Q6_K, Q8_0.
#include "llama.h"
#include <cstdio>
#include <cstring>
#include <string>
#include <thread>

int main(int argc, char **argv) {
    if (argc < 3) {
        fprintf(stderr, "usage: afferent-quantize <in.gguf> <out.gguf> [Q4_K_M|Q5_K_M|Q6_K|Q8_0]\n");
        return 2;
    }
    const std::string type = argc > 3 ? argv[3] : "Q4_K_M";
    llama_model_quantize_params qp = llama_model_quantize_default_params();
    qp.nthread = (int) std::thread::hardware_concurrency();
    if (type == "Q4_K_M") qp.ftype = LLAMA_FTYPE_MOSTLY_Q4_K_M;
    else if (type == "Q5_K_M") qp.ftype = LLAMA_FTYPE_MOSTLY_Q5_K_M;
    else if (type == "Q6_K") qp.ftype = LLAMA_FTYPE_MOSTLY_Q6_K;
    else if (type == "Q8_0") qp.ftype = LLAMA_FTYPE_MOSTLY_Q8_0;
    else {
        fprintf(stderr, "unknown type %s\n", type.c_str());
        return 2;
    }
    llama_backend_init();
    const uint32_t r = llama_model_quantize(argv[1], argv[2], &qp);
    llama_backend_free();
    printf(r == 0 ? "done\n" : "failed\n");
    return r == 0 ? 0 : 1;
}

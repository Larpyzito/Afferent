# afferent-engine: the PC build of Afferent's model and steering engine.
# It compiles the same engine sources the phone app uses (llama.rn, with Afferent's
# steering patch applied), so both give the same results.
cmake_minimum_required(VERSION 3.20)
project(afferent_engine C CXX)
set(CMAKE_CXX_STANDARD 17)

# The patched llama.rn sources, as installed by `yarn install` at the repository's root.
set(LLAMA_RN_CPP "${CMAKE_SOURCE_DIR}/../../node_modules/llama.rn/cpp" CACHE PATH "llama.rn cpp folder")
set(R ${LLAMA_RN_CPP})

file(GLOB M ${R}/models/*.cpp)
file(GLOB CP ${R}/ggml-cpu/*.c ${R}/ggml-cpu/*.cpp ${R}/ggml-cpu/amx/*.cpp ${R}/ggml-cpu/arch/x86/quants.c ${R}/ggml-cpu/arch/x86/repack.cpp)
file(GLOB L ${R}/llama*.cpp)
file(GLOB CO ${R}/common/*.cpp ${R}/common/jinja/*.cpp)
file(GLOB MT ${R}/tools/mtmd/*.cpp ${R}/tools/mtmd/models/*.cpp)
add_library(eng STATIC ${M} ${CP} ${L} ${CO} ${MT}
  ${R}/ggml.c ${R}/ggml-alloc.c ${R}/ggml-backend.cpp ${R}/ggml-backend-dl.cpp ${R}/ggml-backend-meta.cpp
  ${R}/ggml-backend-reg.cpp ${R}/ggml-opt.cpp ${R}/ggml-threading.cpp ${R}/ggml-quants.c ${R}/gguf.cpp
  ${R}/unicode-data.cpp ${R}/unicode.cpp ${R}/anyascii.c ${R}/rn-llama.cpp ${R}/rn-completion.cpp ${R}/rn-tts.cpp
  ${R}/rn-slot.cpp ${R}/rn-slot-manager.cpp ${R}/jsi/Steering.cpp)
target_include_directories(eng PUBLIC ${R} ${R}/common ${R}/common/jinja ${R}/ggml-cpu ${R}/tools/mtmd ${R}/jsi)
target_compile_definitions(eng PUBLIC LM_GGML_USE_CPU LM_GGML_USE_CPU_REPACK _CRT_SECURE_NO_WARNINGS NOMINMAX _USE_MATH_DEFINES)
if(MSVC)
  target_compile_options(eng PUBLIC /utf-8 /bigobj /arch:AVX2 $<$<COMPILE_LANGUAGE:CXX>:/EHsc> /w)
endif()

# Graphics card build: llama.cpp's Vulkan backend at the same version as the engine,
# renamed the way llama.rn renames the rest (vulkan/). Needs the Vulkan SDK.
option(AFFERENT_VULKAN "Build the Vulkan (graphics card) backend" OFF)
if(AFFERENT_VULKAN)
  function(ggml_add_backend_library name)
    add_library(${name} STATIC ${ARGN})
    target_include_directories(${name} PRIVATE ${R} ${R}/ggml-cpu)
    target_compile_definitions(${name} PRIVATE _CRT_SECURE_NO_WARNINGS NOMINMAX _USE_MATH_DEFINES)
    if(MSVC)
      target_compile_options(${name} PRIVATE /utf-8 /bigobj $<$<COMPILE_LANGUAGE:CXX>:/EHsc> /w)
    endif()
  endfunction()
  add_subdirectory(vulkan)
  target_compile_definitions(eng PUBLIC LM_GGML_USE_VULKAN)
  target_include_directories(eng PUBLIC ${CMAKE_SOURCE_DIR}/vulkan)
  target_link_libraries(eng PUBLIC ggml-vulkan)
endif()

add_executable(afferent-engine host.cpp)
target_link_libraries(afferent-engine eng ws2_32 advapi32)

# Makes smaller copies of models (e.g. BF16 to Q4_K_M) with the engine's own code.
add_executable(afferent-quantize quantize.cpp extra/llama-quant.cpp)
target_link_libraries(afferent-quantize eng ws2_32 advapi32)

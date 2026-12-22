@rem Builds afferent-engine.exe with the Vulkan (graphics card) backend, into build-vulkan\.
@call "C:\Program Files\Microsoft Visual Studio\18\Community\VC\Auxiliary\Build\vcvars64.bat" >nul 2>nul
@set PATH=%LOCALAPPDATA%\Android\Sdk\cmake\3.22.1\bin;%PATH%
@if "%VULKAN_SDK%"=="" set VULKAN_SDK=C:\VulkanSDK\1.4.370.0
@set PATH=%VULKAN_SDK%\Bin;%PATH%
"C:\Program Files\CMake\bin\cmake.exe" -G Ninja -DCMAKE_C_COMPILER=cl -DCMAKE_CXX_COMPILER=cl -DCMAKE_BUILD_TYPE=Release -DAFFERENT_VULKAN=ON -S . -B build-vulkan >cfg-vulkan.log 2>&1 || (type cfg-vulkan.log & exit /b 1)
ninja -C build-vulkan -j 8 > build-vulkan.log 2>&1
echo exit %errorlevel%

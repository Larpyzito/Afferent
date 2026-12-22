@rem Builds afferent-engine.exe with Visual Studio's compiler (x64) and Ninja.
@call "C:\Program Files\Microsoft Visual Studio\18\Community\VC\Auxiliary\Build\vcvars64.bat" >nul 2>nul
@set PATH=%LOCALAPPDATA%\Android\Sdk\cmake\3.22.1\bin;%PATH%
cmake -G Ninja -DCMAKE_C_COMPILER=cl -DCMAKE_CXX_COMPILER=cl -DCMAKE_BUILD_TYPE=Release -S . -B build >cfg.log 2>&1 || (type cfg.log & exit /b 1)
ninja -C build -j 6 > build.log 2>&1
echo exit %errorlevel%

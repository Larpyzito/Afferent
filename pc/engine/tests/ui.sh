# Phone screen helpers over adb: ui (list texts with tap points), tap X Y
ADB=/c/Users/Tyler/AppData/Local/Android/Sdk/platform-tools/adb.exe
S=UWDQ65ZT95CEHII7
export MSYS_NO_PATHCONV=1
ui() { $ADB -s $S shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1; $ADB -s $S shell cat /sdcard/ui.xml | node -e '
let x="";process.stdin.on("data",d=>x+=d).on("end",()=>{const re=/<node [^>]*?(?:text="([^"]*)")[^>]*?(?:content-desc="([^"]*)")[^>]*?bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/g;let m;while(m=re.exec(x)){const t=(m[1]||m[2]||"").trim();if(!t)continue;console.log(`${Math.round((+m[3]+ +m[5])/2)},${Math.round((+m[4]+ +m[6])/2)}  ${t.slice(0,80)}`)}})'; }
tap() { $ADB -s $S shell input tap $1 $2; }

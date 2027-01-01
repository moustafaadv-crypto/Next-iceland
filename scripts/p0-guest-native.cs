// Disposable GitHub guest fixture/controller only. Never linked into Bloom.
using System;
using System.Text;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Threading;
using System.Diagnostics;
public static class P0Guest {
 [DllImport("user32.dll")] static extern IntPtr GetProcessWindowStation();
 [DllImport("user32.dll")] static extern IntPtr GetThreadDesktop(uint tid);
 [DllImport("user32.dll",CharSet=CharSet.Unicode,SetLastError=true)] static extern bool GetUserObjectInformationW(IntPtr h,int index,StringBuilder name,uint bytes,out uint needed);
 static string ObjectName(IntPtr h){uint n;var b=new StringBuilder(256);if(!GetUserObjectInformationW(h,2,b,512,out n))throw new Exception("stage=desktop-name win32="+Marshal.GetLastWin32Error());return b.ToString();}
 public static bool FixtureMatches(long hwnd,uint pid,uint tid,string cls){uint p;uint t=GetWindowThreadProcessId(new IntPtr(hwnd),out p);var b=new StringBuilder(128);GetClassNameW(new IntPtr(hwnd),b,128);return p==pid && t==tid && b.ToString()==cls;}
 [DllImport("kernel32.dll")] static extern IntPtr GetModuleHandleW(string name);
 [DllImport("kernel32.dll")] public static extern IntPtr OpenThread(uint access,bool inherit,uint tid);
 [DllImport("kernel32.dll")] public static extern uint GetProcessIdOfThread(IntPtr thread);
 [DllImport("kernel32.dll")] static extern uint SuspendThread(IntPtr thread);
 [DllImport("kernel32.dll")] static extern uint ResumeThread(IntPtr thread);
 [DllImport("kernel32.dll")] public static extern bool CloseHandle(IntPtr handle);
 [DllImport("kernel32.dll")] static extern IntPtr OpenProcess(uint access,bool inherit,int pid);
 [DllImport("kernel32.dll")] static extern bool TerminateProcess(IntPtr process,uint code);
 [DllImport("kernel32.dll")] static extern bool GetProcessTimes(IntPtr p,out long created,out long exited,out long kernel,out long user);
 [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hwnd);
 [DllImport("user32.dll",CharSet=CharSet.Unicode)] public static extern IntPtr FindWindowW(string cls,string title);
 [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hwnd,out uint pid);
 [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hwnd);
 [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr hwnd,int command);
 [DllImport("user32.dll")] public static extern bool IsHungAppWindow(IntPtr hwnd);
 [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern int GetClassNameW(IntPtr hwnd,StringBuilder cls,int size);
 [DllImport("user32.dll",SetLastError=true)] public static extern IntPtr SendMessageTimeoutW(IntPtr h,uint m,IntPtr w,IntPtr l,uint flags,uint timeout,out UIntPtr result);
 [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc proc,IntPtr data);
 delegate bool EnumProc(IntPtr hwnd,IntPtr data);
 [StructLayout(LayoutKind.Sequential)] public struct Rect {public int left,top,right,bottom;}
 [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr hwnd,out Rect rect);
 [StructLayout(LayoutKind.Sequential)] struct Appbar {public uint size;public IntPtr hwnd;public uint callback,edge;public Rect rect;public IntPtr param;}
 [DllImport("shell32.dll")] static extern UIntPtr SHAppBarMessage(uint message,ref Appbar data);
 public sealed class Shell {public Rect rect; public bool visible;public ulong flags;}
 public static Shell ShellState() {
   var hwnd=FindWindowW("Shell_TrayWnd",null); if(hwnd==IntPtr.Zero) throw new Exception("Taskbar unavailable");
   Rect rect;if(!GetWindowRect(hwnd,out rect))throw new Exception("Taskbar rectangle unavailable");
   var data=new Appbar();data.size=(uint)Marshal.SizeOf<Appbar>();data.hwnd=hwnd;
   return new Shell {rect=rect,visible=IsWindowVisible(hwnd),flags=SHAppBarMessage(4,ref data).ToUInt64()};
 }
 public sealed class Window { public long hwnd;public uint tid;public bool visible,hung;public string cls;}
 public static Window[] OwnedWindows(uint owner) {
   var list=new List<Window>();
   EnumWindows((h,d)=>{uint pid;uint tid=GetWindowThreadProcessId(h,out pid);
     if(pid==owner && list.Count<16){var c=new StringBuilder(128);GetClassNameW(h,c,128);
       if(c.ToString().IndexOf("Tauri",StringComparison.OrdinalIgnoreCase)>=0)
         list.Add(new Window{hwnd=h.ToInt64(),tid=tid,visible=IsWindowVisible(h),hung=IsHungAppWindow(h),cls=c.ToString()});}
     return true;},IntPtr.Zero); return list.ToArray();
 }
 public static bool Ping(long hwnd,uint owner) {
   uint pid;GetWindowThreadProcessId(new IntPtr(hwnd),out pid);if(pid!=owner)return false;
   UIntPtr result;return SendMessageTimeoutW(new IntPtr(hwnd),0,IntPtr.Zero,IntPtr.Zero,3,200,out result)!=IntPtr.Zero;
 }
 // Dock host by its fixed product title, owned by the exact process.
 public static Window DockWindow(uint owner) {
   foreach(var w in OwnedWindows(owner)){var t=new StringBuilder(64);GetWindowTextW(new IntPtr(w.hwnd),t,64);
     if(w.visible&&t.ToString()=="Bloom Next Dock")return w;}
   return null;
 }
 [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern int GetWindowTextW(IntPtr h,StringBuilder text,int max);
 [DllImport("user32.dll",EntryPoint="GetWindowLongPtrW")] static extern IntPtr GetWindowLongPtrW(IntPtr h,int index);
 [DllImport("user32.dll")] static extern int GetSystemMetrics(int index);
 [StructLayout(LayoutKind.Explicit,Size=40)] struct MouseInput {
   [FieldOffset(0)]public uint type;[FieldOffset(8)]public int dx;[FieldOffset(12)]public int dy;[FieldOffset(20)]public uint flags;
 }
 [DllImport("user32.dll",SetLastError=true,EntryPoint="SendInput")] static extern uint SendMouse(uint count,MouseInput[] inputs,int size);
 // Real injected moves (not SetCursorPos) so the product's low-level hook sees them.
 public static bool MoveTo(int x,int y) {
   int w=GetSystemMetrics(0),h=GetSystemMetrics(1);if(w<2||h<2)return false;
   var move=new[]{new MouseInput{type=0,dx=(int)Math.Ceiling(x*65535.0/(w-1)),dy=(int)Math.Ceiling(y*65535.0/(h-1)),flags=0x8001}};
   return SendMouse(1,move,40)==1;
 }
 public sealed class Workload {public long elapsedMs,moves,interactiveSamples,interactiveFlips,recoveredStalls,maxStallMs,blockedAtMs=-1;public bool blocked,ownerExited;}
 // Exit is read from the process signal: Identity still answers for an exited
 // process while the harness holds its handle, which would report a crash as a hang.
 // One bounded workload. hover=false keeps the pointer still at mid-screen (control).
 // blocked=true only when the Dock UI thread fails WM_NULL continuously for confirmMs.
 public static Workload Observe(long hwnd,uint owner,long created,bool hover,int ms,int confirmMs) {
   if(ms<1000||ms>300000||confirmMs<5000||confirmMs>15000)throw new Exception("Workload bounds refused");
   uint pid;GetWindowThreadProcessId(new IntPtr(hwnd),out pid);
   if(pid!=owner||Identity((int)owner)!=created)throw new Exception("Workload identity refused");
   Rect r;if(!GetWindowRect(new IntPtr(hwnd),out r)||r.right-r.left<200||r.bottom-r.top<60)throw new Exception("Dock rectangle refused");
   int[] rows={14,26,38,50,64};
   int centre=(r.left+r.right)/2,span=Math.Min(360,(r.right-r.left)/2-20),step=0,direction=1,x=centre-span;
   var result=new Workload();var clock=Stopwatch.StartNew();long nextPing=0;bool last=false;
   if(!MoveTo(GetSystemMetrics(0)/2,GetSystemMetrics(1)/2))throw new Exception("Pointer input refused");
   while(clock.ElapsedMilliseconds<ms) {
     if(WaitEnded((int)owner,created,0)){result.ownerExited=true;break;}
     if(hover){
       x+=direction*9;if(x>centre+span||x<centre-span){direction=-direction;step++;}
       if(!MoveTo(x,r.bottom-rows[step%rows.Length]))throw new Exception("Pointer input refused");
       result.moves++;
       // The product clears WS_EX_TRANSPARENT only while it matches the pointer to DOCK_RECT.
       bool interactive=(GetWindowLongPtrW(new IntPtr(hwnd),-20).ToInt64()&0x20)==0;
       if(interactive)result.interactiveSamples++;if(interactive!=last){result.interactiveFlips++;last=interactive;}
     }
     if(clock.ElapsedMilliseconds>=nextPing){
       if(!Ping(hwnd,owner)){
         long start=clock.ElapsedMilliseconds;bool back=false;
         while(clock.ElapsedMilliseconds-start<confirmMs){if(Ping(hwnd,owner)){back=true;break;}Thread.Sleep(100);}
         if(!back){result.ownerExited=WaitEnded((int)owner,created,0);result.blocked=!result.ownerExited;result.blockedAtMs=start;break;}
         result.recoveredStalls++;result.maxStallMs=Math.Max(result.maxStallMs,clock.ElapsedMilliseconds-start);
       }
       nextPing=clock.ElapsedMilliseconds+250;
     }
     Thread.Sleep(8);
   }
   result.elapsedMs=clock.ElapsedMilliseconds;return result;
 }
 public sealed class PeekRun {
   public long elapsedMs,rounds,shown,peekPings,peekPingMisses,maxShowMs,maxHideMs,recoveredStalls,maxStallMs,blockedAtMs=-1;
   public int firstX=-1;public bool blocked,ownerExited,stuck;
 }
 static IntPtr PeekWindow(uint owner){var h=FindWindowW("BloomNextWindowPeek",null);if(h==IntPtr.Zero)return h;uint pid;GetWindowThreadProcessId(h,out pid);return pid==owner&&IsWindowVisible(h)?h:IntPtr.Zero;}
 // Rest on a Dock icon, move up to its card, rest there until the window is shown
 // in full, then leave and require it gone. Positions are found by trying along the
 // Dock; the ones that worked are used again. The pointer never stops trembling.
 public static PeekRun Peek(long hwnd,uint owner,long created,int ms,int confirmMs) {
   if(ms<1000||ms>300000||confirmMs<5000||confirmMs>15000)throw new Exception("Peek bounds refused");
   if(Identity((int)owner)!=created)throw new Exception("Peek identity refused");
   Rect r;if(!GetWindowRect(new IntPtr(hwnd),out r)||r.right-r.left<200)throw new Exception("Dock rectangle refused");
   int centre=(r.left+r.right)/2,span=Math.Min(360,(r.right-r.left)/2-20),scan=centre-span,x=scan,tick=0;
   var good=new List<int>();var result=new PeekRun();var clock=Stopwatch.StartNew();
   long nextPing=0,began=0;int state=0;bool seen=false;
   while(clock.ElapsedMilliseconds<ms) {
     if(WaitEnded((int)owner,created,0)){result.ownerExited=true;break;}
     long now=clock.ElapsedMilliseconds,at=now-began;int shake=(tick++/4)%2*2;
     int y=state==0?r.bottom-26:state==1?r.bottom-26-(int)Math.Min(104,at):GetSystemMetrics(1)/2-60;
     if(!PointerInput(x+shake,y))throw new Exception("Pointer input refused");
     if(state==0&&at>=400){state=1;began=now;seen=false;}
     else if(state==1) {
       var peek=PeekWindow(owner);
       if(peek!=IntPtr.Zero) {
         if(!seen){seen=true;result.shown++;result.maxShowMs=Math.Max(result.maxShowMs,at);if(!good.Contains(x)){good.Add(x);if(result.firstX<0)result.firstX=x-centre;}}
         if(tick%16==0){result.peekPings++;if(!Ping(peek.ToInt64(),owner))result.peekPingMisses++;}
       }
       if(at>=(seen?1300:900)){state=2;began=now;}
     } else if(state==2) {
       bool gone=PeekWindow(owner)==IntPtr.Zero;
       if(!gone&&at>3000){result.stuck=true;break;}
       if(gone&&seen){result.maxHideMs=Math.Max(result.maxHideMs,at);seen=false;}
       if(gone&&at>=450) {
         result.rounds++;
         if(good.Count>0&&result.rounds%4!=0)x=good[(int)(result.rounds%good.Count)];
         else {scan+=24;if(scan>centre+span)scan=centre-span;x=scan;}
         state=0;began=now;
       }
     }
     if(clock.ElapsedMilliseconds>=nextPing) {
       if(!Ping(hwnd,owner)) {
         long start=clock.ElapsedMilliseconds;bool back=false;
         while(clock.ElapsedMilliseconds-start<confirmMs){if(Ping(hwnd,owner)){back=true;break;}Thread.Sleep(100);}
         if(!back){result.ownerExited=WaitEnded((int)owner,created,0);result.blocked=!result.ownerExited;result.blockedAtMs=start;break;}
         long stall=clock.ElapsedMilliseconds-start;result.recoveredStalls++;result.maxStallMs=Math.Max(result.maxStallMs,stall);began+=stall;
       }
       nextPing=clock.ElapsedMilliseconds+250;
     }
     Thread.Sleep(8);
   }
   result.elapsedMs=clock.ElapsedMilliseconds;return result;
 }
 public static Window NamedWindow(uint owner,string title) {
   foreach(var w in OwnedWindows(owner)){var t=new StringBuilder(64);GetWindowTextW(new IntPtr(w.hwnd),t,64);if(w.visible&&t.ToString()==title)return w;}
   return null;
 }
 [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
 [DllImport("user32.dll",SetLastError=true)] static extern bool OpenClipboard(IntPtr owner);
 [DllImport("user32.dll")] static extern bool EmptyClipboard();
 [DllImport("user32.dll")] static extern bool CloseClipboard();
 [DllImport("user32.dll")] static extern IntPtr SetClipboardData(uint format,IntPtr memory);
 [DllImport("user32.dll")] static extern uint GetClipboardSequenceNumber();
 [DllImport("kernel32.dll")] static extern IntPtr GlobalAlloc(uint flags,UIntPtr bytes);
 [DllImport("kernel32.dll")] static extern IntPtr GlobalLock(IntPtr memory);
 [DllImport("kernel32.dll")] static extern bool GlobalUnlock(IntPtr memory);
 [DllImport("kernel32.dll")] static extern IntPtr GlobalFree(IntPtr memory);
 static bool Press(ushort[] keys) {
   int n=keys.Length;var down=new Input[n];var up=new Input[n];
   for(int i=0;i<n;i++){down[i]=new Input{type=1,vk=keys[i]};up[i]=new Input{type=1,vk=keys[n-1-i],flags=2};}
   try {if(SendInput((uint)n,down,40)!=n)return false;Thread.Sleep(40);return true;}
   finally {if(SendInput((uint)n,up,40)!=n)throw new Exception("Injected key release failed");}
 }
 public static uint ForegroundOwner(){uint pid;GetWindowThreadProcessId(GetForegroundWindow(),out pid);return pid;}
 static IntPtr clipOwner;
 static bool WriteClipboard(string text) {
   if(clipOwner==IntPtr.Zero)clipOwner=CreateWindowExW(0,"STATIC","P0 clipboard owner",0,0,0,0,0,new IntPtr(-3),IntPtr.Zero,IntPtr.Zero,IntPtr.Zero);
   uint before=GetClipboardSequenceNumber();if(!OpenClipboard(clipOwner))return false;
   try {if(!EmptyClipboard())return false;var chars=(text+"\0").ToCharArray();var memory=GlobalAlloc(2,new UIntPtr((uint)chars.Length*2));if(memory==IntPtr.Zero)return false;
     var target=GlobalLock(memory);if(target==IntPtr.Zero){GlobalFree(memory);return false;}Marshal.Copy(chars,0,target,chars.Length);GlobalUnlock(memory);
     if(SetClipboardData(13,memory)==IntPtr.Zero){GlobalFree(memory);return false;}
   } finally {CloseClipboard();}
   return GetClipboardSequenceNumber()!=before;
 }
 // Replaceable only so the loop can be checked against dummy windows without real input.
 public static Func<int,int,bool> PointerInput=MoveTo;
 public static Func<ushort[],bool> KeyInput=Press;
 public static Func<uint> ForegroundInput=ForegroundOwner;
 public static Func<string,bool> ClipboardInput=WriteClipboard;
 public sealed class MixedRun {
   public long elapsedMs,moves,dockInteractive,notchInteractive,clipboardWrites,clipboardWriteMisses,recoveredStalls,maxStallMs,blockedAtMs=-1;
   public long launcherOpens,launcherCloses,launcherMaxOpenMs,clipboardOpens,clipboardCloses,clipboardMaxOpenMs,openMisses,focusRefusals;
   public bool blocked,ownerExited,panelStuck;public string lastStep="start";
 }
 // The pointer never stops alternating between Dock and Notch while Launcher and
 // Clipboard open and close, so their window work overlaps hover work.
 // Panel keys are sent only while the exact owner holds the foreground.
 public static MixedRun Mixed(uint owner,long created,int ms,int confirmMs) {
   if(ms<1000||ms>300000||confirmMs<5000||confirmMs>15000)throw new Exception("Mixed bounds refused");
   if(Identity((int)owner)!=created)throw new Exception("Mixed identity refused");
   var dock=NamedWindow(owner,"Bloom Next Dock");var notch=NamedWindow(owner,"Bloom Next");
   if(dock==null||notch==null)throw new Exception("Dock or Notch window unavailable");
   var dh=new IntPtr(dock.hwnd);var nh=new IntPtr(notch.hwnd);Rect d,n;
   if(!GetWindowRect(dh,out d)||!GetWindowRect(nh,out n)||d.right-d.left<200||n.right-n.left<200)throw new Exception("Dock or Notch rectangle refused");
   ushort[] launcherKeys={0x11,0x10,0x20},clipboardKeys={0x11,0x10,0x56},down={0x28},escape={0x1B};
   int[] dockRows={14,26,38,50,64},notchRows={2,8,16,24};
   var result=new MixedRun();var clock=Stopwatch.StartNew();
   long nextPing=0,nextLook=0,stepAt=1000,pressedAt=0;int state=0,tick=0,cycle=0,missRun=0;bool clip=false;
   while(clock.ElapsedMilliseconds<ms) {
     if(WaitEnded((int)owner,created,0)){result.ownerExited=true;break;}
     long now=clock.ElapsedMilliseconds;bool onDock=(now/3000)%2==0;tick++;
     Rect r=onDock?d:n;int span=onDock?Math.Min(360,(r.right-r.left)/2-20):150;
     int phase=(tick*9)%(4*span),offset=phase<2*span?phase-span:3*span-phase,row=tick/40;
     if(!PointerInput((r.left+r.right)/2+offset,onDock?r.bottom-dockRows[row%5]:r.top+notchRows[row%4]))throw new Exception("Pointer input refused");
     result.moves++;
     if((GetWindowLongPtrW(onDock?dh:nh,-20).ToInt64()&0x20)==0){if(onDock)result.dockInteractive++;else result.notchInteractive++;}
     if(now>=nextPing) {
       if(!Ping(dock.hwnd,owner)) {
         long start=now;bool back=false;
         while(clock.ElapsedMilliseconds-start<confirmMs){if(Ping(dock.hwnd,owner)){back=true;break;}Thread.Sleep(100);}
         if(!back){result.ownerExited=WaitEnded((int)owner,created,0);result.blocked=!result.ownerExited;result.blockedAtMs=start;break;}
         long stall=clock.ElapsedMilliseconds-start;result.recoveredStalls++;result.maxStallMs=Math.Max(result.maxStallMs,stall);
         stepAt+=stall;pressedAt+=stall;
       }
       nextPing=clock.ElapsedMilliseconds+250;
     }
     now=clock.ElapsedMilliseconds;string name=clip?"clipboard":"launcher";
     if(state==0&&now>=stepAt) {
       if(clip){if(ClipboardInput("P0 synthetic clip "+cycle))result.clipboardWrites++;else result.clipboardWriteMisses++;}
       result.lastStep=name+"-open";if(!KeyInput(clip?clipboardKeys:launcherKeys))throw new Exception("Panel shortcut delivery incomplete");
       pressedAt=now;state=1;nextLook=0;
     } else if((state==1||state==3)&&now>=nextLook) {
       nextLook=now+50;bool open=NamedWindow(owner,"Bloom Next Command")!=null;
       if(state==1&&open){long took=now-pressedAt;missRun=0;
         if(clip){result.clipboardOpens++;result.clipboardMaxOpenMs=Math.Max(result.clipboardMaxOpenMs,took);}
         else {result.launcherOpens++;result.launcherMaxOpenMs=Math.Max(result.launcherMaxOpenMs,took);}
         result.lastStep=name+"-shown";state=2;stepAt=now+700;}
       else if(state==1&&now-pressedAt>6000){result.openMisses++;result.lastStep=name+"-open-missed";state=0;stepAt=now+800;clip=!clip;cycle++;if(++missRun==4)break;}
       else if(state==3&&!open){if(clip)result.clipboardCloses++;else result.launcherCloses++;result.lastStep=name+"-closed";state=0;stepAt=now+800;clip=!clip;cycle++;}
       else if(state==3&&now-pressedAt>6000){result.panelStuck=true;break;}
     } else if(state==2&&now>=stepAt) {
       if(ForegroundInput()==owner){if(!KeyInput(down))throw new Exception("Panel key delivery incomplete");}
       if(ForegroundInput()==owner){result.lastStep=name+"-close";if(!KeyInput(escape))throw new Exception("Panel key delivery incomplete");}
       else result.focusRefusals++;
       pressedAt=now;state=3;nextLook=0;
     }
     Thread.Sleep(8);
   }
   result.elapsedMs=clock.ElapsedMilliseconds;return result;
 }
 public static long Identity(int pid) {
   var h=OpenProcess(0x1000,false,pid); if(h==IntPtr.Zero)return 0;
   try {long c,e,k,u;return GetProcessTimes(h,out c,out e,out k,out u)?c:0;}finally{CloseHandle(h);}
 }
 [DllImport("kernel32.dll",SetLastError=true,EntryPoint="OpenProcess")] static extern IntPtr OpenProcessChecked(uint access,bool inherit,int pid);
 [DllImport("kernel32.dll",SetLastError=true)] static extern uint WaitForSingleObject(IntPtr handle,uint ms);
 // An exit code can be visible before the process object is signalled. Only the
 // signal (or an absent PID / different creation time) proves this process ended.
 public static bool WaitEnded(int pid,long created,uint ms) {
   if(created==0||ms>30000)throw new Exception("Prior process identity unavailable");
   var h=OpenProcessChecked(0x101000,false,pid);
   if(h==IntPtr.Zero){int error=Marshal.GetLastWin32Error();if(error==87)return true;throw new Exception("Prior process query failed win32="+error);}
   try {long c,e,k,u;if(!GetProcessTimes(h,out c,out e,out k,out u))throw new Exception("Prior process times unavailable");
     if(c!=created)return true;
     uint result=WaitForSingleObject(h,ms);if(result==0)return true;if(result==258)return false;throw new Exception("Prior process wait failed");}
   finally{CloseHandle(h);}
 }
 public static bool Cleanup(int pid,long created) {
   var h=OpenProcess(0x101001,false,pid);if(h==IntPtr.Zero)return false;
   try {long c,e,k,u;if(!GetProcessTimes(h,out c,out e,out k,out u)||c!=created)return false;return TerminateProcess(h,89);}
   finally{CloseHandle(h);}
 }
 [StructLayout(LayoutKind.Explicit,Size=40)] struct Input {
   [FieldOffset(0)]public uint type;[FieldOffset(8)]public ushort vk;[FieldOffset(12)]public uint flags;
 }
 [DllImport("user32.dll",SetLastError=true)] static extern uint SendInput(uint count,Input[] inputs,int size);
 public static bool Chord() {
   ushort[] keys={0x11,0x12,0x10,0x7A};var down=new Input[4];var up=new Input[4];
   for(int i=0;i<4;i++){down[i]=new Input{type=1,vk=keys[i]};up[i]=new Input{type=1,vk=keys[3-i],flags=2};}
   try {if(SendInput(4,down,40)!=4)return false;Thread.Sleep(250);return true;}
   finally {if(SendInput(4,up,40)!=4)throw new Exception("Injected modifier release failed");}
 }
 public static void SuspendOwned(int pid,long created,uint tid,long hwnd,int ms) {
   if(ms<1||ms>90000||Identity(pid)!=created)throw new Exception("Controller identity refused");
   uint owner;uint actual=GetWindowThreadProcessId(new IntPtr(hwnd),out owner);
   if(owner!=(uint)pid||actual!=tid)throw new Exception("Controller window/thread refused");
   var h=OpenThread(0x42,false,tid);if(h==IntPtr.Zero)throw new Exception("Controller thread unavailable");
   bool suspended=false;
   try {
     if(GetProcessIdOfThread(h)!=(uint)pid||Identity(pid)!=created)throw new Exception("Controller owner changed");
     if(SuspendThread(h)==uint.MaxValue)throw new Exception("Controller suspend failed");
     suspended=true;Thread.Sleep(ms);
   } finally {if(suspended)ResumeThread(h);CloseHandle(h);}
 }
 [DllImport("user32.dll",SetLastError=true)] static extern bool RegisterHotKey(IntPtr h,int id,uint mods,uint vk);
 [DllImport("user32.dll")] static extern bool UnregisterHotKey(IntPtr h,int id);
 delegate IntPtr WndProc(IntPtr h,uint m,IntPtr w,IntPtr l);
 [StructLayout(LayoutKind.Sequential,CharSet=CharSet.Unicode)] struct WC {
   public uint style;public IntPtr proc;public int clsExtra,wndExtra;public IntPtr instance,icon,cursor,background;
   public string menu,name;
 }
 [DllImport("user32.dll",CharSet=CharSet.Unicode,SetLastError=true)] static extern ushort RegisterClassW(ref WC cls);
 [DllImport("user32.dll",CharSet=CharSet.Unicode,SetLastError=true)] static extern IntPtr CreateWindowExW(uint ex,string cls,string title,uint style,int x,int y,int w,int h,IntPtr parent,IntPtr menu,IntPtr instance,IntPtr data);
 [DllImport("user32.dll")] static extern bool DestroyWindow(IntPtr hwnd);
 [DllImport("user32.dll")] static extern void PostQuitMessage(int code);
 [DllImport("user32.dll")] static extern int GetMessageW(out Msg msg,IntPtr hwnd,uint min,uint max);
 [DllImport("user32.dll")] static extern IntPtr DispatchMessageW(ref Msg msg);
 [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern IntPtr DefWindowProcW(IntPtr h,uint m,IntPtr w,IntPtr l);
 [StructLayout(LayoutKind.Sequential)] struct Msg {public IntPtr h;public uint m;public UIntPtr w;public IntPtr l;public uint time;public int x,y;public uint priv;}
 static WndProc callback;static int received;static bool registered;
 public static void Fixture(string name,string ready) {
   Console.WriteLine("stage=fixture-entry pid="+Process.GetCurrentProcess().Id);
   callback=(h,m,w,l)=>{
     if(m==0x312){received++;return IntPtr.Zero;}
     if(m==0x8001)return new IntPtr(received);
     if(m==0x8002){if(registered)UnregisterHotKey(IntPtr.Zero,16974);registered=false;return IntPtr.Zero;}
     // A hidden parent start hides this window; Launcher refuses to open over a hidden one.
     if(m==0x8003){ShowWindow(h,5);return IntPtr.Zero;}
     // Takes the chord again, as the previous guardian still does during a slow Restart.
     if(m==0x8004){if(!registered)registered=RegisterHotKey(IntPtr.Zero,16974,0x4007,0x7A);return new IntPtr(registered?1:0);}
     if(m==0x10){DestroyWindow(h);return IntPtr.Zero;}
     if(m==2){PostQuitMessage(0);return IntPtr.Zero;}
     return DefWindowProcW(h,m,w,l);
   };
   var wc=new WC{name=name,instance=GetModuleHandleW(null),proc=Marshal.GetFunctionPointerForDelegate(callback)};
   if(RegisterClassW(ref wc)==0)throw new Exception("stage=RegisterClassW win32="+Marshal.GetLastWin32Error());
   var hwnd=CreateWindowExW(0,name,"Owned QA fixture",0x10CF0000,100,100,320,180,IntPtr.Zero,IntPtr.Zero,wc.instance,IntPtr.Zero);
   if(hwnd==IntPtr.Zero)throw new Exception("stage=CreateWindowExW win32="+Marshal.GetLastWin32Error());
   registered=RegisterHotKey(IntPtr.Zero,16974,0x4007,0x7A);if(!registered)throw new Exception("stage=RegisterHotKey win32="+Marshal.GetLastWin32Error());
   uint owner;uint tid=GetWindowThreadProcessId(hwnd,out owner);
   var c=new StringBuilder(128);GetClassNameW(hwnd,c,128);
   string station=ObjectName(GetProcessWindowStation()),desktop=ObjectName(GetThreadDesktop(tid));
   string json="{\"hwnd\":"+hwnd.ToInt64()+",\"pid\":"+owner+",\"tid\":"+tid+",\"created\":"+Identity((int)owner)+",\"session\":"+Process.GetCurrentProcess().SessionId+",\"station\":\""+station+"\",\"desktop\":\""+desktop+"\",\"class\":\""+c+"\",\"stage\":\"hotkey-registered\"}";
   System.IO.File.WriteAllText(ready+".tmp",json);System.IO.File.Move(ready+".tmp",ready);
   Console.WriteLine("stage=ready pid="+owner+" tid="+tid+" hwnd="+hwnd.ToInt64());
   try {Msg msg;while(GetMessageW(out msg,IntPtr.Zero,0,0)>0){
     if(msg.m==0x312)received++;else DispatchMessageW(ref msg);
   }}finally{if(registered)UnregisterHotKey(IntPtr.Zero,16974);}
 }
}

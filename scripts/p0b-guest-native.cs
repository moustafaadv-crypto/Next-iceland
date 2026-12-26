// Disposable GitHub guest fixture/controller only. Never linked into Bloom.
using System;
using System.Text;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Threading;
using System.Diagnostics;
public static class P0Guest {
 [DllImport("user32.dll")] static extern bool SetCursorPos(int x,int y);
 [DllImport("user32.dll")] static extern bool GetCursorPos(out Point p);
 [StructLayout(LayoutKind.Sequential)] struct Point { public int x,y; }
 public static bool HoverPass(long hwnd,uint pid) {
   uint owner;GetWindowThreadProcessId(new IntPtr(hwnd),out owner);if(owner!=pid||!Ping(hwnd,pid))return false;
   Rect rect;if(!GetWindowRect(new IntPtr(hwnd),out rect)||rect.right<=rect.left||rect.bottom<=rect.top)return false;
   Point original;if(!GetCursorPos(out original))return false;
   try {for(int i=1;i<=5;i++){if(!Ping(hwnd,pid))return false;if(!SetCursorPos((rect.left+rect.right)/2+(i-3)*40,rect.bottom-30))return false;Thread.Sleep(i==3?600:200);}return true;}
   finally {SetCursorPos(original.x,original.y);}
 }
 public static ulong DiagnosticField(int pid,long created,long offset) {
   if(Identity(pid)!=created)throw new Exception("Diagnostic owner identity mismatch");
   using(var map=System.IO.MemoryMappedFiles.MemoryMappedFile.OpenExisting("Local\\BloomNextP0B-memory-"+pid+"-"+created,System.IO.MemoryMappedFiles.MemoryMappedFileRights.Read))
   using(var view=map.CreateViewAccessor(0,32768,System.IO.MemoryMappedFiles.MemoryMappedFileAccess.Read)){
     if(view.ReadUInt64(0)!=0x50304201UL||view.ReadUInt64(8)!=(ulong)pid||view.ReadUInt64(16)!=(ulong)created)throw new Exception("Diagnostic header mismatch");
     if(offset!=24&&offset!=56&&offset!=64)throw new Exception("Diagnostic field refused");
     return view.ReadUInt64(offset);
   }
 }
 public static long DockWindow(uint pid,long created) {
   long hwnd=(long)DiagnosticField((int)pid,created,56);uint expected=(uint)DiagnosticField((int)pid,created,64);
   foreach(var w in OwnedWindows(pid)){if(w.hwnd==hwnd&&w.tid==expected&&w.visible)return hwnd;}return 0;
 }

 [DllImport("user32.dll")] static extern IntPtr GetProcessWindowStation();
 [DllImport("user32.dll")] static extern IntPtr GetThreadDesktop(uint tid);
 [DllImport("user32.dll",CharSet=CharSet.Unicode,SetLastError=true)] static extern bool GetUserObjectInformationW(IntPtr h,int index,StringBuilder name,uint bytes,out uint needed);
 static string ObjectName(IntPtr h){uint n;var b=new StringBuilder(256);if(!GetUserObjectInformationW(h,2,b,512,out n))throw new Exception("stage=desktop-name win32="+Marshal.GetLastWin32Error());return b.ToString();}
 public static bool FixtureMatches(long hwnd,uint pid,uint tid,string cls){uint p;uint t=GetWindowThreadProcessId(new IntPtr(hwnd),out p);var b=new StringBuilder(128);GetClassNameW(new IntPtr(hwnd),b,128);return p==pid && t==tid && b.ToString()==cls;}
 [DllImport("kernel32.dll")] static extern IntPtr GetModuleHandleW(string name);
 [DllImport("kernel32.dll")] public static extern IntPtr OpenThread(uint access,bool inherit,uint tid);
 [DllImport("kernel32.dll")] public static extern uint GetProcessIdOfThread(IntPtr thread);
 [DllImport("kernel32.dll")] public static extern bool CloseHandle(IntPtr handle);
 [DllImport("kernel32.dll")] static extern IntPtr OpenProcess(uint access,bool inherit,int pid);
 [DllImport("kernel32.dll")] static extern bool TerminateProcess(IntPtr process,uint code);
 [DllImport("kernel32.dll")] static extern bool GetProcessTimes(IntPtr p,out long created,out long exited,out long kernel,out long user);
 [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hwnd);
 [DllImport("user32.dll",CharSet=CharSet.Unicode)] public static extern IntPtr FindWindowW(string cls,string title);
 [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hwnd,out uint pid);
 [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr hwnd);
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
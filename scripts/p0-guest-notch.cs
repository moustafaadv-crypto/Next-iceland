// Disposable GitHub guest workload only. Never linked into Bloom.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Runtime.InteropServices;
using System.Threading;
using System.Windows.Forms;
public static class P0Notch {
 [StructLayout(LayoutKind.Explicit,Size=40)] struct Mouse {
   [FieldOffset(0)]public uint type;[FieldOffset(16)]public int data;[FieldOffset(20)]public uint flags;
 }
 [DllImport("user32.dll",SetLastError=true)] static extern uint SendInput(uint count,Mouse[] inputs,int size);
 static void Send(uint flags,int data){if(SendInput(1,new[]{new Mouse{type=0,flags=flags,data=data}},40)!=1)throw new Exception("Pointer input refused");}
 [DllImport("user32.dll")] static extern int GetWindowRgn(IntPtr h,IntPtr region);
 [DllImport("gdi32.dll")] static extern IntPtr CreateRectRgn(int l,int t,int r,int b);
 [DllImport("gdi32.dll")] static extern bool PtInRegion(IntPtr region,int x,int y);
 [DllImport("gdi32.dll")] static extern bool DeleteObject(IntPtr h);
 [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h,out P0Guest.Rect r);
 // Screen x of the capsule's middle, read from the region Windows really clips
 // the closed Notch to: the part that sticks out on the left. -1 while the Notch is
 // open or nothing stands beside it.
 static int Capsule(IntPtr notch,int centre) {
   P0Guest.Rect box;if(!GetWindowRect(notch,out box))return -1;
   var region=CreateRectRgn(0,0,0,0);
   try {
     if(GetWindowRgn(notch,region)==0)return -1;
     int c=centre-box.left;if(!PtInRegion(region,c,18)||PtInRegion(region,c,110))return -1;
     // The pill's part is even around the centre; the capsule makes the left side longer.
     int left=c,right=c;while(left>0&&PtInRegion(region,left,18))left--;while(right<box.right-box.left&&PtInRegion(region,right,18))right++;
     int width=(c-left)-(right-c);
     return width<30||width>90?-1:box.left+left+4+width/2;
   } finally {DeleteObject(region);}
 }
 static void Down(){Send(2,0);}
 static void Up(){Send(4,0);}
 static void Wheel(int turn){Send(0x800,turn*120);}
 static void Move(int x,int y){if(!P0Guest.MoveTo(x,y))throw new Exception("Pointer input refused");}
 public sealed class Run {
   public long elapsedMs,rounds,drops,refused,taken,takenFiles,wrongEffect,homeOpens,capsules,recoveredStalls,maxStallMs,blockedAtMs=-1;
   public long capsuleX;public bool blocked,ownerExited,originalsKept;public string lastStep="start";
 }
 // A small window of our own that files are dragged from and dropped back on.
 sealed class Desk:Form {
   public string[] Files=new string[0];public volatile int Drops,Refused,Taken,TakenFiles,WrongEffect;
   public Desk(){
     FormBorderStyle=FormBorderStyle.None;StartPosition=FormStartPosition.Manual;Bounds=new Rectangle(120,420,220,140);
     TopMost=true;ShowInTaskbar=false;AllowDrop=true;Text="Owned QA desk";
     MouseDown+=(s,e)=>{var got=DoDragDrop(new DataObject(DataFormats.FileDrop,Files),DragDropEffects.Copy|DragDropEffects.Move);
       if(got==DragDropEffects.Copy)Drops++;else if(got==DragDropEffects.None)Refused++;else WrongEffect++;};
     // Only copying may be offered, whatever the target would like.
     DragEnter+=(s,e)=>{e.Effect=e.AllowedEffect;};
     DragDrop+=(s,e)=>{var f=e.Data.GetData(DataFormats.FileDrop) as string[];if(e.AllowedEffect!=DragDropEffects.Copy)WrongEffect++;
       if(f!=null){Taken++;TakenFiles+=f.Length;}};
   }
 }
 public static Run Workload(uint owner,long created,string[][] sets,int ms,int confirmMs) {
   if(ms<1000||ms>300000||confirmMs<5000||confirmMs>15000)throw new Exception("Notch bounds refused");
   if(P0Guest.Identity((int)owner)!=created)throw new Exception("Notch identity refused");
   var notch=P0Guest.NamedWindow(owner,"Bloom Next");if(notch==null)throw new Exception("Notch window unavailable");
   int centre=Screen.PrimaryScreen.Bounds.Width/2;
   Desk desk=null;var ready=new ManualResetEvent(false);
   var thread=new Thread(()=>{desk=new Desk();desk.Shown+=(s,e)=>ready.Set();Application.Run(desk);});
   thread.SetApartmentState(ApartmentState.STA);thread.IsBackground=true;thread.Start();
   if(!ready.WaitOne(10000))throw new Exception("Owned desk unavailable");
   var run=new Run();var clock=Stopwatch.StartNew();long nextPing=0;bool held=false,stop=false;
   // Waits while watching; false once the run is over.
   Func<int,bool> watch=wait=>{
     long until=clock.ElapsedMilliseconds+wait;
     do {
       if(P0Guest.WaitEnded((int)owner,created,0)){run.ownerExited=true;stop=true;return false;}
       if(clock.ElapsedMilliseconds>=nextPing) {
         if(!P0Guest.Ping(notch.hwnd,owner)) {
           long start=clock.ElapsedMilliseconds;bool back=false;
           while(clock.ElapsedMilliseconds-start<confirmMs){if(P0Guest.Ping(notch.hwnd,owner)){back=true;break;}Thread.Sleep(100);}
           if(!back){run.ownerExited=P0Guest.WaitEnded((int)owner,created,0);run.blocked=!run.ownerExited;run.blockedAtMs=start;stop=true;return false;}
           long stall=clock.ElapsedMilliseconds-start;run.recoveredStalls++;run.maxStallMs=Math.Max(run.maxStallMs,stall);
         }
         nextPing=clock.ElapsedMilliseconds+250;
       }
       Thread.Sleep(8);
     } while(clock.ElapsedMilliseconds<until);
     return true;
   };
   Func<int,int,int,int,bool> glide=(x0,y0,x1,y1)=>{for(int i=1;i<=40;i++){Move(x0+(x1-x0)*i/40,y0+(y1-y0)*i/40);if(!watch(10))return false;}return true;};
   try {
     while(!stop&&clock.ElapsedMilliseconds<ms) {
       desk.Files=sets[(int)(run.rounds%sets.Length)];
       run.lastStep="drag-in";Move(230,490);if(!watch(150))break;
       Down();held=true;if(!watch(120)||!glide(230,490,centre,18)||!watch(350))break;
       Up();held=false;if(!watch(300))break;
       run.lastStep="leave";if(!glide(centre,18,centre+260,330)||!watch(2200))break;
       run.lastStep="wait-capsule";int capsule=-1;
       for(int i=0;i<40&&capsule<0&&!stop;i++){capsule=Capsule(new IntPtr(notch.hwnd),centre);if(capsule<0&&!watch(150))break;}
       if(stop)break;
       if(capsule>0) {
         run.capsules++;run.capsuleX=capsule-centre;
         run.lastStep="take-all";Move(capsule,18);if(!watch(300))break;
         capsule=Capsule(new IntPtr(notch.hwnd),centre);if(capsule<0)capsule=(int)run.capsuleX+centre;
         Move(capsule,18);if(!watch(100))break;
         Down();held=true;if(!watch(80)||!glide(capsule,18,230,490)||!watch(400))break;
         Up();held=false;if(!watch(500))break;
       }
       run.lastStep="home";Move(centre,18);if(!watch(200))break;
       Down();Up();if(!watch(500))break;run.homeOpens++;
       bool paged=true;for(int i=0;i<4&&paged;i++){Move(centre+i,60);Wheel(-1);paged=watch(330);}if(!paged)break;
       run.lastStep="close";if(!glide(centre,60,centre+260,330)||!watch(500))break;
       run.rounds++;
     }
   } finally {
     if(held)Up();
     run.drops=desk.Drops;run.refused=desk.Refused;run.taken=desk.Taken;run.takenFiles=desk.TakenFiles;run.wrongEffect=desk.WrongEffect;
     try{desk.BeginInvoke(new Action(()=>desk.Close()));thread.Join(3000);}catch(InvalidOperationException){}
   }
   run.originalsKept=true;foreach(var set in sets)foreach(var file in set)if(!System.IO.File.Exists(file)||System.IO.File.ReadAllText(file)!="P0 "+System.IO.Path.GetFileName(file))run.originalsKept=false;
   run.elapsedMs=clock.ElapsedMilliseconds;return run;
 }
}

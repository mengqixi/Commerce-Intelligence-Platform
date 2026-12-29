using System;
using System.IO;
using System.Text;
using System.Drawing;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Windows.Forms;
using System.Web.Script.Serialization;
using System.Collections.Generic;
using Microsoft.Web.WebView2.WinForms;
using Microsoft.Web.WebView2.Core;
[assembly: AssemblyVersion("0.6.10.0")]
[assembly: AssemblyFileVersion("0.6.10.0")]

static class Launcher {
  [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr value);
  internal static byte[] Bytes(string name){using(var f=Assembly.GetExecutingAssembly().GetManifestResourceStream(name))using(var b=new MemoryStream()){f.CopyTo(b);return b.ToArray();}}
  [STAThread] static int Main(string[] args){
    AppDomain.CurrentDomain.AssemblyResolve += (sender,e)=>{
      var n=new AssemblyName(e.Name).Name;
      if(n=="Microsoft.Web.WebView2.Core"||n=="Microsoft.Web.WebView2.WinForms")return Assembly.Load(Bytes(n+".dll"));return null;
    };
    try{SetProcessDpiAwarenessContext(new IntPtr(-4));}catch{}
    Application.EnableVisualStyles();Application.SetCompatibleTextRenderingDefault(false);
    return Run(args.Length==1 && args[0]=="--self-test");
  }
  static int Run(bool test){using(var window=new Dashboard(test)){Application.Run(window);return window.Result;}}
}
class Dashboard:Form{
#if LOCAL_SYNC
  const string Origin="https://mqx-sync.localhost/";
#else
  const string Origin="https://harbor.localhost/";
#endif
  readonly bool test; public int Result=1;
  readonly WebView2 view=new WebView2();readonly Timer watchdog=new Timer();readonly NotifyIcon tray=new NotifyIcon();
  readonly ContextMenuStrip trayMenu=new ContextMenuStrip();
  readonly string root=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"HarborCommerce");
  public Dashboard(bool testing){test=testing;Text="梦柒兮 · 女包经营工作台";Icon=Icon.ExtractAssociatedIcon(Application.ExecutablePath);StartPosition=FormStartPosition.CenterScreen;MinimumSize=new Size(820,600);Size=new Size(1440,940);WindowState=test?FormWindowState.Normal:FormWindowState.Maximized;Controls.Add(view);view.Dock=DockStyle.Fill;
    FormClosed+=(s,e)=>{tray.Visible=false;trayMenu.Dispose();tray.Dispose();};
    if(!test && Icon!=null){
      tray.Icon=(Icon)Icon.Clone();
      tray.Text="梦柒兮 · 独立站运营";
      tray.Visible=true;
      trayMenu.Items.Add("打开工作台",null,(s,e)=>ShowDashboard());
      trayMenu.Items.Add(new ToolStripSeparator());
      trayMenu.Items.Add("退出",null,(s,e)=>{tray.Visible=false;Close();});
      tray.ContextMenuStrip=trayMenu;
      tray.DoubleClick+=(s,e)=>ShowDashboard();
    }
    if(test){ShowInTaskbar=false;Opacity=0;watchdog.Interval=25000;
#if TEAM_SYNC
    watchdog.Interval=300000;
#endif
    watchdog.Tick+=(s,e)=>Fail(new TimeoutException());watchdog.Start();}
    Shown+=async(s,e)=>{try{
#if LOCAL_SYNC
      Text="梦柒兮 · 独立站运营 " + Assembly.GetExecutingAssembly().GetName().Version.ToString(3);
#endif
      string folder=Path.Combine(root,"runtime-1.0.4443.33");
      Directory.CreateDirectory(folder);
      foreach(var name in new[]{"WebView2Loader.dll","LICENSE.txt","NOTICE.txt"}){
        var path=Path.Combine(folder,name);var bytes=Launcher.Bytes(name);
        if(!File.Exists(path)||!System.Linq.Enumerable.SequenceEqual(File.ReadAllBytes(path),bytes))File.WriteAllBytes(path,bytes);
      }
      CoreWebView2Environment.SetLoaderDllFolderPath(folder);
#if TEAM_SYNC
      var team=new Team(test?Environment.CurrentDirectory:root);
      string profile=test?Path.Combine(Environment.CurrentDirectory,"TeamTestProfile"):Path.Combine(Application.StartupPath,"历史记录",team.Profile);
      Directory.CreateDirectory(profile);
#else
      string profile=Path.Combine(root,test?"TestProfile":"Profile");
#endif
      var env=await CoreWebView2Environment.CreateAsync(null,profile);
      await view.EnsureCoreWebView2Async(env);var core=view.CoreWebView2;
      core.Settings.AreDevToolsEnabled=false;core.Settings.AreDefaultContextMenusEnabled=false;core.Settings.IsStatusBarEnabled=false;
      core.NavigationStarting+=(o,n)=>{if(n.Uri!=Origin)n.Cancel=true;};core.NewWindowRequested+=(o,n)=>n.Handled=true;
      core.AddWebResourceRequestedFilter(Origin+"*",CoreWebView2WebResourceContext.All);
      core.WebResourceRequested+=(o,r)=>{r.Response=r.Request.Uri==Origin?env.CreateWebResourceResponse(new MemoryStream(Launcher.Bytes("index.html")),200,"OK","Content-Type: text/html; charset=UTF-8\r\nCache-Control: no-store"):env.CreateWebResourceResponse(null,404,"Missing","");};
      await core.AddScriptToExecuteOnDocumentCreatedAsync("window.__desktop=true");
#if LOCAL_SYNC
      // A minimized WebView may defer JavaScript timers. The page decides when a sync is due.
      if(!test){
        var pulse=new Timer { Interval=60000 };
        pulse.Tick+=async(sender,tick)=>{
          pulse.Stop();
          try{if(core.Source==Origin)await core.ExecuteScriptAsync("window.dispatchEvent(new Event('mqx-sync-tick'))");}
          catch(InvalidOperationException){}
          catch(COMException){}
          finally{if(!IsDisposed && !Disposing)pulse.Start();}
        };
        FormClosed+=(sender,closed)=>pulse.Dispose();
        pulse.Start();
      }
#if TEAM_SYNC
      await core.AddScriptToExecuteOnDocumentCreatedAsync("window.__team=true");
#endif
      // Only an explicit, profile-specific local binding may seed a workbook. Never scan for stores or files.
      string binding=Path.Combine(profile,"tracking-import.txt");
      bool importEnabled=File.Exists(binding);
      if(importEnabled)await core.AddScriptToExecuteOnDocumentCreatedAsync("window.__trackingImport=true");
      var shop=new Shopify();
      core.WebMessageReceived+=async(o,r)=>{if(r.Source!=Origin)return;try{
#else
      core.WebMessageReceived+=(o,r)=>{if(r.Source!=Origin)return;try{
#endif
          var data=new JavaScriptSerializer{ MaxJsonLength=64000000 }.Deserialize<Dictionary<string,string>>(r.TryGetWebMessageAsString());
#if LOCAL_SYNC
#if TEAM_SYNC
          if(data.ContainsKey("team")){
            if(core.Source!=Origin)return;
            if(data["team"]=="boot")core.PostWebMessageAsJson(team.Bootstrap());
            return;
          }
#endif
          if(data.ContainsKey("trackingImport")){
            if(!importEnabled || core.Source!=Origin)return;
            importEnabled=false;
            try{
              var info=new FileInfo(binding);
              if(info.Length>512 || (info.Attributes&FileAttributes.ReparsePoint)!=0)throw new InvalidDataException();
              var lines=File.ReadAllLines(binding);
              if(lines.Length!=2 || !System.Text.RegularExpressions.Regex.IsMatch(lines[0],@"^独立站追踪表_[0-9]{4}-[0-9]{2}-[0-9]{2}_更新副本\.xlsx$"))throw new InvalidDataException();
              var dir=new DirectoryInfo(Path.Combine(Application.StartupPath,"历史记录"));
              var source=new FileInfo(Path.Combine(dir.FullName,lines[0]));
              if((dir.Attributes&FileAttributes.ReparsePoint)!=0 || (source.Attributes&FileAttributes.ReparsePoint)!=0 || source.Length>30000000)throw new InvalidDataException();
              var bytes=File.ReadAllBytes(source.FullName);
              using(var sha=System.Security.Cryptography.SHA256.Create()){
                if(BitConverter.ToString(sha.ComputeHash(bytes)).Replace("-","")!=lines[1])throw new InvalidDataException();
              }
              core.PostWebMessageAsJson(new JavaScriptSerializer{MaxJsonLength=64000000}.Serialize(new { trackingImport=lines[0], workbook=Convert.ToBase64String(bytes) }));
            }catch{core.PostWebMessageAsJson("{\"trackingImport\":false}");}
            return;
          }
          if(data.ContainsKey("xlsx")){
            var bytes=Convert.FromBase64String(data["xlsx"]);
            if(bytes.Length<4 || bytes[0]!=80 || bytes[1]!=75)throw new InvalidDataException("Excel 文件无效。");
            using(var dlg=new SaveFileDialog{Filter="Excel 工作簿 (*.xlsx)|*.xlsx",FileName=Path.GetFileNameWithoutExtension(data["name"])+".xlsx",DefaultExt="xlsx",AddExtension=true,OverwritePrompt=true}){
              if(dlg.ShowDialog(this)==DialogResult.OK){
                if(!String.Equals(Path.GetExtension(dlg.FileName),".xlsx",StringComparison.OrdinalIgnoreCase))throw new InvalidDataException("请保存为 .xlsx 文件");
                if(File.Exists(dlg.FileName))throw new IOException("为保护原表，请另选一个新文件名。");
                using(var stream=new FileStream(dlg.FileName,FileMode.CreateNew,FileAccess.Write))stream.Write(bytes,0,bytes.Length);
              }
            }
            return;
          }
          if(data.ContainsKey("shop")){
            var reply=await shop.Reply(data);
            if(!IsDisposed && core.Source==Origin)core.PostWebMessageAsJson(reply);
            return;
          }
#endif
          if(test){if(data["csv"].Contains("广告花费") && data["csv"].Contains("手机")){File.WriteAllText("desktop-check.txt","PASS: chart, filter, CSV bridge");Result=0;BeginInvoke(new Action(Close));}return;}
          using(var dlg=new SaveFileDialog{Filter="CSV 文件 (*.csv)|*.csv",FileName=Path.GetFileName(data["name"]),DefaultExt="csv",AddExtension=true,OverwritePrompt=true}){
            if(dlg.ShowDialog(this)==DialogResult.OK)File.WriteAllText(dlg.FileName,data["csv"],new UTF8Encoding(false));}
        }catch(Exception ex){if(test)Fail(ex);else MessageBox.Show(this,ex.Message,"导出失败");}};
      if(test)core.NavigationCompleted+=async(o,n)=>{try{
#if TEAM_SYNC
        string first="";
        var login=Environment.GetEnvironmentVariable("MQX_TEST_LOGIN");
        for(int i=0;i<100;i++){
          if(await core.ExecuteScriptAsync("!!document.querySelector('#teamPassword') && !window.__local && !document.querySelector('#shopLine,#keyInput')")=="true"){
            if(String.IsNullOrEmpty(login)){
              File.WriteAllText("desktop-check.txt","PASS: locked before startup");
              Result=0;BeginInvoke(new Action(Close));return;
            }
            await core.ExecuteScriptAsync("document.querySelector('#teamPassword').value="+new JavaScriptSerializer().Serialize(login)+";document.querySelector('#teamLogin button').click()");
            break;
          }
          if(i==99)throw new Exception("Team login missing");
          await System.Threading.Tasks.Task.Delay(100);
        }
        for(int i=0;i<560;i++){
          if(first=="" && await core.ExecuteScriptAsync("!!document.querySelector('#shopLine svg')")=="true")first=await core.ExecuteScriptAsync("Math.round(performance.now())");
          string ready=await core.ExecuteScriptAsync("!!(window.__local?.team && !__local.auto && __local.shop.meta && !__local.shop.busy && __local.gmc && !__local.shopOnly && !__local.error && !__local.missing.length && __local.shop.coverage?.every(c=>c.saved===c.total) && !document.querySelector('#keyInput') && document.querySelector('#freshness') && !document.querySelector('#freshness .stale') && document.querySelector('[data-v=tracking]') && document.querySelector('#shopLine svg') && document.querySelector('[data-act=sync]:enabled'))");
          if(ready=="true"){
            string summary=await core.ExecuteScriptAsync("document.querySelector('#freshness').innerText");
            if(!summary.Contains("23:59:59"))throw new Exception("Missing reporting cutoff");
            if(await core.ExecuteScriptAsync("document.querySelector('[data-v=source]').click();document.querySelector('.sourceDetails summary').click();document.querySelector('[data-act=connection]').click();!!(document.querySelector('#connection[open]')&&!document.querySelector('#keyInput,#shopSecret,#reveal')&&!!document.querySelector('#purge'))")!="true")throw new Exception("Team settings");
            await core.ExecuteScriptAsync("document.querySelector('#dismiss').click();if(document.querySelector('#rawGrid'))throw Error('Unexpected raw');document.querySelectorAll('[data-provider]')[1].click();");
            if(await core.ExecuteScriptAsync("document.querySelector('[data-act=keys]').click();!!(document.querySelector('#freshness').innerText.includes('Google Ads') && document.querySelector('#connection[open]') && document.querySelector('#keyInput') && document.querySelector('#shopSecret').value==='' && document.querySelector('#restoreTeam'))")!="true")throw new Exception("Key management");
            await core.ExecuteScriptAsync("document.querySelector('#dismiss').click()");
            for(int j=0;j<60;j++){
              if(await core.ExecuteScriptAsync("!!document.querySelector('#rawGrid tbody tr') && !!document.querySelector('#rawCSV:enabled') && document.querySelector('#rawTable').value==='hour'")=="true"){
                string tables=await core.ExecuteScriptAsync("document.querySelector('[data-v=tracking]').click();Array.from(document.querySelectorAll('[data-track]'),(_,i)=>{document.querySelectorAll('[data-track]')[i].click();return document.querySelectorAll('.trackList tbody tr:first-child td').length===[20,33,34,15][i]}).filter(Boolean).length");
                string gaps=await core.ExecuteScriptAsync("!!__local.tracking.hasGaps");
                if(File.Exists(binding) && tables!="4")throw new Exception("Missing tracking sheets");
                if(Environment.GetEnvironmentVariable("MQX_TEST_INSIGHTS")=="1"){
                  foreach(var name in new[]{"site","channels","arrivals","best","brands","rivals","benchmark","exposure","diagnosis"}){
                    await core.ExecuteScriptAsync("document.querySelector('[data-v="+name+"]').click()");
                    if(name=="site")continue;
                    for(int k=0;k<250;k++){
                      if(await core.ExecuteScriptAsync("!!document.querySelector('.insights[data-cutoff]')")=="true")break;
                      if(k==249 || await core.ExecuteScriptAsync("!!document.querySelector('.insights:not([data-loading])')")=="true" && await core.ExecuteScriptAsync("!!document.querySelector('.insights[data-cutoff]')")!="true")throw new Exception("Report failed: "+name);
                      await System.Threading.Tasks.Task.Delay(200);
                    }
                    string hasRows=await core.ExecuteScriptAsync("!!document.querySelector('.insights tbody tr')");
                    summary+=" "+name+"="+hasRows;
                  }
                }
                File.WriteAllText("desktop-check.txt","PASS: team startup, settings, Google, GMC, Shopify, coverage, raw. Chart by "+first+"ms, sheets="+tables+", tracking gaps="+gaps+" "+summary);
                Result=0;BeginInvoke(new Action(Close));return;
              }
              await System.Threading.Tasks.Task.Delay(200);
            }
            throw new Exception("Team data view");
          }
          await System.Threading.Tasks.Task.Delay(500);
        }
        throw new Exception("Team startup timed out");
#elif LOCAL_SYNC
        for(int i=0;i<100;i++){
          var ready=await core.ExecuteScriptAsync("!!(crypto.subtle && indexedDB && document.querySelector('#shopOpen') && document.querySelector('#keyInput') && !document.querySelector('.problem') && document.querySelector('.syncStatus').textContent.includes('请选择'))");
          if(ready=="true"){File.WriteAllText("desktop-check.txt","PASS: local WebView2, crypto, cache, file import");Result=0;BeginInvoke(new Action(Close));return;}
          await System.Threading.Tasks.Task.Delay(150);
        }
        throw new Exception("Local initialization failed");
#else
        string check="";
        for(int i=0;i<80 && check!="true";i++){
          check=await core.ExecuteScriptAsync("document.querySelectorAll('.kpi').length===4 && !!document.querySelector('#line svg') && !!window.__desktop");
          if(check!="true")await System.Threading.Tasks.Task.Delay(150);
        }
        if(check!="true")throw new Exception("Failed to render: "+check);
        using(var f=File.Create("desktop.png"))await core.CapturePreviewAsync(CoreWebView2CapturePreviewImageFormat.Png,f);
        await core.ExecuteScriptAsync("let dev=document.querySelector('#device');dev.value='手机';dev.dispatchEvent(new Event('change',{bubbles:true}));document.querySelector('[data-act=export]').click()");
#endif
      }catch(Exception ex){Fail(ex);}};
      Result=test?1:0;core.Navigate(Origin);
    }catch(Exception ex){Fail(ex);}};
  }
  void ShowDashboard(){
    if(IsDisposed)return;
    if(WindowState==FormWindowState.Minimized)WindowState=FormWindowState.Normal;
    Show();Activate();BringToFront();
  }
  void Fail(Exception error){Result=1;if(test)File.WriteAllText("desktop-check.txt",error.ToString());else MessageBox.Show("无法启动桌面版。请检查 Microsoft Edge WebView2 运行时及文件夹写入权限。\n"+error.Message,"梦柒兮工作台");Close();}
}


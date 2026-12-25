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
  readonly WebView2 view=new WebView2();readonly Timer watchdog=new Timer();
  readonly string root=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"HarborCommerce");
  public Dashboard(bool testing){test=testing;Text="梦柒兮 · 女包经营工作台";Icon=Icon.ExtractAssociatedIcon(Application.ExecutablePath);StartPosition=FormStartPosition.CenterScreen;MinimumSize=new Size(820,600);Size=new Size(1440,940);WindowState=test?FormWindowState.Normal:FormWindowState.Maximized;Controls.Add(view);view.Dock=DockStyle.Fill;
    if(test){ShowInTaskbar=false;Opacity=0;watchdog.Interval=25000;watchdog.Tick+=(s,e)=>Fail(new TimeoutException());watchdog.Start();}
    Shown+=async(s,e)=>{try{
      string folder=Path.Combine(root,"runtime-1.0.4443.33");Directory.CreateDirectory(folder);
      foreach(var name in new[]{"WebView2Loader.dll","LICENSE.txt","NOTICE.txt"}){
        var path=Path.Combine(folder,name);var bytes=Launcher.Bytes(name);
        if(!File.Exists(path)||!System.Linq.Enumerable.SequenceEqual(File.ReadAllBytes(path),bytes))File.WriteAllBytes(path,bytes);
      }
      CoreWebView2Environment.SetLoaderDllFolderPath(folder);
      var env=await CoreWebView2Environment.CreateAsync(null,Path.Combine(root,test?"TestProfile":"Profile"));
      await view.EnsureCoreWebView2Async(env);var core=view.CoreWebView2;
      core.Settings.AreDevToolsEnabled=false;core.Settings.AreDefaultContextMenusEnabled=false;core.Settings.IsStatusBarEnabled=false;
      core.NavigationStarting+=(o,n)=>{if(n.Uri!=Origin)n.Cancel=true;};core.NewWindowRequested+=(o,n)=>n.Handled=true;
      core.AddWebResourceRequestedFilter(Origin+"*",CoreWebView2WebResourceContext.All);
      core.WebResourceRequested+=(o,r)=>{r.Response=r.Request.Uri==Origin?env.CreateWebResourceResponse(new MemoryStream(Launcher.Bytes("index.html")),200,"OK","Content-Type: text/html; charset=UTF-8\r\nCache-Control: no-store"):env.CreateWebResourceResponse(null,404,"Missing","");};
      await core.AddScriptToExecuteOnDocumentCreatedAsync("window.__desktop=true");
#if LOCAL_SYNC
      var shop=new Shopify();
      core.WebMessageReceived+=async(o,r)=>{if(r.Source!=Origin)return;try{
#else
      core.WebMessageReceived+=(o,r)=>{if(r.Source!=Origin)return;try{
#endif
          var data=new JavaScriptSerializer{ MaxJsonLength=64000000 }.Deserialize<Dictionary<string,string>>(r.TryGetWebMessageAsString());
#if LOCAL_SYNC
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
#if LOCAL_SYNC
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
  void Fail(Exception error){Result=1;if(test)File.WriteAllText("desktop-check.txt",error.ToString());else MessageBox.Show("无法启动桌面版。请检查 Microsoft Edge WebView2 运行时，或直接打开配套的离线 HTML 文件。\n"+error.Message,"梦柒兮工作台");Close();}
}

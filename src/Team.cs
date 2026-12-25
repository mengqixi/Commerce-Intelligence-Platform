// Only compiled into the private Windows build. The activation key lives outside the EXE.
#if TEAM_SYNC
using System;
using System.IO;
using System.Text;
using System.Security.Cryptography;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using System.Drawing;
using System.Collections.Generic;

sealed class Team {
  readonly string id, owner, device, package;
  byte[] key;
  public bool Owner { get; private set; }
  public string Profile { get { return "Team-" + id; } }
  public Team(string root) {
    package=Encoding.UTF8.GetString(Launcher.Bytes("team.bin"));
    id=new JavaScriptSerializer().Deserialize<Dictionary<string,string>>(package)["id"];
    if(!System.Text.RegularExpressions.Regex.IsMatch(id,"^[A-F0-9]{64}$"))throw new InvalidDataException();
    string dir=Path.Combine(root,"Team");Directory.CreateDirectory(dir);
    owner=Path.Combine(dir,id+".owner");device=Path.Combine(dir,id+".device");
    Owner=Restore(owner);
    if(!Owner)Restore(device);
  }
  static bool Valid(byte[] data,string expected){
    if(data.Length!=32)return false;
    using(var h=SHA256.Create())return BitConverter.ToString(h.ComputeHash(data)).Replace("-","")==expected;
  }
  bool Restore(string path){
    try{
      if(!File.Exists(path))return false;
      var bytes=ProtectedData.Unprotect(File.ReadAllBytes(path),null,DataProtectionScope.CurrentUser);
      if(!Valid(bytes,id))return false;
      key=bytes;return true;
    }catch(CryptographicException){return false;}catch(IOException){return false;}
  }
  public string Bootstrap(){
    if(key==null)throw new InvalidOperationException();
    return new JavaScriptSerializer().Serialize(new { teamPackage=package, unlock=Convert.ToBase64String(key), owner=Owner });
  }
  public bool Activate(bool test){
    if(key!=null)return true;
    if(test)return false;
    using(var dialog=new Form{Text="梦柒兮 · 团队版",StartPosition=FormStartPosition.CenterScreen,ClientSize=new Size(460,170),FormBorderStyle=FormBorderStyle.FixedDialog,MaximizeBox=false,MinimizeBox=false}){
      var note=new Label{Left=20,Top=20,Width=425,Height=35,Text="首次使用请输入团队激活码。激活后，当前 Windows 账号可直接同步店铺数据。"};
      var input=new TextBox{Left=20,Top=64,Width=420,UseSystemPasswordChar=true,MaxLength=64};
      var submit=new Button{Text="激活",Left=334,Top=112,Width=105,Height=32};
      dialog.Controls.AddRange(new Control[]{note,input,submit});dialog.AcceptButton=submit;
      submit.Click+=(o,e)=>{
        try{
          var bytes=Convert.FromBase64String(input.Text.Trim().Replace('-','+').Replace('_','/').TrimEnd('=')+"=");
          if(Valid(bytes,id)){
            File.WriteAllBytes(device,ProtectedData.Protect(bytes,null,DataProtectionScope.CurrentUser));
            key=bytes;dialog.DialogResult=DialogResult.OK;return;
          }
        }catch(FormatException){}catch(Exception){note.Text="无法保存授权，请检查本机账户和存储权限。";return;}
        note.Text="激活码不正确，请确认使用的是这个版本对应的团队激活码。";input.SelectAll();
      };
      return dialog.ShowDialog()==DialogResult.OK;
    }
  }
  public void Reveal(IWin32Window parent){
    if(!Owner)return;
    using(var dialog=new Form{Text="梦柒兮 · 团队激活码",StartPosition=FormStartPosition.CenterParent,ClientSize=new Size(470,125),FormBorderStyle=FormBorderStyle.FixedDialog,MaximizeBox=false,MinimizeBox=false}){
      dialog.Controls.Add(new Label{Left=16,Top=16,Width=440,Height=42,Text="仅通过可信渠道单独发给获授权同事。持有激活码和程序的人可以使用内置授权，请勿公开分享。"});
      var box=new TextBox{Left=16,Top=68,Width=436,ReadOnly=true,Text=Convert.ToBase64String(key).TrimEnd('=').Replace('+','-').Replace('/','_')};
      dialog.Controls.Add(box);dialog.ShowDialog(parent);
    }
  }
}
#endif

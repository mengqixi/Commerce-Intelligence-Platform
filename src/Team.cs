// Only the private Windows build includes this type and the portable team resource.
#if TEAM_SYNC
using System.IO;
using System;
using System.Security.Cryptography;
using System.Text;
using System.Web.Script.Serialization;
using System.Collections.Generic;

sealed class Team {
  readonly string id, bootstrap;
  public string Profile { get { return "Team-" + id; } }
  static string DeviceKey(string root) {
    var file=Path.Combine(root,"team-session-v1.dat");
    try {
      if (!File.Exists(file)) {
        var raw=new byte[32];
        using(var rng=RandomNumberGenerator.Create()) rng.GetBytes(raw);
        var data=ProtectedData.Protect(raw,null,DataProtectionScope.CurrentUser);
        using(var stream=new FileStream(file,FileMode.CreateNew,FileAccess.Write)) stream.Write(data,0,data.Length);
      }
      return Convert.ToBase64String(ProtectedData.Unprotect(File.ReadAllBytes(file),null,DataProtectionScope.CurrentUser));
    } catch (Exception) { return ""; } // A missing device key requires login on every launch.
  }
  public Team(string root) {
    var serializer = new JavaScriptSerializer();
    var package = serializer.Deserialize<Dictionary<string,string>>(Encoding.UTF8.GetString(Launcher.Bytes("team.bin")));
    id = package["id"];
    if (!System.Text.RegularExpressions.Regex.IsMatch(id, "^[A-F0-9]{64}$") || !package.ContainsKey("salt") || package.ContainsKey("unlock"))
      throw new InvalidDataException();
    package["deviceKey"]=DeviceKey(root);
    var passwords = Encoding.UTF8.GetString(Launcher.Bytes("team-passwords.json"));
    bootstrap = serializer.Serialize(new { teamPackage = package, teamPasswords = passwords });
  }
  public string Bootstrap() { return bootstrap; }
}
#endif

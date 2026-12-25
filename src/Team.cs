// Only the private Windows build includes this type and the portable team resource.
#if TEAM_SYNC
using System.IO;
using System.Text;
using System.Web.Script.Serialization;
using System.Collections.Generic;

sealed class Team {
  readonly string id, bootstrap;
  public string Profile { get { return "Team-" + id; } }
  public Team() {
    var serializer = new JavaScriptSerializer();
    var package = serializer.Deserialize<Dictionary<string,string>>(Encoding.UTF8.GetString(Launcher.Bytes("team.bin")));
    id = package["id"];
    if (!System.Text.RegularExpressions.Regex.IsMatch(id, "^[A-F0-9]{64}$") || !package.ContainsKey("unlock"))
      throw new InvalidDataException();
    bootstrap = serializer.Serialize(new { teamPackage = package });
  }
  public string Bootstrap() { return bootstrap; }
}
#endif

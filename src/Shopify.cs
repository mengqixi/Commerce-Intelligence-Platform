#if LOCAL_SYNC
using System;
using System.Net.Http;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using System.Collections.Generic;
using System.Web.Script.Serialization;

// Only the bundled, read-only operations can use this session. The token never enters the page.
sealed class Shopify {
  readonly HttpClient http = new HttpClient(new HttpClientHandler { AllowAutoRedirect=false, UseCookies=false }) { Timeout=TimeSpan.FromSeconds(55) };
  readonly JavaScriptSerializer json = new JavaScriptSerializer { MaxJsonLength=16000000 };
  readonly Dictionary<string,string> queries;
  string token, origin;
  public Shopify(){System.Net.ServicePointManager.SecurityProtocol=System.Net.SecurityProtocolType.Tls12;queries=json.Deserialize<Dictionary<string,string>>(Encoding.UTF8.GetString(Launcher.Bytes("shopify.json")));}
  public async Task<string> Reply(Dictionary<string,string> data){
    string id=data["shop"], action=data["action"];
    try {
      if(action=="logout"){token=origin=null;return json.Serialize(new {id,body="{}"});}
      bool login=action=="login";
      using(var req=new HttpRequestMessage()){
        req.Method=HttpMethod.Post;
        if(login){
          token=origin=null;
          if(!Regex.IsMatch(data["domain"],@"\A[a-z0-9][a-z0-9-]{0,62}\.myshopify\.com\z")) throw new ArgumentException();
          origin="https://"+data["domain"]+"/admin/";
          req.RequestUri=new Uri(origin+"oauth/access_token");
          req.Content=new FormUrlEncodedContent(new Dictionary<string,string>{{"grant_type","client_credentials"},{"client_id",data["client"]},{"client_secret",data["secret"]}});
        }else{
          if(String.IsNullOrEmpty(token))throw new ArgumentException();
          req.RequestUri=new Uri(origin+"api/2026-10/graphql.json");
          req.Headers.Add("X-Shopify-Access-Token",token);
          req.Content=new StringContent(json.Serialize(new {query=queries[action],variables=json.DeserializeObject(data["variables"])}),Encoding.UTF8,"application/json");
        }
        using(var resp=await http.SendAsync(req)){
          if((int)resp.StatusCode!=200)return json.Serialize(new {id,error="HTTP "+(int)resp.StatusCode});
          string body=await resp.Content.ReadAsStringAsync();
          if(login){token=(string)json.Deserialize<Dictionary<string,object>>(body)["access_token"]; body="{}";}
          return json.Serialize(new {id,body});
        }
      }
    }catch(Exception e){return json.Serialize(new {id,error="连接失败，请检查网络与店铺配置 · "+e.GetBaseException().GetType().Name});}
  }
}
#endif

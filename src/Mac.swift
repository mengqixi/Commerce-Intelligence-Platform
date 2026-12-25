import Cocoa
import WebKit
import UniformTypeIdentifiers

final class NoRedirect: NSObject, URLSessionTaskDelegate {
    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) {
        completionHandler(nil)
    }
}

@MainActor final class Shopify {
    let session = URLSession(configuration: .ephemeral, delegate: NoRedirect(), delegateQueue: nil)
    var token: String?
    var base = ""
    func call(_ args: [String:String]) async throws -> [String:String] {
        let action = args["action"] ?? ""
        if action == "logout" { token = nil; return ["body":"{}"] }
        let login = action == "login"
        var req: URLRequest
        if login {
            token = nil
            guard let host = args["domain"], host.range(of: #"^[a-z0-9][a-z0-9-]{0,62}\.myshopify\.com\z"#, options: .regularExpression) != nil else { throw URLError(.badURL) }
            base = "https://\(host)/admin/"
            guard let url = URL(string: base + "oauth/access_token") else { throw URLError(.badURL) }
            req = URLRequest(url: url)
            var form = URLComponents()
            form.queryItems = [URLQueryItem(name:"grant_type",value:"client_credentials"), URLQueryItem(name:"client_id",value:args["client"]), URLQueryItem(name:"client_secret",value:args["secret"])]
            req.httpBody = form.percentEncodedQuery?.replacingOccurrences(of:"+",with:"%2B").data(using:.utf8)
            req.setValue("application/x-www-form-urlencoded",forHTTPHeaderField:"Content-Type")
        } else {
            guard let token = token, let url = URL(string: base + "api/2026-10/graphql.json"),
                  let file = Bundle.main.url(forResource:"shopify",withExtension:"json"),
                  let query = try JSONDecoder().decode([String:String].self,from:Data(contentsOf:file))[action],
                  let variables = args["variables"]?.data(using:.utf8) else { throw URLError(.badURL) }
            req = URLRequest(url:url)
            req.setValue(token,forHTTPHeaderField:"X-Shopify-Access-Token")
            req.setValue("application/json",forHTTPHeaderField:"Content-Type")
            req.httpBody = try JSONSerialization.data(withJSONObject:["query":query,"variables":try JSONSerialization.jsonObject(with:variables)])
        }
        req.timeoutInterval = 55
        req.httpMethod = "POST"
        req.httpShouldHandleCookies = false
        let (body,response) = try await session.data(for:req)
        let code = (response as? HTTPURLResponse)?.statusCode ?? 0
        guard code == 200 else { return ["error":"HTTP \(code)"] }
        if login {
            guard let grant = try JSONSerialization.jsonObject(with:body) as? [String:Any], let value = grant["access_token"] as? String else { throw URLError(.badServerResponse) }
            token = value
            return ["body":"{}"]
        }
        return ["body":String(decoding:body,as:UTF8.self)]
    }
}

final class App: NSObject, NSApplicationDelegate, WKUIDelegate, WKNavigationDelegate, WKScriptMessageHandler {
    let shop = Shopify()
    var window: NSWindow!
    var web: WKWebView!
    let testing = CommandLine.arguments.contains("--self-test")
    let page = Bundle.main.url(forResource: "index", withExtension: "html")!
    func applicationDidFinishLaunching(_ notification: Notification) {
        let menu = NSMenu()
        let item = menu.addItem(withTitle: "", action: nil, keyEquivalent: "")
        item.submenu = NSMenu()
        item.submenu?.addItem(withTitle: "退出梦柒兮工作台", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        let edit = menu.addItem(withTitle: "编辑", action: nil, keyEquivalent: "")
        edit.submenu = NSMenu(title: "编辑")
        for (name,action,key) in [("剪切","cut:","x"),("复制","copy:","c"),("粘贴","paste:","v"),("全选","selectAll:","a")] {
            edit.submenu?.addItem(withTitle: name, action: Selector(action), keyEquivalent: key)
        }
        NSApp.mainMenu = menu
        let config = WKWebViewConfiguration()
        config.userContentController.add(self, name: "saveCSV")
        config.userContentController.add(self, name: "shopify")
        let rect = NSRect(x: 0, y: 0, width: 1250, height: 810)
        web = WKWebView(frame: rect, configuration: config)
        web.uiDelegate = self
        web.navigationDelegate = self
        window = NSWindow(contentRect: rect, styleMask: [.titled,.closable,.miniaturizable,.resizable], backing: .buffered, defer: false)
        window.title = "梦柒兮 · 美国站经营工作台"
        window.contentView = web
        window.minSize = NSSize(width: 830,height: 600)
        window.center()
        if !testing { window.makeKeyAndOrderFront(nil); NSApp.activate(ignoringOtherApps: true) }
        else { DispatchQueue.main.asyncAfter(deadline: .now()+30) { exit(2) } }
        web.loadFileURL(page, allowingReadAccessTo: page.deletingLastPathComponent())
    }
    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { true }
    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        if testing { DispatchQueue.main.asyncAfter(deadline: .now()+2) {
            webView.evaluateJavaScript("!!(window.isSecureContext && crypto.subtle && document.querySelector('#keyInput') && document.querySelector('#shopOpen') && !document.querySelector('.problem') && window.indexedDB)") { value,error in
                if value as? Bool == true { print("PASS: local WebKit, crypto, cache, file import"); exit(0) }
                exit(1)
            }
        } }
    }
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        decisionHandler(action.request.url?.standardizedFileURL == page.standardizedFileURL ? .allow : .cancel)
    }
    func webView(_ webView: WKWebView, runOpenPanelWith parameters: WKOpenPanelParameters, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping ([URL]?) -> Void) {
        let panel = NSOpenPanel(); panel.allowedContentTypes = [.json]; panel.allowsMultipleSelection = false
        completionHandler(panel.runModal() == .OK ? panel.urls : nil)
    }
    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        let alert = NSAlert(); alert.messageText = message; alert.addButton(withTitle:"确认"); alert.addButton(withTitle:"取消")
        completionHandler(alert.runModal() == .alertFirstButtonReturn)
    }
    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.frameInfo.isMainFrame, web.url?.standardizedFileURL == page.standardizedFileURL, let data = message.body as? [String:String] else { return }
        if message.name == "shopify", let id = data["shop"] {
            Task { @MainActor in
                var result = (try? await shop.call(data)) ?? ["error":"连接失败，请检查网络与店铺配置"]
                result["id"] = id
                web.callAsyncJavaScript("window.mqxShopReply(result)", arguments:["result":result], in:nil, in:.page, completionHandler:nil)
            }
            return
        }
        guard let csv = data["csv"], let name = data["name"] else { return }
        let panel = NSSavePanel(); panel.allowedContentTypes = [.commaSeparatedText]; panel.nameFieldStringValue = (name as NSString).lastPathComponent
        if panel.runModal() == .OK, let url = panel.url {
            do { try csv.write(to: url, atomically: true, encoding: .utf8) } catch { NSAlert(error:error).runModal() }
        }
    }
}
let app = NSApplication.shared
let delegate = App()
app.delegate = delegate
app.setActivationPolicy(.regular)
app.run()

import Cocoa
import CryptoKit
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

final class App: NSObject, NSApplicationDelegate, WKUIDelegate, WKNavigationDelegate, WKScriptMessageHandler, WKScriptMessageHandlerWithReply {
    let shop = Shopify()
    var window: NSWindow!
    var web: WKWebView!
    let testing = CommandLine.arguments.contains("--self-test")
    let fixture = CommandLine.arguments.contains("--test-package")
    let publicEdition = Bundle.main.bundleIdentifier == "com.mengqixi.commerce.public"
    let page = Bundle.main.url(forResource: "index", withExtension: "html")!
    var resources = [String:[String:String]]()
    let xlsx = UTType(filenameExtension:"xlsx")!

    func saveWorkbook(_ bytes: Data, to url: URL) throws {
        guard url.pathExtension.lowercased() == "xlsx", bytes.starts(with: [0x50,0x4b,0x03,0x04]) else {
            throw CocoaError(.fileWriteInvalidFileName)
        }
        try bytes.write(to:url, options:.withoutOverwriting)
    }
    func testWorkbookProtection() throws {
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        try FileManager.default.createDirectory(at:dir, withIntermediateDirectories:false)
        defer { try? FileManager.default.removeItem(at:dir) }
        let url = dir.appendingPathComponent("原表.xlsx")
        let original = Data([0x50,0x4b,0x03,0x04,0x01])
        try saveWorkbook(original, to:url)
        do {
            try saveWorkbook(Data([0x50,0x4b,0x03,0x04,0x02]), to:url)
            exit(4)
        } catch CocoaError.fileWriteFileExists {}
        guard try Data(contentsOf:url) == original else { exit(5) }
        print("PASS: Excel export preserved existing workbook")
    }
    func loadTeam() -> Bool {
        // Finder may translocate an app on first launch. Only look in the
        // delivery folder or the corresponding Applications installation.
        let parent = Bundle.main.bundleURL.deletingLastPathComponent()
        var folders = [parent]
        if parent.path.contains("/AppTranslocation/") {
            folders += FileManager.default.urls(for:.applicationDirectory, in:[.localDomainMask, .userDomainMask])
                .map { $0.appendingPathComponent("独立站运营") }
        }
        for folder in folders {
            let url = folder.appendingPathComponent(".mqx-team")
            guard let info = try? url.resourceValues(forKeys:[.isRegularFileKey,.isSymbolicLinkKey,.fileSizeKey]),
                  info.isRegularFile == true, info.isSymbolicLink != true, info.fileSize == 8388608,
                  let data = try? Data(contentsOf:url),
                  var package = try? JSONDecoder().decode([String:[String:String]].self, from:data),
                  package["teamPackage"]?["salt"] != nil, package["teamPackage"]?["unlock"] == nil,
                  package["trackingImport"]?["workbook"] != nil else { continue }
            let name = "TeamSessionDeviceKeyV1"
            let deviceKey = UserDefaults.standard.data(forKey:name) ?? SymmetricKey(size:.bits256).withUnsafeBytes { Data($0) }
            if !testing { UserDefaults.standard.set(deviceKey, forKey:name) }
            package["teamPackage"]?["deviceKey"] = deviceKey.base64EncodedString()
            if let file = Bundle.main.url(forResource:"team-passwords", withExtension:"json"),
               let passwords = try? String(contentsOf:file, encoding:.utf8) {
                package["teamPackage"]?["teamPasswords"] = passwords
            }
            resources = package
            return true
        }
        return false
    }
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
        config.userContentController.add(self, name: "saveXLSX")
        config.userContentController.add(self, name: "shopify")
        if testing && CommandLine.arguments.contains("--test-public") && !publicEdition { exit(7) }
        if !publicEdition && (!testing || fixture) {
            guard loadTeam() else {
                if testing { exit(3) }
                let warning = NSAlert()
                warning.messageText = "未找到团队授权"
                warning.informativeText = "请将磁盘映像里的整个「独立站运营」文件夹拖入「应用程序」，再从该文件夹打开梦柒兮。"
                warning.runModal()
                NSApp.terminate(nil)
                return
            }
            config.userContentController.addScriptMessageHandler(self, contentWorld:.page, name:"teamResource")
            config.userContentController.addUserScript(WKUserScript(source:"window.__team=true;window.__trackingImport=true", injectionTime:.atDocumentStart, forMainFrameOnly:true))
        }
        if testing {
            do { try testWorkbookProtection() } catch { exit(6) }
            config.websiteDataStore = .nonPersistent()
        }
        let rect = NSRect(x: 0, y: 0, width: 1250, height: 810)
        web = WKWebView(frame: rect, configuration: config)
        web.uiDelegate = self
        web.navigationDelegate = self
        window = NSWindow(contentRect: rect, styleMask: [.titled,.closable,.miniaturizable,.resizable], backing: .buffered, defer: false)
        window.title = "梦柒兮 · 独立站运营"
        window.contentView = web
        window.minSize = NSSize(width: 830,height: 600)
        window.center()
        if !testing {
            window.makeKeyAndOrderFront(nil)
            NSApp.activate(ignoringOtherApps: true)
            // Check team session expiry while hidden. This pulse never starts a sync.
            Timer.scheduledTimer(withTimeInterval: 60, repeats: true) { [weak self] _ in
                self?.web.evaluateJavaScript("window.dispatchEvent(new Event('mqx-sync-tick'))", completionHandler: nil)
            }
        }
        else { DispatchQueue.main.asyncAfter(deadline: .now()+30) { exit(2) } }
        web.loadFileURL(page, allowingReadAccessTo: page.deletingLastPathComponent())
    }
    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { true }
    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        if testing { DispatchQueue.main.asyncAfter(deadline: .now()+2) {
            let check = """
            const h = window.webkit.messageHandlers;
            const callback = window.mqxShopReply;
            const logout = await new Promise(resolve => {
              window.mqxShopReply = result => {
                window.mqxShopReply = callback;
                resolve(result.id === 'probe' && result.body === '{}');
              };
              h.shopify.postMessage({shop:'probe',action:'logout',variables:'{}'});
            });
            if (!logout || (!fixture && typeof callback !== 'function')) return false;
            if (!fixture && (h.teamResource || window.__team)) return false;
            if (fixture) {
              const t = await h.teamResource.postMessage('teamPackage');
              const w = await h.teamResource.postMessage('trackingImport');
              return !!(t.salt && !t.unlock && atob(w.workbook) === 'test' && document.querySelector('#teamPassword') &&
                !window.__local && !document.querySelector('#keyInput,#shopLine'));
            }
            return !!(window.isSecureContext && crypto.subtle && document.querySelector('#keyInput') &&
              document.querySelector('#shopOpen') && !document.querySelector('.problem') &&
              window.indexedDB && h.saveCSV && h.saveXLSX && h.shopify);
            """
            webView.callAsyncJavaScript(check, arguments:["fixture":self.fixture], in:nil, in:.page) { result in
                if case .success(let value) = result, value as? Bool == true {
                    print(self.publicEdition ? "PASS: Public WebKit, no team resource" : "PASS: WebKit, crypto, cache, file import, native bridges")
                    exit(0)
                }
                exit(1)
            }
        } }
    }
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        decisionHandler(action.request.url?.standardizedFileURL == page.standardizedFileURL ? .allow : .cancel)
    }
    func webView(_ webView: WKWebView, runOpenPanelWith parameters: WKOpenPanelParameters, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping ([URL]?) -> Void) {
        let panel = NSOpenPanel()
        panel.allowedContentTypes = [.json, xlsx, .jpeg, .png, .webP]
        panel.allowsMultipleSelection = false
        completionHandler(panel.runModal() == .OK ? panel.urls : nil)
    }
    func webView(_ webView: WKWebView, runJavaScriptTextInputPanelWithPrompt prompt: String, defaultText: String?, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (String?) -> Void) {
        let alert = NSAlert()
        alert.messageText = prompt
        let field = NSTextField(frame:NSRect(x:0,y:0,width:310,height:24))
        field.stringValue = defaultText ?? ""
        alert.accessoryView = field
        alert.addButton(withTitle:"确定")
        alert.addButton(withTitle:"取消")
        alert.window.initialFirstResponder = field
        completionHandler(alert.runModal() == .alertFirstButtonReturn ? field.stringValue : nil)
    }
    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage, replyHandler: @escaping (Any?, String?) -> Void) {
        guard message.frameInfo.isMainFrame, web.url?.standardizedFileURL == page.standardizedFileURL,
              message.name == "teamResource", let key = message.body as? String, ["teamPackage","trackingImport"].contains(key),
              let resource = resources[key] else { replyHandler(nil,"无法读取团队资源"); return }
        replyHandler(resource,nil)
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
        guard let name = data["name"] else { return }
        let bytes: Data
        let panel = NSSavePanel()
        if message.name == "saveXLSX", let text = data["xlsx"], let file = Data(base64Encoded:text) {
            panel.allowedContentTypes = [xlsx]
            bytes = file
        } else if message.name == "saveCSV", let csv = data["csv"] {
            panel.allowedContentTypes = [.commaSeparatedText]
            bytes = Data(csv.utf8)
        } else { return }
        panel.nameFieldStringValue = (name as NSString).lastPathComponent
        if panel.runModal() == .OK, let url = panel.url {
            do {
                if message.name == "saveXLSX" { try saveWorkbook(bytes, to:url) }
                else { try bytes.write(to:url, options:.atomic) }
            } catch CocoaError.fileWriteFileExists {
                let alert = NSAlert()
                alert.messageText = "已保留原文件，请重新导出并使用新文件名。"
                alert.runModal()
            } catch { NSAlert(error:error).runModal() }
        }
    }
}
let app = NSApplication.shared
let delegate = App()
app.delegate = delegate
app.setActivationPolicy(.regular)
app.run()

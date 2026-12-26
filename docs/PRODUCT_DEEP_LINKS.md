# Product deep links

A shared product link looks like `https://vrumarket.com/product/<productId>`.

- App installed: the link opens that product in the VruMarket app.
- App not installed, or on a computer: the same link opens the product on the website.
- In WhatsApp, Facebook, Telegram and similar apps, the link shows the product name and picture.

The app ID is `com.vrumarket.user` on both Android and iOS.

## 1. Fill in the two app link files

Both files are in `frontend/public/app-links/`. Replace the `PASTE_..._HERE` text, then build and deploy the frontend.

| File | Replace with | Where to find it |
|---|---|---|
| `assetlinks.json` | SHA-256 fingerprint, like `AA:BB:CC:...` | Play Console > VruMarket > App integrity > App signing > **App signing key certificate**. Use the app signing key, not the upload key. To test builds that don't come from the Play Store, add their fingerprint as a second entry in the list. |
| `apple-app-site-association.json` | Team ID (10 characters), keeping `.com.vrumarket.user` after it | developer.apple.com > Account > Membership details |

Neither value is secret, so they are safe to commit. Android and iOS read the files at `/.well-known/...`; the nginx rules below take care of that.

## 2. nginx rules for vrumarket.com

Add these inside the `listen 443` server block of `vrumarket.com.conf`, then run `nginx -t && systemctl reload nginx`.

```nginx
# App link files. The rule that blocks hidden files would return 403 for them.
location = /.well-known/assetlinks.json {
    alias /var/www/vrumarket/app-links/assetlinks.json;
}
location = /.well-known/apple-app-site-association {
    default_type application/json;
    alias /var/www/vrumarket/app-links/apple-app-site-association.json;
}

# Link previews: these apps can't run the website, so they get a small page
# with the product's name and picture. Everyone else gets the website.
location ~ "^/product/[a-f0-9]{24}/?$" {
    recursive_error_pages on;
    error_page 418 = @product_preview;
    if ($http_user_agent ~* "WhatsApp|facebookexternalhit|Facebot|Twitterbot|TelegramBot|LinkedInBot|Slackbot|Discordbot|Pinterest|SkypeUriPreview") {
        return 418;
    }
    try_files $uri /index.html;
}
location @product_preview {
    rewrite "^/product/([a-f0-9]{24})/?$" /api/v1/share/product/$1 break;
    proxy_pass http://127.0.0.1:9000;
    # Unknown product or backend not running: show the normal page instead
    proxy_intercept_errors on;
    error_page 404 500 502 503 504 =200 /index.html;
}
```

## 3. Flutter app

These changes need a new app release. Packages: `app_links`, `share_plus`, and the existing `flutter_inappwebview`.

### Android: `android/app/src/main/AndroidManifest.xml`

Inside the main `<activity>`, which should have `android:launchMode="singleTop"` or `singleTask`:

```xml
<meta-data android:name="flutter_deeplinking_enabled" android:value="false" />

<intent-filter android:autoVerify="true">
    <action android:name="android.intent.action.VIEW" />
    <category android:name="android.intent.category.DEFAULT" />
    <category android:name="android.intent.category.BROWSABLE" />
    <data android:scheme="https" android:host="vrumarket.com" android:pathPrefix="/product/" />
</intent-filter>
```

### iOS

1. Xcode > Runner > Signing & Capabilities > **+ Capability** > Associated Domains, then add `applinks:vrumarket.com`.
2. In `ios/Runner/Info.plist`:

```xml
<key>FlutterDeepLinkingEnabled</key>
<false/>
```

### Dart: open the shared product in the WebView

```dart
final _appLinks = AppLinks();
StreamSubscription<Uri>? _linkSub;
InAppWebViewController? _web;
Uri? _pendingLink;

@override
void initState() {
  super.initState();
  // Also delivers the link that started the app
  _linkSub = _appLinks.uriLinkStream.listen(_openLink);
}

void _openLink(Uri uri) {
  // Load only our own product pages
  if (uri.scheme != 'https' ||
      uri.host != 'vrumarket.com' ||
      !uri.path.startsWith('/product/')) return;

  final web = _web;
  if (web == null) {
    _pendingLink = uri; // the WebView is not ready yet
  } else {
    web.loadUrl(urlRequest: URLRequest(url: WebUri.uri(uri)));
  }
}

@override
void dispose() {
  _linkSub?.cancel();
  super.dispose();
}
```

### Dart: open the phone's share menu

The website calls the `shareContent` handler. The handler must return `true`; otherwise the website falls back to copying the link.

```dart
onWebViewCreated: (controller) {
  _web = controller;

  controller.addJavaScriptHandler(
    handlerName: 'shareContent',
    callback: (args) async {
      final data = Map<String, dynamic>.from(args.first as Map);
      await SharePlus.instance.share(
        ShareParams(
          text: '${data['text']}\n${data['url']}',
          subject: data['title'] as String?,
          // iPad needs a position for the share menu
          sharePositionOrigin: const Rect.fromLTWH(0, 0, 1, 1),
        ),
      );
      return true;
    },
  );

  final link = _pendingLink;
  _pendingLink = null;
  if (link != null) _openLink(link);
},
```

`SharePlus.instance` needs `share_plus` 11 or newer. If the app uses `webview_flutter` instead of `flutter_inappwebview`, the handler has to be written differently, and so does `frontend/src/utils/shareProduct.ts`.

## 4. Checking it

- `https://vrumarket.com/.well-known/assetlinks.json` shows the fingerprint.
- `https://vrumarket.com/.well-known/apple-app-site-association` shows the Team ID.
- Android: `adb shell pm get-app-links com.vrumarket.user` shows `vrumarket.com: verified`.
- iOS: tap a product link in Notes or WhatsApp. Typing it into Safari's address bar never opens the app. Apple can take up to a day to pick up changes, so reinstall the app when testing.
- WhatsApp remembers previews. Test with a product that hasn't been shared before.

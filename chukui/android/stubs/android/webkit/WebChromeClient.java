package android.webkit; public class WebChromeClient {
 public boolean onShowFileChooser(WebView v, ValueCallback<android.net.Uri[]> cb, FileChooserParams p) { return false; }
 public static abstract class FileChooserParams { public static android.net.Uri[] parseResult(int resultCode, android.content.Intent data) { return null; } } }

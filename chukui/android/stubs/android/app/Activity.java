package android.app; public class Activity extends android.content.Context {
 public static final int RESULT_OK = -1;
 protected void onCreate(android.os.Bundle b) {}
 protected void onPause() {}
 protected void onActivityResult(int req, int res, android.content.Intent data) {}
 public void setContentView(android.view.View v) {}
 public void startActivityForResult(android.content.Intent i, int req) {}
 public final void runOnUiThread(Runnable r) {}
 public android.content.res.AssetManager getAssets() { return null; }
 public android.content.ContentResolver getContentResolver() { return null; }
 public Object getSystemService(String n) { return null; }
 public void startActivity(android.content.Intent i) {} }

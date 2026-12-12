package android.content; public abstract class Context {
 public static final String PRINT_SERVICE = "print";
 public abstract android.content.res.AssetManager getAssets();
 public abstract ContentResolver getContentResolver();
 public abstract Object getSystemService(String n);
 public abstract void startActivity(Intent i); }

package android.content; public class Intent {
 public static final String ACTION_GET_CONTENT = "android.intent.action.GET_CONTENT";
 public static final String ACTION_SEND = "android.intent.action.SEND";
 public static final String CATEGORY_OPENABLE = "android.intent.category.OPENABLE";
 public static final String EXTRA_STREAM = "android.intent.extra.STREAM";
 public static final int FLAG_GRANT_READ_URI_PERMISSION = 1;
 public Intent(String action) {}
 public Intent addCategory(String c) { return this; }
 public Intent setType(String t) { return this; }
 public Intent putExtra(String n, android.os.Parcelable v) { return this; }
 public Intent addFlags(int f) { return this; }
 public static Intent createChooser(Intent t, CharSequence title) { return null; } }

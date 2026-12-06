package com.halo.decomp;

import android.app.Activity;
import android.app.ActivityManager;
import android.content.ClipData;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.os.Bundle;
import android.provider.OpenableColumns;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

/**
 * Imports and manages custom/Lua 5.4 Studio .toml gametypes in
 * <externalFilesDir>/gametypes/ alongside the game data root.
 */
public final class GametypeImportActivity extends Activity {
    private static final int PICK_TOML = 79;
    private static final int MAX_GAMETYPE_BYTES = 256 * 1024;

    private File gametypesDir;
    private TextView status;
    private LinearLayout listPanel;
    private Button addBtn;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        File dataRoot = getExternalFilesDir(null);
        gametypesDir = dataRoot != null ? new File(dataRoot, "gametypes") : null;
        if (gametypesDir != null)
            gametypesDir.mkdirs();

        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        int pad = (int) (24 * getResources().getDisplayMetrics().density);
        root.setPadding(pad, pad, pad, pad);

        TextView title = new TextView(this);
        title.setText("Studio Gametypes (.toml)");
        title.setTextSize(22);
        root.addView(title);

        TextView help = new TextView(this);
        help.setText("Import vanilla or Lua 5.4 Studio .toml gametype bundles exported by OpenCE Gametype Creator. "
            + "They appear under Multiplayer -> Select Gametype -> STUDIO (host runs Lua safely in sandbox).\n\n"
            + "Folder: " + (gametypesDir != null ? gametypesDir.getAbsolutePath() : "unavailable"));
        root.addView(help);

        addBtn = new Button(this);
        addBtn.setText("Choose .toml gametype(s)");
        addBtn.setOnClickListener(v -> pickFiles());
        root.addView(addBtn);

        status = new TextView(this);
        root.addView(status);

        listPanel = new LinearLayout(this);
        listPanel.setOrientation(LinearLayout.VERTICAL);
        root.addView(listPanel);

        Button close = new Button(this);
        close.setText("Close");
        close.setOnClickListener(v -> finish());
        root.addView(close);

        ScrollView scroll = new ScrollView(this);
        scroll.addView(root);
        setContentView(scroll);

        if (gametypesDir == null) {
            status.setText("App storage is unavailable.");
            addBtn.setEnabled(false);
        } else {
            refreshList();
        }
    }

    private boolean gameRunning() {
        ActivityManager manager = (ActivityManager) getSystemService(ACTIVITY_SERVICE);
        List<ActivityManager.RunningAppProcessInfo> processes = manager != null ? manager.getRunningAppProcesses() : null;
        if (processes != null) {
            String target = getPackageName() + ":game";
            for (ActivityManager.RunningAppProcessInfo p : processes) {
                if (target.equals(p.processName))
                    return true;
            }
        }
        return false;
    }

    private void pickFiles() {
        if (gameRunning()) {
            status.setText("Quit the game before modifying gametypes.");
            return;
        }
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType("*/*");
        intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        try {
            startActivityForResult(intent, PICK_TOML);
        } catch (RuntimeException err) {
            status.setText("No file picker available: " + err.getMessage());
        }
    }

    private void refreshList() {
        listPanel.removeAllViews();
        if (gametypesDir == null)
            return;
        File[] files = gametypesDir.listFiles((dir, name) -> name.endsWith(".toml"));
        if (files == null || files.length == 0) {
            TextView empty = new TextView(this);
            empty.setText("No custom .toml gametypes installed yet.");
            listPanel.addView(empty);
            return;
        }
        Arrays.sort(files);
        for (File f : files) {
            LinearLayout row = new LinearLayout(this);
            row.setOrientation(LinearLayout.HORIZONTAL);
            TextView label = new TextView(this);
            label.setText(f.getName() + " (" + f.length() + " B)");
            Button rm = new Button(this);
            rm.setText("Remove");
            rm.setOnClickListener(v -> {
                if (!gameRunning() && f.delete())
                    refreshList();
            });
            row.addView(label);
            row.addView(rm);
            listPanel.addView(row);
        }
    }

    private static boolean validSlug(String stem) {
        if (stem == null || stem.isEmpty() || stem.length() > 58)
            return false;
        for (int i = 0; i < stem.length(); i++) {
            char c = stem.charAt(i);
            boolean ok = (c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z')
                || (c >= '0' && c <= '9') || c == '_' || c == '-';
            if (!ok)
                return false;
        }
        return true;
    }

    private String queryDisplayName(Uri uri) {
        try (Cursor cursor = getContentResolver().query(uri, new String[]{OpenableColumns.DISPLAY_NAME}, null, null, null)) {
            if (cursor != null && cursor.moveToFirst()) {
                return cursor.getString(0);
            }
        } catch (RuntimeException ignored) {
        }
        String last = uri.getLastPathSegment();
        if (last != null) {
            int slash = last.lastIndexOf('/');
            return slash >= 0 ? last.substring(slash + 1) : last;
        }
        return null;
    }

    private String importOne(Uri uri) throws IOException {
        String name = queryDisplayName(uri);
        if (name == null || !name.toLowerCase().endsWith(".toml"))
            throw new IOException("Expected a .toml file (" + name + ")");
        String stem = name.substring(0, name.length() - 5);
        if (!validSlug(stem))
            throw new IOException("Filename stem must be 1..58 chars of [A-Za-z0-9_-]: " + name);

        String targetName = stem + ".toml";
        File tmp = new File(gametypesDir, targetName + ".tmp");
        File dest = new File(gametypesDir, targetName);
        byte[] buf = new byte[8192];
        int total = 0;
        try (InputStream in = getContentResolver().openInputStream(uri);
             FileOutputStream out = new FileOutputStream(tmp)) {
            if (in == null)
                throw new IOException("Could not open " + name);
            int n;
            while ((n = in.read(buf)) > 0) {
                total += n;
                if (total > MAX_GAMETYPE_BYTES)
                    throw new IOException(targetName + " exceeds 256 KB limit");
                out.write(buf, 0, n);
            }
        } catch (IOException | RuntimeException ex) {
            tmp.delete();
            throw ex instanceof IOException ? (IOException) ex : new IOException(ex);
        }
        if (dest.exists() && !dest.delete()) {
            tmp.delete();
            throw new IOException("Cannot replace existing " + targetName);
        }
        if (!tmp.renameTo(dest)) {
            tmp.delete();
            throw new IOException("Failed to save " + targetName);
        }
        return targetName;
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode != PICK_TOML || resultCode != RESULT_OK || data == null || gametypesDir == null)
            return;
        List<Uri> uris = new ArrayList<>();
        ClipData clip = data.getClipData();
        if (clip != null) {
            for (int i = 0; i < clip.getItemCount(); i++) {
                Uri u = clip.getItemAt(i).getUri();
                if (u != null)
                    uris.add(u);
            }
        } else if (data.getData() != null) {
            uris.add(data.getData());
        }
        if (uris.isEmpty())
            return;

        int imported = 0;
        StringBuilder errors = new StringBuilder();
        for (Uri u : uris) {
            try {
                importOne(u);
                imported++;
            } catch (IOException ex) {
                if (errors.length() > 0)
                    errors.append("; ");
                errors.append(ex.getMessage());
            }
        }
        refreshList();
        if (errors.length() > 0)
            status.setText("Imported " + imported + " file(s); error(s): " + errors);
        else
            status.setText("Imported " + imported + " Studio gametype(s).");
    }
}

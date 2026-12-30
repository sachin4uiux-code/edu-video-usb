package com.edu.usbvideo;

import android.Manifest;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.os.storage.StorageManager;
import android.os.storage.StorageVolume;
import android.provider.Settings;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.LinkedHashSet;
import java.util.Locale;
import java.util.Set;

/** Reads videos directly from USB drives, without the system file picker. */
@CapacitorPlugin(
    name = "UsbStorage",
    permissions = { @Permission(alias = "storage", strings = { Manifest.permission.READ_EXTERNAL_STORAGE, Manifest.permission.WRITE_EXTERNAL_STORAGE }) }
)
public class UsbStoragePlugin extends Plugin {

    private boolean hasAccess() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) return Environment.isExternalStorageManager();
        return getPermissionState("storage") == PermissionState.GRANTED;
    }

    @PluginMethod
    public void checkAccess(PluginCall call) {
        call.resolve(new JSObject().put("granted", hasAccess()));
    }

    @PluginMethod
    public void requestAccess(PluginCall call) {
        if (hasAccess()) {
            checkAccess(call);
        } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            Uri app = Uri.parse("package:" + getContext().getPackageName());
            try {
                getActivity().startActivity(new Intent(Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION, app));
            } catch (Exception first) {
                try {
                    getActivity().startActivity(new Intent(Settings.ACTION_MANAGE_ALL_FILES_ACCESS_PERMISSION));
                } catch (Exception second) {
                    call.reject("This device has no All files access screen. Grant it with adb.");
                    return;
                }
            }
            checkAccess(call);
        } else {
            requestPermissionForAlias("storage", call, "permissionResult");
        }
    }

    @PermissionCallback
    private void permissionResult(PluginCall call) {
        checkAccess(call);
    }

    private Set<File> usbRoots() {
        Set<File> roots = new LinkedHashSet<>();
        StorageManager manager = (StorageManager) getContext().getSystemService(Context.STORAGE_SERVICE);
        for (StorageVolume volume : manager.getStorageVolumes()) {
            if (!volume.isRemovable()) continue;
            File dir = null;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) dir = volume.getDirectory();
            else if (volume.getUuid() != null) dir = new File("/storage/" + volume.getUuid());
            if (dir != null && dir.canRead()) roots.add(dir);
        }
        // Some TVs and panels do not report USB drives as volumes
        File[] mounts = new File("/storage").listFiles();
        if (mounts != null) {
            for (File mount : mounts) {
                String name = mount.getName();
                if (!name.equals("emulated") && !name.equals("self") && mount.canRead()) roots.add(mount);
            }
        }
        return roots;
    }

    @PluginMethod
    public void scan(PluginCall call) {
        if (!hasAccess()) {
            call.reject("Storage access not granted");
            return;
        }
        new Thread(() -> {
            JSArray files = new JSArray();
            JSArray manifests = new JSArray();
            Set<File> roots = usbRoots();
            for (File root : roots) {
                walk(root, "USB", files, 0);
                File manifest = new File(root, "metadata.json");
                if (manifest.isFile() && manifest.length() < 5_000_000) {
                    try {
                        manifests.put(read(manifest));
                    } catch (IOException ignored) {}
                }
            }
            call.resolve(new JSObject().put("drives", roots.size()).put("files", files).put("manifests", manifests));
        }).start();
    }

    private void walk(File dir, String relative, JSArray out, int depth) {
        File[] children = dir.listFiles();
        if (children == null || depth > 8) return;
        for (File child : children) {
            String name = child.getName();
            if (name.startsWith(".") || name.equals("Android")) continue;
            String path = relative + "/" + name;
            if (child.isDirectory()) {
                walk(child, path, out, depth + 1);
            } else if (name.toLowerCase(Locale.ROOT).matches(".*\\.(mp4|webm|mkv|mov|avi)$")) {
                out.put(new JSObject()
                    .put("name", name)
                    .put("path", child.getAbsolutePath())
                    .put("relativePath", path)
                    .put("size", child.length()));
            }
        }
    }

    private String read(File file) throws IOException {
        try (InputStream in = new FileInputStream(file); ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            byte[] buffer = new byte[8192];
            for (int n = in.read(buffer); n != -1; n = in.read(buffer)) out.write(buffer, 0, n);
            return new String(out.toByteArray(), StandardCharsets.UTF_8);
        }
    }

    @PluginMethod
    public void saveManifest(PluginCall call) {
        String data = call.getString("data");
        Set<File> roots = usbRoots();
        if (data == null || roots.isEmpty()) {
            call.reject("No USB drive found");
            return;
        }
        File target = new File(roots.iterator().next(), "metadata.json");
        try (FileOutputStream out = new FileOutputStream(target)) {
            out.write(data.getBytes(StandardCharsets.UTF_8));
            call.resolve();
        } catch (IOException e) {
            call.reject("Could not write to the USB drive: " + e.getMessage());
        }
    }
}

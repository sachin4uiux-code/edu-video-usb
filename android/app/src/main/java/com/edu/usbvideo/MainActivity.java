package com.edu.usbvideo;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(UsbStoragePlugin.class);
        super.onCreate(savedInstanceState);
    }
}

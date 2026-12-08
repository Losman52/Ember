package uk.losman.ember;

import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** Lets Ember show a normal phone notification on this phone (your own changes and personal goals). */
@CapacitorPlugin(name = "EmberNotify")
public class EmberNotifyPlugin extends Plugin {
    @PluginMethod
    public void show(PluginCall call) {
        String body = call.getString("body");
        if (body != null && !body.isEmpty()) {
            EmberMessagingService.show(getContext(), call.getString("kind", "notice"), call.getString("title", "Ember"),
                    body, "self-" + call.getString("tag", String.valueOf(System.currentTimeMillis())), call.getString("url"), false);
        }
        call.resolve();
    }
}

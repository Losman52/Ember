# Android (APK) notification fix

The APK cannot be rebuilt from this repo: it only holds the built app. Apply these changes
to the Ember source project, then build and sign the APK with the **same key as before**
(so it installs over the existing app without losing anything).

## 1. Replace the messaging service
Copy `EmberMessagingService.java` over
`android/app/src/main/java/uk/losman/ember/EmberMessagingService.java`.

What it fixes:
- New channels `ember_messages` / `ember_updates` with sound, vibration and HIGH importance
  (heads-up pop-up). Android never lets an app change a channel's sound once it exists, so
  the old quiet `messages` / `updates` channels are deleted and replaced.
- Unread count on the home-screen icon (`setNumber` + `setShowBadge`).
- Status-bar icon is now a white silhouette of `logo.png`; the pop-up shows the full-colour logo.
- Any error while showing a notification no longer stops it silently.

## 2. Copy the icons
Copy everything in `res/` into `android/app/src/main/res/`
(`drawable-*/ic_stat_ember.png` and `drawable-nodpi/ember_logo.png`).
**Delete the old `android/app/src/main/res/drawable/ic_stat_ember.xml`** (the generic flame),
or the build will fail with a duplicate resource.

## 3. MainActivity.java
```java
@Override
public void onCreate(Bundle savedInstanceState) {
    registerPlugin(EmberRecorderPlugin.class);
    registerPlugin(EmberMediaPlugin.class);
    super.onCreate(savedInstanceState);
    EmberMessagingService.channels(this);          // add
}

@Override
public void onResume() {
    super.onResume();
    onScreen = true;
    EmberMessagingService.clearUnread(this);       // add: clears the icon count
}
```

## 4. AndroidManifest.xml
```xml
<meta-data android:name="com.google.firebase.messaging.default_notification_channel_id"
           android:value="ember_messages" />
```

## 5. Web code (the `createChannel` calls in the notifications file)
Change the two channel ids so the app stops recreating the old quiet channels:
```js
await PushNotifications.createChannel({ id: 'ember_messages', name: 'Messages', importance: 5, visibility: 0, vibration: true, lights: true, lightColor: '#C2410C' });
await PushNotifications.createChannel({ id: 'ember_updates', name: 'Tasks, savings and stories', importance: 4, visibility: 0, vibration: true });
```

## 6. Server (the function that sends to FCM)
Send messages to Android with high priority, or a phone in standby can hold them back:
```json
{ "message": { "token": "...", "data": { ... }, "android": { "priority": "high" } } }
```
If it also sends `android.notification.channel_id`, set it to `ember_messages`.

## After installing the new APK
Open Ember once. Then in **Settings › Apps › Ember › Notifications** check that notifications
are on and that **Messages** has sound on. On Samsung, also turn on
**Settings › Notifications › App icon badges › Show number**.

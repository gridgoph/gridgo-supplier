import {
  channelAudibility,
  devicePlatform,
  parsePushData,
  PUSH_CHANNEL_ID,
  PUSH_FOREGROUND_BEHAVIOR,
  pushOffer,
  pushOfferCopy,
  pushTapKey,
  pushTargetRoute,
  readPushPermission,
  supportThreadRoute,
} from "@/lib/push";

const THREAD = "0b9a1f2c-3d4e-4f5a-8b6c-7d8e9f0a1b2c";
/** expo-notifications' own `AndroidImportance` values. */
const LEVELS = { none: 2, default: 5 };

describe("the channel the server names", () => {
  it("is the server's own identifier", () => {
    // Not this app's to choose: the server sets `channel_id` on every message
    // and Android 8+ drops or downgrades one naming a channel that does not
    // exist. All three GRIDGO apps must use this exact string.
    expect(PUSH_CHANNEL_ID).toBe("gridgo_default");
  });
});

describe("channelAudibility", () => {
  // A channel belongs to the person once it exists, so the app reads back what
  // the phone will actually do rather than trusting what it asked for.
  it("is audible at default importance or higher with a sound", () => {
    expect(channelAudibility({ importance: 6, sound: "default" }, LEVELS)).toBe("audible");
    expect(channelAudibility({ importance: 5, sound: "default" }, LEVELS)).toBe("audible");
  });

  it("is silent when the shop set it to Silent or removed its sound", () => {
    expect(channelAudibility({ importance: 4, sound: "default" }, LEVELS)).toBe("silent");
    expect(channelAudibility({ importance: 6, sound: null }, LEVELS)).toBe("silent");
  });

  it("is off when the shop turned the channel off", () => {
    expect(channelAudibility({ importance: 2, sound: "default" }, LEVELS)).toBe("off");
  });

  it("says nothing when there is nothing to read", () => {
    expect(channelAudibility(null, LEVELS)).toBe("unknown");
    expect(channelAudibility({ importance: 0, sound: "default" }, LEVELS)).toBe("unknown");
    expect(channelAudibility({ sound: "default" }, LEVELS)).toBe("unknown");
  });
});

describe("pushTapKey", () => {
  it("remembers a tap by the server's notification, whatever the native identifier", () => {
    const data = parsePushData({ notificationId: "n1", type: "support_message" });
    expect(pushTapKey("launch-id", data)).toBe(pushTapKey("tray-id", data));
  });

  it("falls back to the native identifier for a push with no notification", () => {
    const data = parsePushData({});
    expect(pushTapKey("a", data)).not.toBe(pushTapKey("b", data));
  });
});

describe("devicePlatform", () => {
  it("passes through the three the contract accepts", () => {
    expect(devicePlatform("android")).toBe("android");
    expect(devicePlatform("ios")).toBe("ios");
    expect(devicePlatform("web")).toBe("web");
  });

  it("refuses anything else rather than earning a 400", () => {
    expect(devicePlatform("windows")).toBeNull();
    expect(devicePlatform("macos")).toBeNull();
  });
});

describe("parsePushData", () => {
  it("reads the four contractual keys", () => {
    expect(
      parsePushData({
        notificationId: "ntf_9c1f3a",
        type: "supplier_job_offered",
        orderId: "ord_demo_1",
        at: "2026-08-11T02:00:00.000Z",
      }),
    ).toEqual({
      notificationId: "ntf_9c1f3a",
      type: "supplier_job_offered",
      orderId: "ord_demo_1",
      at: "2026-08-11T02:00:00.000Z",
    });
  });

  it("leaves an absent key null — an alert with no job carries no orderId", () => {
    expect(parsePushData({ notificationId: "ntf_1", type: "account_update" })).toEqual({
      notificationId: "ntf_1",
      type: "account_update",
      orderId: null,
      at: null,
    });
  });

  it("never throws on a payload that has drifted", () => {
    // A tap must always land somewhere. Whatever arrives, this returns a shape.
    for (const raw of [null, undefined, "", 7, [], { orderId: { id: 1 } }]) {
      expect(() => parsePushData(raw)).not.toThrow();
    }
    expect(parsePushData(null).orderId).toBeNull();
    expect(parsePushData({ orderId: { id: 1 } }).orderId).toBeNull();
  });

  it("treats a blank string as absent, not as an id", () => {
    expect(parsePushData({ orderId: "   " }).orderId).toBeNull();
  });
});

describe("pushTargetRoute", () => {
  it("opens the Play tester steps for the play_optin push", () => {
    expect(pushTargetRoute(parsePushData({ type: "play_optin", notificationId: "n1" }))).toBe("/play-optin?from=push");
  });

  it("opens Clients waiting for printer_demand v3 and keeps older demand pushes on Open for a while?", () => {
    const demand = parsePushData({ type: "printer_demand", notificationId: "n1" });
    expect(pushTargetRoute(demand, null, true)).toBe("/clients-waiting");
    expect(pushTargetRoute(demand)).toBe("/open-for-a-while");
  });

  it("opens the workspace of the job an alert is about", () => {
    // Every one of the four interrupting events is acted on there: Accept and
    // Decline, the yellow proof step, the pickup handoff, and the issue that
    // is holding the money. `lib/jobState` has already decided which leads.
    expect(pushTargetRoute(parsePushData({ orderId: "ord_demo_1" }))).toBe("/job/ord_demo_1");
    expect(
      pushTargetRoute(parsePushData({ type: "shop_production_inactive", orderId: "ord_demo_1" })),
    ).toBe("/job/ord_demo_1");
  });

  it("opens Performance at the job's notice for a performance notice", () => {
    expect(
      pushTargetRoute(parsePushData({ type: "supplier_performance_notice", orderId: "ord_demo_1" })),
    ).toBe("/performance?orderId=ord_demo_1");
    expect(pushTargetRoute(parsePushData({ type: "supplier_performance_notice" }))).toBe("/performance");
  });

  it("opens the pick-up chat for a message from the rider", () => {
    expect(
      pushTargetRoute(parsePushData({ type: "pickup_chat_message", orderId: "ord_demo_1" })),
    ).toBe("/job/ord_demo_1/messages");
  });

  it("opens the exact support thread the owner's notification names", () => {
    const data = parsePushData({ notificationId: "n1", type: "support_message" });
    expect(pushTargetRoute(data, THREAD)).toBe(`/chat/${THREAD}`);
  });

  it("opens chat history, never a guessed thread, when no thread is named", () => {
    const data = parsePushData({ notificationId: "n1", type: "support_message" });
    expect(pushTargetRoute(data)).toBe("/chat");
    expect(pushTargetRoute(data, "not-a-thread")).toBe("/chat");
    expect(supportThreadRoute(null)).toBe("/chat");
  });

  it("opens the alerts list when there is no job behind the alert", () => {
    expect(pushTargetRoute(parsePushData({ type: "account_update" }))).toBe(
      "/alerts",
    );
  });

  it("opens the alerts list for a type this build has never heard of", () => {
    // The contract's own instruction: treat an unknown type as "open the list".
    // Guessing a screen from a string added after this build shipped is how a
    // tap lands somewhere that cannot explain itself.
    expect(pushTargetRoute(parsePushData({ type: "invented_in_2027" }))).toBe(
      "/alerts",
    );
  });
});

describe("readPushPermission", () => {
  it("reads a grant", () => {
    expect(readPushPermission({ granted: true, status: "granted", canAskAgain: false })).toBe(
      "granted",
    );
  });

  it("reads a phone that has not been asked", () => {
    expect(readPushPermission({ granted: false, status: "undetermined", canAskAgain: true })).toBe(
      "undetermined",
    );
  });

  it("separates a refusal the app may re-ask from one it may not", () => {
    // The whole reason the state exists. On Android 13+ a refusal stops the OS
    // offering the dialog, so an app that keeps calling request() shows the
    // person nothing at all and looks broken.
    expect(readPushPermission({ granted: false, status: "denied", canAskAgain: true })).toBe(
      "undetermined",
    );
    expect(readPushPermission({ granted: false, status: "denied", canAskAgain: false })).toBe(
      "blocked",
    );
  });

  it("counts iOS provisional authorisation as granted", () => {
    expect(readPushPermission({ granted: true, status: "provisional" })).toBe("granted");
  });
});

describe("pushOffer", () => {
  const base = { supported: true, signedIn: true, permission: "undetermined" as const };

  it("offers the ask to a signed-in shop that has not been asked", () => {
    expect(pushOffer(base)).toBe("ask");
  });

  it("offers nothing once permission is granted", () => {
    expect(pushOffer({ ...base, permission: "granted" })).toBe("hidden");
  });

  it("points a granted phone with a silenced channel at the channel's settings", () => {
    expect(pushOffer({ ...base, permission: "granted", channel: "silent" })).toBe("silent");
    expect(pushOffer({ ...base, permission: "granted", channel: "off" })).toBe("muted");
    expect(pushOffer({ ...base, permission: "granted", channel: "audible" })).toBe("hidden");
    expect(pushOffer({ ...base, permission: "granted", channel: "unknown" })).toBe("hidden");
  });

  it("does not tell a signed-out phone about its channel", () => {
    expect(pushOffer({ ...base, signedIn: false, permission: "granted", channel: "silent" })).toBe("hidden");
  });

  it("sends a blocked phone to its own settings, which is the only thing that works", () => {
    expect(pushOffer({ ...base, permission: "blocked" })).toBe("settings");
  });

  it("offers nothing where push cannot work at all", () => {
    // Web has no service worker in this MVP; a card leading nowhere is worse
    // than no card.
    expect(pushOffer({ ...base, supported: false })).toBe("hidden");
    expect(pushOffer({ ...base, supported: false, signedIn: false })).toBe("hidden");
  });

  it("still asks at the door, because a shop that never signs in must be reachable", () => {
    // The one rule that differs from the client app. On Android 13+ the
    // permission can only be asked while the app is open, so a door that never
    // asks is a phone GRIDGO can never tell to update.
    expect(pushOffer({ ...base, signedIn: false })).toBe("ask");
  });

  it("tells a signed-out phone nothing it cannot act on", () => {
    // "Notifications are blocked" and "registration failed" are both about an
    // account that does not exist yet, to somebody standing at a sign-in
    // screen. Neither earns space on the door.
    expect(pushOffer({ ...base, signedIn: false, permission: "blocked" })).toBe("hidden");
    expect(pushOffer({ ...base, signedIn: false, permission: "granted" })).toBe("hidden");
    expect(pushOffer({ ...base, signedIn: false, permission: "unknown" })).toBe("hidden");
    expect(pushOffer({ ...base, signedIn: false, failed: true })).toBe("ask");
  });

  it("keeps saying so when a granted phone failed to register", () => {
    // The worst state: it looks exactly like a working phone and simply never
    // rings. Nothing else in the app would ever mention it.
    expect(pushOffer({ ...base, permission: "granted", failed: true })).toBe("retry");
  });

  it("still sends a blocked phone to settings even when something failed", () => {
    expect(pushOffer({ ...base, permission: "blocked", failed: true })).toBe("settings");
  });

  it("offers nothing before the permission has been read", () => {
    // Expo Go and web never resolve one. Drawing an ask that cannot be
    // answered would be the app promising something it cannot do.
    expect(pushOffer({ ...base, permission: "unknown" })).toBe("hidden");
  });
});

describe("pushOfferCopy", () => {
  it("names a shop's own work in one short line (UX review S-07)", () => {
    // A person answering a prompt they can only answer once deserves to know
    // it is their jobs and their money, not marketing — and to read it at a glance.
    const copy = pushOfferCopy("ask");
    expect(copy.title).toMatch(/job offers/i);
    expect(copy.body).toMatch(/payouts/i);
    expect(copy.body).toMatch(/rider/i);
    expect(copy.body).toMatch(/GRIDGO closed/i);
    expect(`${copy.title} ${copy.body}`.split(/\s+/).length).toBeLessThanOrEqual(25);
    expect(copy.action).toMatch(/turn on/i);
  });

  it("promises nothing it cannot deliver — the work comes before the money", () => {
    const copy = pushOfferCopy("ask");
    expect(`${copy.title} ${copy.body}`.indexOf("job offers")).toBeLessThan(`${copy.title} ${copy.body}`.indexOf("Payouts"));
  });

  it("promises a signed-out phone only what an unclaimed phone actually gets", () => {
    // GRIDGO has no idea whose phone this is at the door, so promising job
    // offers there would be a lie. It promises the announcement, and says the
    // rest follows sign-in.
    const copy = pushOfferCopy("ask", false);
    expect(copy.body).toMatch(/new version/i);
    expect(copy.body).toMatch(/once you sign in/i);
    expect(copy.body).not.toMatch(/offers your shop work/i);
  });

  it("says a silenced channel costs the shop its messages, and where to fix it", () => {
    for (const offer of ["silent", "muted"] as const) {
      const copy = pushOfferCopy(offer);
      expect(copy.body).toMatch(/messages/i);
      expect(copy.body).toMatch(/Job and payout alerts/);
      expect(copy.action).toBe("Open notification settings");
    }
  });

  it("asks a blocked phone to open settings rather than promising a dialog", () => {
    expect(pushOfferCopy("settings").action).toMatch(/settings/i);
  });

  it("tells a phone that failed to register that the in-app list still works", () => {
    // Refusal and failure must both leave the app readable as working, because
    // it is: the Alerts tab is the source of truth and push only supplements it.
    expect(pushOfferCopy("retry").body).toMatch(/still arrive in the app/i);
    expect(pushOfferCopy("settings").body).toMatch(/while the app is open/i);
  });
});

describe("the foreground behaviour", () => {
  it("shows nothing — the app is already announcing it twice over", () => {
    // "Do not double-announce": a push is the same record the Alerts tab and
    // its unread badge carry, and `useAlertStream` already toasts a live
    // arrival. A banner on top of that is the same news a third time.
    expect(PUSH_FOREGROUND_BEHAVIOR).toEqual({
      shouldShowBanner: false,
      shouldShowList: false,
      shouldPlaySound: false,
      shouldSetBadge: false,
    });
  });
});

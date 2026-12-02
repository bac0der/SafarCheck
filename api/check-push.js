import webpush from "web-push";

export default async function handler(req, res) {
  try {
    const publicKey = process.env.VAPID_PUBLIC_KEY;
    const privateKey = process.env.VAPID_PRIVATE_KEY;
    const subject = process.env.VAPID_SUBJECT || "mailto:admin@example.com";
    const dbUrl = process.env.FIREBASE_DB_URL;
    const dbSecret = process.env.FIREBASE_DB_SECRET || "";

    if (!publicKey || !privateKey || !dbUrl) {
      return res.status(500).json({ error: "Missing VAPID or Firebase env vars" });
    }

    webpush.setVapidDetails(subject, publicKey, privateKey);

    const cleanUrl = dbUrl.replace(/\/+$/, "");
    const authQuery = dbSecret ? `?auth=${encodeURIComponent(dbSecret)}` : "";

    const getRes = await fetch(`${cleanUrl}/push_subscriptions.json${authQuery}`);
    if (!getRes.ok) {
      const details = await getRes.text();
      return res.status(502).json({ error: "Firebase read failed", details });
    }

    const data = await getRes.json();
    if (!data || typeof data !== "object") {
      return res.status(200).json({ ok: true, sent: 0 });
    }

    const now = Date.now();
    const thirtyMinsMs = 30 * 60 * 1000;
    let sent = 0;

    for (const [subKey, entry] of Object.entries(data)) {
      const subscription = entry?.subscription;
      const trip = entry?.trip;
      if (!subscription?.endpoint || !trip?.departureAt || trip.sent30m) continue;

      const targetTime = new Date(trip.departureAt).getTime();
      if (Number.isNaN(targetTime)) continue;

      const diff = targetTime - now;
      if (diff > 0 && diff <= thirtyMinsMs) {
        const critSummary =
          trip.missingCritical?.length > 0
            ? `Muhim buyumlar: ${trip.missingCritical.join(", ")}`
            : trip.unpackedCount > 0
            ? `${trip.unpackedCount} ta buyum olinmagan`
            : "Barcha buyumlar tayyor!";

        const payload = JSON.stringify({
          title: "Joʻnashga 30 daqiqa qoldi!",
          body: `${trip.label} — ${critSummary}`,
          url: "/",
        });

        try {
          await webpush.sendNotification(subscription, payload);
          sent += 1;

          await fetch(
            `${cleanUrl}/push_subscriptions/${subKey}/trip/sent30m.json${authQuery}`,
            {
              method: "PUT",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(true),
            }
          );
        } catch (err) {
          if (err?.statusCode === 410 || err?.statusCode === 404) {
            await fetch(
              `${cleanUrl}/push_subscriptions/${subKey}.json${authQuery}`,
              { method: "DELETE" }
            );
          }
        }
      }
    }

    return res.status(200).json({ ok: true, sent });
  } catch (err) {
    return res.status(500).json({ error: err.message || "Cron error" });
  }
}
export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  try {
    const { subscription, trip } = req.body || {};
    if (!subscription?.endpoint || !trip?.departureAt) {
      return res.status(400).json({ error: "Invalid subscription or trip data" });
    }

    const dbUrl = process.env.FIREBASE_DB_URL;
    const dbSecret = process.env.FIREBASE_DB_SECRET || "";
    if (!dbUrl) {
      return res.status(500).json({ error: "FIREBASE_DB_URL is not configured" });
    }

    const cleanUrl = dbUrl.replace(/\/+$/, "");
    const subKey = Buffer.from(subscription.endpoint)
      .toString("base64url")
      .slice(0, 120);

    const record = {
      subscription,
      trip: {
        id: String(trip.id || "default"),
        label: String(trip.label || "Safar"),
        departureAt: String(trip.departureAt),
        missingCritical: Array.isArray(trip.missingCritical)
          ? trip.missingCritical.slice(0, 20)
          : [],
        unpackedCount: Number(trip.unpackedCount || 0),
        sent30m: false,
        updatedAt: Date.now(),
      },
    };

    const authQuery = dbSecret ? `?auth=${encodeURIComponent(dbSecret)}` : "";
    const fbRes = await fetch(
      `${cleanUrl}/push_subscriptions/${subKey}.json${authQuery}`,
      {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(record),
      }
    );

    if (!fbRes.ok) {
      const details = await fbRes.text();
      return res.status(502).json({ error: "Firebase write failed", details });
    }

    return res.status(200).json({ ok: true });
  } catch (err) {
    return res.status(500).json({ error: err.message || "Server error" });
  }
}